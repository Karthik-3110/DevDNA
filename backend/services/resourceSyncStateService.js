const ResourceSyncState = require("../models/ResourceSyncState");
const { isDatabaseConnected } = require("../config/db");
const { classifySyncError } = require("./githubService");
const syncStateService = require("./repositorySyncStateService");
const {
  METADATA_FRESH_MS,
  BRANCHES_FRESH_MS,
  ACTIVITY_FRESH_MS,
} = require("../config/sync");

const FAILURE_STATUSES = new Set([
  "failed",
  "unauthorized",
  "not_found",
  "rate_limited",
  "network_error",
  "temporarily_unavailable",
  "internal_error",
]);

const ACTIVE_STATUSES = new Set(["queued", "checking", "syncing"]);

function resourceKey(owner, repository, resource, branch = "") {
  return `${String(owner || "").trim().toLowerCase()}/${String(repository || "").trim().toLowerCase()}#${resource}@${String(branch || "").trim()}`;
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

async function getResourceRecord(owner, repository, resource, branch = "") {
  if (!isDatabaseConnected() || !owner || !repository || !resource) return null;
  return ResourceSyncState.findOne({ key: resourceKey(owner, repository, resource, branch) }).lean();
}

async function recordResourceSuccess(owner, repository, resource, branch = "") {
  if (!isDatabaseConnected() || !owner || !repository || !resource) return null;
  const now = new Date();
  return ResourceSyncState.findOneAndUpdate(
    { key: resourceKey(owner, repository, resource, branch) },
    {
      $setOnInsert: {
        key: resourceKey(owner, repository, resource, branch),
        owner: String(owner).trim(),
        repository: String(repository).trim(),
        resource,
        branch: String(branch || "").trim(),
      },
      $set: {
        lastSuccessfulSyncAt: now,
        lastCheckedAt: now,
        lastAttemptedAt: now,
        syncStatus: "ready",
        lastError: "",
        lastErrorCode: "",
        consecutiveFailures: 0,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();
}

async function recordResourceFailure(owner, repository, resource, branch, error) {
  if (!isDatabaseConnected() || !owner || !repository || !resource) return null;
  const now = new Date();
  const info = classifySyncError(error);
  return ResourceSyncState.findOneAndUpdate(
    { key: resourceKey(owner, repository, resource, branch) },
    {
      $setOnInsert: {
        key: resourceKey(owner, repository, resource, branch),
        owner: String(owner).trim(),
        repository: String(repository).trim(),
        resource,
        branch: String(branch || "").trim(),
      },
      $set: {
        syncStatus: info.status,
        lastError: info.message,
        lastErrorCode: info.code,
        lastCheckedAt: now,
        lastAttemptedAt: now,
      },
      $inc: { consecutiveFailures: 1 },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();
}

const RESOURCE_FRESH_MS = {
  metadata: METADATA_FRESH_MS,
  branches: BRANCHES_FRESH_MS,
  activity: ACTIVITY_FRESH_MS,
};

// A fresh cache hit proves the displayed payload is current without moving
// lastSuccessfulSyncAt (that only changes on a real fetch). It clears a
// failure recorded for a different cache key/attempt while the last
// successful sync is still inside its freshness window.
async function recordResourceValidated(owner, repository, resource, branch = "") {
  if (!isDatabaseConnected() || !owner || !repository || !resource) return null;
  const freshMs = RESOURCE_FRESH_MS[resource];
  if (!freshMs) return null;
  return ResourceSyncState.updateOne(
    {
      key: resourceKey(owner, repository, resource, branch),
      syncStatus: { $in: [...FAILURE_STATUSES] },
      lastSuccessfulSyncAt: { $gte: new Date(Date.now() - freshMs) },
    },
    {
      $set: {
        syncStatus: "ready",
        lastError: "",
        lastErrorCode: "",
        consecutiveFailures: 0,
      },
    },
  ).lean();
}

async function recordResourceAttempt(owner, repository, resource, branch = "") {
  if (!isDatabaseConnected() || !owner || !repository || !resource) return null;
  const now = new Date();
  return ResourceSyncState.findOneAndUpdate(
    { key: resourceKey(owner, repository, resource, branch) },
    {
      $setOnInsert: {
        key: resourceKey(owner, repository, resource, branch),
        owner: String(owner).trim(),
        repository: String(repository).trim(),
        resource,
        branch: String(branch || "").trim(),
      },
      $set: { syncStatus: "checking", lastAttemptedAt: now },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();
}

// Pure presentation of one tracked resource: a missing record is stale/idle,
// never silently "fresh".
function buildResourceStatus(record, freshMs, now = Date.now()) {
  if (!record) {
    return {
      lastSuccessfulSyncAt: null,
      lastCheckedAt: null,
      syncStatus: "idle",
      isStale: true,
      lastError: "",
      errorCode: "",
    };
  }
  const successAt = timeValue(record.lastSuccessfulSyncAt);
  const status = String(record.syncStatus || "idle");
  return {
    lastSuccessfulSyncAt: toIso(record.lastSuccessfulSyncAt),
    lastCheckedAt: toIso(record.lastCheckedAt),
    syncStatus: status,
    isStale: FAILURE_STATUSES.has(status) || !successAt || now - successAt >= freshMs,
    lastError: String(record.lastError || ""),
    errorCode: String(record.lastErrorCode || ""),
  };
}

function isResourceFresh(resource) {
  return Boolean(resource?.lastSuccessfulSyncAt) && !resource.isStale;
}

// Pure rollup for the top-level repository status. The snapshot alone never
// decides this: every required resource must be current for "up_to_date".
function computeOverallStatus(resources) {
  const list = Object.values(resources || {});
  if (!list.length) return "cached";
  if (list.some((resource) => ACTIVE_STATUSES.has(resource?.syncStatus))) return "updating";
  if (list.every(isResourceFresh)) return "up_to_date";
  const anyFailure = list.some((resource) => FAILURE_STATUSES.has(resource?.syncStatus));
  if (anyFailure && list.some(isResourceFresh)) return "partially_updated";
  if (anyFailure) return "update_failed";
  return "cached";
}

// Callers that already loaded the branch state/snapshot pass them in to avoid
// querying twice per status poll.
async function getResourceSyncSummary(owner, repository, branch = "", prefetched = {}) {
  const cleanBranch = String(branch || "").trim();
  const wantState = cleanBranch && prefetched.snapshotState === undefined;
  const [metadataRecord, branchesRecord, activityRecord, fetchedState] = await Promise.all([
    getResourceRecord(owner, repository, "metadata", ""),
    getResourceRecord(owner, repository, "branches", ""),
    cleanBranch ? getResourceRecord(owner, repository, "activity", cleanBranch) : Promise.resolve(null),
    wantState ? syncStateService.getSyncState(owner, repository, cleanBranch).catch(() => null) : Promise.resolve(null),
  ]);
  const snapshotState = prefetched.snapshotState !== undefined ? prefetched.snapshotState : fetchedState;

  let snapshotStatus = prefetched.snapshotStatus || "";
  if (cleanBranch && prefetched.snapshotStatus === undefined) {
    try {
      const snapshot = await require("./repositorySnapshotService").getSnapshotStatus(owner, repository, cleanBranch);
      snapshotStatus = snapshot?.status || "";
    } catch {
      snapshotStatus = "";
    }
  }
  const snapshotMeta = syncStateService.buildSyncMetadata(snapshotState, { snapshotStatus });
  const snapshotAnchor = [snapshotMeta.lastSyncedAt, snapshotMeta.lastCheckedAt]
    .filter(Boolean)
    .sort()
    .pop() || null;

  const resources = {
    metadata: buildResourceStatus(metadataRecord, METADATA_FRESH_MS),
    snapshot: {
      lastSuccessfulSyncAt: snapshotMeta.syncStatus === "ready" ? snapshotAnchor : snapshotMeta.lastSyncedAt,
      lastCheckedAt: snapshotMeta.lastCheckedAt,
      syncStatus: snapshotMeta.syncStatus,
      isStale: snapshotMeta.isStale,
      lastError: snapshotMeta.lastError,
      errorCode: snapshotMeta.errorCode,
      progress: snapshotMeta.progress || null,
    },
    activity: buildResourceStatus(activityRecord, ACTIVITY_FRESH_MS),
    branches: buildResourceStatus(branchesRecord, BRANCHES_FRESH_MS),
  };

  return { resources, overallStatus: computeOverallStatus(resources) };
}

module.exports = {
  FAILURE_STATUSES,
  resourceKey,
  getResourceRecord,
  recordResourceSuccess,
  recordResourceFailure,
  recordResourceAttempt,
  recordResourceValidated,
  buildResourceStatus,
  computeOverallStatus,
  isResourceFresh,
  getResourceSyncSummary,
};
