const crypto = require("crypto");
const RepositorySyncState = require("../models/RepositorySyncState");
const { isDatabaseConnected } = require("../config/db");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const {
  SYNC_INTERVAL_MS,
  OPEN_CHECK_MIN_INTERVAL_MS,
  ACCESS_TOUCH_INTERVAL_MS,
  BRANCH_LOCK_MS,
} = require("../config/sync");
const { classifySyncError } = require("./githubService");

const FAILURE_STATUSES = new Set([
  "failed",
  "unauthorized",
  "not_found",
  "rate_limited",
  "network_error",
  "temporarily_unavailable",
  "internal_error",
]);

function normalizeIdentity(value) {
  return String(value || "").trim();
}

// Owner and repository names are case-insensitive on GitHub, branch names are
// not. The key must therefore lowercase only owner/repository.
function branchStateKey(owner, repository, branch) {
  return `${normalizeIdentity(owner).toLowerCase()}/${normalizeIdentity(repository).toLowerCase()}@${normalizeIdentity(branch)}`;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function timeValue(value) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function isDatabaseReady() {
  return isDatabaseConnected();
}

function emptyState(owner, repository, branch, { defaultBranch = false } = {}) {
  return {
    key: branchStateKey(owner, repository, branch),
    owner: normalizeIdentity(owner),
    repository: normalizeIdentity(repository),
    branch: normalizeIdentity(branch),
    defaultBranch: Boolean(defaultBranch),
    latestCommitSHA: "",
    activeCommitSHA: "",
    previousCommitSHA: "",
    activeSnapshotId: null,
    lastCheckedAt: null,
    lastOpenCheckAt: null,
    lastSyncedAt: null,
    lastAttemptedAt: null,
    nextSyncAt: null,
    lastAccessedAt: new Date(),
    syncStatus: "idle",
    lastError: "",
    lastErrorCode: "",
    consecutiveFailures: 0,
    changeSummary: null,
    syncLockUntil: null,
    syncLockOwner: "",
  };
}

function normalizeSyncStatus(state, { snapshotStatus = "", repositoryStale = false } = {}) {
  const status = String(state?.syncStatus || "").trim();
  if (status === "syncing" || status === "checking" || status === "queued") return status;
  if (FAILURE_STATUSES.has(status)) return status;
  if (snapshotStatus === "failed") return "failed";
  if (snapshotStatus === "queued" || snapshotStatus === "syncing") return "syncing";
  if (repositoryStale && status !== "ready") return status === "idle" ? "idle" : status;
  if (snapshotStatus === "ready" || status === "ready") return "ready";
  return status || "idle";
}

function computeIsStale(state, { now = Date.now(), repositoryStale = false, snapshotStatus = "" } = {}) {
  const status = String(state?.syncStatus || "");
  if (FAILURE_STATUSES.has(status)) return true;
  if (repositoryStale) return true;
  if (snapshotStatus === "failed") return true;
  const latest = normalizeIdentity(state?.latestCommitSHA);
  const active = normalizeIdentity(state?.activeCommitSHA);
  if (latest && active && latest !== active) return true;

  // A successful HEAD check is proof of freshness even when no file content
  // needed to be downloaded, so use the most recent of both timestamps.
  const anchor = Math.max(timeValue(state?.lastSyncedAt), timeValue(state?.lastCheckedAt));
  if (!anchor) return true;
  return now - anchor >= SYNC_INTERVAL_MS;
}

function buildSyncMetadata(state, options = {}) {
  const now = options.now || Date.now();
  const snapshotStatus = options.snapshotStatus || "";
  const repositoryStale = Boolean(options.repositoryStale);
  const isStale = computeIsStale(state, { now, repositoryStale, snapshotStatus });
  const lastSyncedAt = state?.lastSyncedAt || null;
  const nextSyncAt =
    state?.nextSyncAt ||
    (lastSyncedAt ? new Date(timeValue(lastSyncedAt) + SYNC_INTERVAL_MS) : null);

  return {
    lastSyncedAt: toIso(lastSyncedAt),
    lastContentUpdatedAt:toIso(state?.lastContentUpdatedAt),
    lastCheckedAt: toIso(state?.lastCheckedAt),
    isStale,
    syncStatus: normalizeSyncStatus(state, { snapshotStatus, repositoryStale }),
    latestCommitSHA: normalizeIdentity(state?.latestCommitSHA),
    activeCommitSHA: normalizeIdentity(state?.activeCommitSHA),
    nextSyncAt: toIso(nextSyncAt),
    lastError: String(state?.lastError || ""),
    errorCode: String(state?.lastErrorCode || ""),
    errorMessage: String(state?.lastError || ""),
    progress: state?.syncProgress || null,
    consecutiveFailures: Number(state?.consecutiveFailures || 0),
  };
}

// A snapshot may become active only when it still represents the most recent
// remote commit observed for that branch. This prevents a slow worker from
// publishing an older snapshot after a newer push has been seen.
function shouldPublishSnapshot(state, commitSha) {
  const latest = normalizeIdentity(state?.latestCommitSHA);
  const target = normalizeIdentity(commitSha);
  if (!target) return false;
  return !latest || latest === target;
}

async function ensureSyncState(owner, repository, branch, { defaultBranch = false, markAccessed = true } = {}) {
  const cleanOwner = normalizeIdentity(owner);
  const cleanRepo = normalizeIdentity(repository);
  const cleanBranch = normalizeIdentity(branch);
  if (!cleanOwner || !cleanRepo || !cleanBranch) return emptyState(cleanOwner, cleanRepo, cleanBranch, { defaultBranch });

  const key = branchStateKey(cleanOwner, cleanRepo, cleanBranch);
  const now = new Date();
  if (!isDatabaseReady()) {
    return { ...emptyState(cleanOwner, cleanRepo, cleanBranch, { defaultBranch }), key, lastAccessedAt: now };
  }

  // `defaultBranch` must appear in only ONE of $setOnInsert/$set. Naming the
  // same path in both made MongoDB reject every upsert for the default branch
  // ("Updating the path 'defaultBranch' would create a conflict"), which
  // silently broke all default-branch synchronization. New documents take the
  // flag via $set; existing documents only ever flip false -> true.
  const setOnInsert = {
    key,
    owner: cleanOwner,
    repository: cleanRepo,
    branch: cleanBranch,
    syncStatus: "idle",
    lastAccessedAt: now,
    nextSyncAt: new Date(now.getTime() + SYNC_INTERVAL_MS),
  };
  const update = { $setOnInsert: setOnInsert };
  if (defaultBranch) update.$set = { defaultBranch: true };

  const state = await RepositorySyncState.findOneAndUpdate(
    { key },
    update,
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();

  if (markAccessed && timeValue(state?.lastAccessedAt)<now.getTime()-ACCESS_TOUCH_INTERVAL_MS) {
    // Best-effort, throttled access marker for the active-window policy.
    await RepositorySyncState.updateOne(
      { key, lastAccessedAt: { $lt: new Date(now.getTime() - ACCESS_TOUCH_INTERVAL_MS) } },
      { $set: { lastAccessedAt: now } },
    ).catch(() => null);
  }
  return state;
}

async function touchBranch(owner, repository, branch, options = {}) {
  try {
    return await ensureSyncState(owner, repository, branch, options);
  } catch {
    return null;
  }
}

async function getSyncState(owner, repository, branch) {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.findOne({ key: branchStateKey(owner, repository, branch) }).lean();
}

async function getDefaultBranchState(owner, repository) {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.findOne({
    owner: { $regex: new RegExp(`^${escapeRegExp(owner)}$`, "i") },
    repository: { $regex: new RegExp(`^${escapeRegExp(repository)}$`, "i") },
    defaultBranch: true,
  })
    .sort({ lastAccessedAt: -1 })
    .lean();
}

async function claimOpenCheck(owner, repository, branch) {
  if (!isDatabaseReady()) return null;
  const now = new Date();
  const cutoff = new Date(now.getTime() - OPEN_CHECK_MIN_INTERVAL_MS);
  return RepositorySyncState.findOneAndUpdate(
    {
      key: branchStateKey(owner, repository, branch),
      syncStatus: { $nin: ["syncing", "checking"] },
      $or: [{ lastOpenCheckAt: null }, { lastOpenCheckAt: { $lt: cutoff } }],
    },
    { $set: { lastOpenCheckAt: now, syncStatus: "queued" } },
    { returnDocument: "after" },
  ).lean();
}

async function markSyncQueued(owner, repository, branch, { reason = "" } = {}) {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.findOneAndUpdate(
    // Never overwrite an already-running sync with a stale "queued" marker.
    { key: branchStateKey(owner, repository, branch), syncStatus: { $nin: ["syncing", "checking"] } },
    {
      $set: {
        syncStatus: "queued",
        lastAttemptedAt: new Date(),
        lastError: "",
        lastErrorCode: "",
      },
    },
    { returnDocument: "after" },
  ).lean();
}

// Undo the optimistic "queued" marker when persistence fails, so the branch is
// not stuck reporting a sync that was never scheduled.
async function clearQueuedStatus(owner, repository, branch) {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.findOneAndUpdate(
    { key: branchStateKey(owner, repository, branch), syncStatus: "queued" },
    { $set: { syncStatus: "idle" } },
    { returnDocument: "after" },
  ).lean();
}

// Record the current stage (and file progress when known) so long-running
// refreshes areobservable instead of an opaque spinner. Progress is cleared
// on success and stamped with the failing stage on failure.
async function setSyncProgress(owner, repository, branch, progress) {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.findOneAndUpdate(
    { key: branchStateKey(owner, repository, branch) },
    {
      $set: {
        syncProgress: progress
          ? {
              stage: String(progress.stage || ""),
              current: Number(progress.current || 0),
              total: Number(progress.total || 0),
              updatedAt: new Date().toISOString(),
            }
          : null,
      },
    },
    { returnDocument: "after" },
  ).lean();
}

async function markSyncStarted(owner, repository, branch) {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.findOneAndUpdate(
    { key: branchStateKey(owner, repository, branch) },
    {
      $set: {
        syncStatus: "syncing",
        lastAttemptedAt: new Date(),
        syncProgress: { stage: "checking", current: 0, total: 0, updatedAt: new Date().toISOString() },
      },
    },
    { returnDocument: "after" },
  ).lean();
}

async function markSyncChecked(owner, repository, branch, { latestCommitSHA = "" } = {}) {
  if (!isDatabaseReady()) return null;
  const now = new Date();
  return RepositorySyncState.findOneAndUpdate(
    { key: branchStateKey(owner, repository, branch) },
    {
      $set: {
        latestCommitSHA: normalizeIdentity(latestCommitSHA),
        lastCheckedAt: now,
        lastAttemptedAt: now,
        syncStatus: "ready",
        lastError: "",
        lastErrorCode: "",
        syncProgress: null,
        consecutiveFailures: 0,
        nextSyncAt: new Date(now.getTime() + SYNC_INTERVAL_MS),
      },
    },
    { returnDocument: "after" },
  ).lean();
}

async function markSyncObserved(owner, repository, branch, { latestCommitSHA, syncStatus = "syncing", changeSummary = null } = {}) {
  if (!isDatabaseReady()) return null;
  const now = new Date();
  return RepositorySyncState.findOneAndUpdate(
    { key: branchStateKey(owner, repository, branch) },
    {
      $set: {
        latestCommitSHA: normalizeIdentity(latestCommitSHA),
        lastCheckedAt: now,
        lastAttemptedAt: now,
        syncStatus,
        lastError: "",
        lastErrorCode: "",
        ...(changeSummary ? { changeSummary } : {}),
      },
    },
    { returnDocument: "after" },
  ).lean();
}

async function markSnapshotPublished(owner, repository, branch, commitSha, { snapshotId = null, changeSummary = null } = {}) {
  if (!isDatabaseReady()) return { published: false, reason: "database-unavailable" };
  const state = await RepositorySyncState.findOne({ key: branchStateKey(owner, repository, branch) }).lean();
  if (!state) return { published: false, reason: "state-missing" };
  if (!shouldPublishSnapshot(state, commitSha)) {
    return { published: false, reason: "superseded" };
  }

  const now = new Date();
  const previousActive = normalizeIdentity(state.activeCommitSHA);
  const result = await RepositorySyncState.updateOne(
    {
      _id: state._id,
      $or: [{ latestCommitSHA: "" }, { latestCommitSHA: null }, { latestCommitSHA: commitSha }],
    },
    {
      $set: {
        activeCommitSHA: commitSha,
        previousCommitSHA: previousActive,
        activeSnapshotId: snapshotId,
        lastSyncedAt: now,
        ...(previousActive!==commitSha?{lastContentUpdatedAt:now}:{}),
        lastCheckedAt: now,
        lastAttemptedAt: now,
        nextSyncAt: new Date(now.getTime() + SYNC_INTERVAL_MS),
        syncStatus: "ready",
        lastError: "",
        lastErrorCode: "",
        syncProgress: null,
        consecutiveFailures: 0,
        ...(changeSummary ? { changeSummary } : {}),
      },
    },
  );
  if (!result.modifiedCount) return { published: false, reason: "superseded" };
  mongoWriteLog("repositorysyncstates", "snapshot-published", {
    owner,
    repository,
    branch,
    commit: String(commitSha).slice(0, 12),
  });
  return { published: true };
}

async function markSyncFailed(owner, repository, branch, error, { status = null, code = null, message = null, retryAt = null } = {}) {
  if (!isDatabaseReady()) return null;
  const now = new Date();
  const nextSyncAt = retryAt
    ? new Date(retryAt)
    : new Date(now.getTime() + SYNC_INTERVAL_MS);
  // Derive an accurate status/code/message from the failure itself. Raw error
  // text (Mongo errors, upstream payloads) is never stored as lastError; only
  // curated synthetic errors from callers that also pass an explicit status
  // keep their own message.
  const derived = classifySyncError(error);
  const lastError = String(
    message ||
      (derived.code !== "internal_error"
        ? derived.message
        : status
          ? error?.message || derived.message
          : derived.message),
  ).slice(0, 500);
  // Preserve the failing stage/counts so status polling can show where the
  // refresh stopped instead of a bare "failed".
  const previous = await RepositorySyncState.findOne({ key: branchStateKey(owner, repository, branch) })
    .select("syncProgress")
    .lean()
    .catch(() => null);
  const failedProgress = {
    stage: "failed",
    current: Number(previous?.syncProgress?.current || 0),
    total: Number(previous?.syncProgress?.total || 0),
    updatedAt: now.toISOString(),
  };
  return RepositorySyncState.findOneAndUpdate(
    { key: branchStateKey(owner, repository, branch) },
    {
      $set: {
        syncStatus: status || derived.status,
        lastError,
        lastErrorCode: code || derived.code,
        syncProgress: failedProgress,
        lastAttemptedAt: now,
        nextSyncAt,
      },
      $inc: { consecutiveFailures: 1 },
    },
    { returnDocument: "after" },
  ).lean();
}

async function markRepositoryUnavailable(owner, repository, status = "not_found", message = "", code = "") {
  if (!isDatabaseReady()) return null;
  return RepositorySyncState.updateMany(
    {
      owner: { $regex: new RegExp(`^${escapeRegExp(owner)}$`, "i") },
      repository: { $regex: new RegExp(`^${escapeRegExp(repository)}$`, "i") },
    },
    {
      $set: {
        syncStatus: status,
        lastError: String(message || "").slice(0, 500),
        lastErrorCode: code || (status === "not_found" ? "not_found" : status === "unauthorized" ? "authentication_failed" : ""),
        nextSyncAt: null,
        latestCommitSHA: "",
        activeCommitSHA: "",
      },
    },
  );
}

async function removeBranchState(owner, repository, branch) {
  if (!isDatabaseReady()) return 0;
  const result = await RepositorySyncState.deleteOne({ key: branchStateKey(owner, repository, branch) });
  return result.deletedCount || 0;
}

async function migrateRepositoryRename(oldOwner, oldRepo, newOwner, newRepo) {
  if (!isDatabaseReady()) return 0;
  const states = await RepositorySyncState.find({
    owner: { $regex: new RegExp(`^${escapeRegExp(oldOwner)}$`, "i") },
    repository: { $regex: new RegExp(`^${escapeRegExp(oldRepo)}$`, "i") },
  }).lean();
  let migrated = 0;
  for (const state of states) {
    const key = branchStateKey(newOwner, newRepo, state.branch);
    await RepositorySyncState.updateOne(
      { _id: state._id },
      {
        $set: {
          key,
          owner: normalizeIdentity(newOwner),
          repository: normalizeIdentity(newRepo),
        },
      },
    ).catch(() => null);
    migrated += 1;
  }
  return migrated;
}

async function acquireBranchLock(owner, repository, branch, holder, ttlMs = BRANCH_LOCK_MS) {
  if (!isDatabaseReady()) return true;
  const now = new Date();
  const token = holder || `worker:${process.pid}:${crypto.randomUUID()}`;
  const state = await RepositorySyncState.findOneAndUpdate(
    {
      key: branchStateKey(owner, repository, branch),
      $or: [{ syncLockUntil: null }, { syncLockUntil: { $lte: now } }],
    },
    { $set: { syncLockUntil: new Date(now.getTime() + ttlMs), syncLockOwner: token } },
    { returnDocument: "after" },
  ).lean();
  return state ? token : null;
}

async function releaseBranchLock(owner, repository, branch, holder) {
  if (!isDatabaseReady()) return;
  await RepositorySyncState.updateOne(
    { key: branchStateKey(owner, repository, branch), syncLockOwner: String(holder || "") },
    { $set: { syncLockUntil: null, syncLockOwner: "" } },
  ).catch(() => null);
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

module.exports = {
  branchStateKey,
  buildSyncMetadata,
  computeIsStale,
  shouldPublishSnapshot,
  setSyncProgress,
  ensureSyncState,
  touchBranch,
  getSyncState,
  getDefaultBranchState,
  claimOpenCheck,
  markSyncQueued,
  clearQueuedStatus,
  markSyncStarted,
  markSyncChecked,
  markSyncObserved,
  markSnapshotPublished,
  markSyncFailed,
  markRepositoryUnavailable,
  removeBranchState,
  migrateRepositoryRename,
  acquireBranchLock,
  releaseBranchLock,
};
