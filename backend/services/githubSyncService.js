const crypto = require("crypto");
const User = require("../models/User");
const GitHubCache = require("../models/GitHubCache");
const RepositorySnapshot = require("../models/RepositorySnapshot");
const RepositoryKnowledge = require("../models/RepositoryKnowledge");
const RepositorySyncState = require("../models/RepositorySyncState");
const { isDatabaseConnected } = require("../config/db");
const {
  githubRequest,
  getCacheEntryMeta,
  getGitHubDiagnostics,
  invalidateCacheByScope,
  isStaleGitHubData,
  classifySyncError,
} = require("./githubService");
const { enqueueJob, getJobByKey } = require("./backgroundJobService");
const { queueSnapshot, getSnapshotStatus } = require("./repositorySnapshotService");
const {
  getActivityScore,
  createEmptyActivityCalendar,
  getDeveloperDNA,
  getTopLanguages,
  getTopSkill,
} = require("../utils/analyzer");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const { detectBranchChange } = require("../utils/snapshotPlanner");
const {
  SYNC_INTERVAL_MS,
  SCHEDULER_BATCH_SIZE,
  BRANCH_LOCK_MS,
} = require("../config/sync");
const syncState = require("./repositorySyncStateService");
const { logTiming } = require("../utils/timing");

const PROFILE_POLL_MS = Number(process.env.GITHUB_PROFILE_POLL_MS || 12 * 60 * 60_000);
const MAX_POLL_BATCH = SCHEDULER_BATCH_SIZE;

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function branchSyncJobKey(owner, repository, branch) {
  return `branch-sync:${normalize(owner)}/${normalize(repository)}@${String(branch || "").trim()}`;
}

function repositoryPath(owner, repository) {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
}

function failureStatus(error) {
  return classifySyncError(error).status;
}

function isPermanentGitHubError(error) {
  if (!error) return false;
  return classifySyncError(error).permanent;
}

function retryAtFor(error) {
  const reset = Number(error?.rateLimitReset || 0);
  if (reset > 0) return new Date(reset * 1000);
  const retryAfter = Number(error?.retryAfter || 0);
  if (retryAfter > 0) return new Date(Date.now() + retryAfter * 1000);
  return null;
}

async function forgetRepositoryFailure(owner, repository) {
  if (!isDatabaseConnected()) return;
  await syncState.markRepositoryUnavailable(owner, repository, "not_found", "Repository is not available on GitHub.").catch(() => null);
}

function buildProfilePayload(githubUser, repos, socialAccounts = []) {
  const blogRaw = String(githubUser.blog || "").trim();
  const blog = !blogRaw ? "" : /^https?:\/\//i.test(blogRaw) ? blogRaw : `https://${blogRaw}`;
  const normalizedSocials = Array.isArray(socialAccounts)
    ? socialAccounts
        .map((item) => ({
          provider: String(item?.provider || "").trim().toLowerCase() || "link",
          url: String(item?.url || "").trim(),
        }))
        .filter((item) => /^https?:\/\//i.test(item.url))
    : [];

  return {
    githubId: Number(githubUser.id || 0) || undefined,
    name: githubUser.name || githubUser.login || "Unknown Developer",
    login: githubUser.login || "",
    avatar_url: githubUser.avatar_url || "",
    html_url: githubUser.html_url || "",
    bio: githubUser.bio || "",
    blog,
    location: githubUser.location || "",
    company: githubUser.company || "",
    twitterUsername: githubUser.twitter_username || "",
    socialAccounts: normalizedSocials,
    followers: Number(githubUser.followers || 0),
    following: Number(githubUser.following || 0),
    repoCount: Number(githubUser.public_repos || repos.length || 0),
    topSkill: getTopSkill(repos),
    dna: getDeveloperDNA(repos),
    topLanguages: getTopLanguages(repos),
    activityScore: getActivityScore(githubUser, repos, 0),
    contributionCount: 0,
    contributionSource: "unavailable",
    hasRealContributionActivity: false,
    activityCalendar: createEmptyActivityCalendar(),
  };
}

async function fetchAllUserRepos(username, options = {}) {
  const repos = [];
  for (let page = 1; ; page += 1) {
    const result = await githubRequest(
      `/users/${encodeURIComponent(username)}/repos`,
      { type: "owner", per_page: 100, sort: "updated", direction: "desc", page },
      { includeTopics: true, ...options },
    );
    repos.push(...result);
    if (result.length < 100) break;
  }
  return repos;
}

async function syncUserProfile(username, { force = false, priority = "background" } = {}) {
  const requestedKey = normalize(username);
  if (!requestedKey) throw Object.assign(new Error("Username is required"), { status: 400 });

  const reqOptions = { revalidate: true, force, priority, allowStaleOnFailure: false };
  const [githubUser, repos, socialAccounts] = await Promise.all([
    githubRequest(`/users/${encodeURIComponent(username)}`, {}, reqOptions),
    fetchAllUserRepos(username, reqOptions),
    githubRequest(`/users/${encodeURIComponent(username)}/social_accounts`, {}, { ...reqOptions, allowStaleOnFailure: true }).catch(() => []),
  ]);

  const canonicalLogin = normalize(githubUser.login || username);
  const profile = buildProfilePayload(githubUser, repos, socialAccounts);
  const stale = isStaleGitHubData(githubUser) || isStaleGitHubData(repos);
  const status = stale ? "stale" : "updated";
  const [userMeta, reposMeta] = await Promise.all([
    getCacheEntryMeta(`/users/${encodeURIComponent(username)}`),
    getCacheEntryMeta(`/users/${encodeURIComponent(username)}/repos`, { type: "owner", per_page: 100, sort: "updated", direction: "desc", page: 1 }),
  ]);

  if (isDatabaseConnected()) {
    const now = new Date();
    if (canonicalLogin && canonicalLogin !== requestedKey) {
      await User.deleteOne({ githubUsername: requestedKey });
    }
    await User.findOneAndUpdate(
      { githubUsername: canonicalLogin },
      {
        githubUsername: canonicalLogin,
        ...profile,
        repositories: repos,
        etag: userMeta?.etag || "",
        reposEtag: reposMeta?.etag || "",
        fetchedAt: now,
        lastSyncedAt: now,
        syncStatus: status,
        lastSyncError: "",
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    mongoWriteLog("users", "synced-profile", { username: canonicalLogin, repos: repos.length, syncStatus: status });
  }

  return {
    ...profile,
    repositories: repos,
    cache: { stale, status, fetchedAt: new Date(), etag: userMeta?.etag || "" },
  };
}

async function handleRepositoryRename(oldOwner, oldRepo, newOwner, newRepo) {
  await invalidateCacheByScope({ owner: oldOwner, repository: oldRepo });
  await syncState.migrateRepositoryRename(oldOwner, oldRepo, newOwner, newRepo).catch(() => null);
  if (!isDatabaseConnected()) return;
  await Promise.all([
    RepositorySnapshot.updateMany(
      { owner: { $regex: new RegExp(`^${oldOwner}$`, "i") }, repository: { $regex: new RegExp(`^${oldRepo}$`, "i") } },
      { $set: { owner: newOwner, repository: newRepo } },
    ),
    RepositoryKnowledge.updateMany(
      { owner: { $regex: new RegExp(`^${oldOwner}$`, "i") }, repository: { $regex: new RegExp(`^${oldRepo}$`, "i") } },
      { $set: { owner: newOwner, repository: newRepo } },
    ),
  ]);
}

/**
 * Fetch metadata safely for manual/webhook scheduling without blocking on
 * GitHub when a cached copy exists.
 */
async function resolveRepositoryIdentity(owner, repository, { force = false } = {}) {
  const repoData = await githubRequest(
    repositoryPath(owner, repository),
    {},
    {
      includeTopics: false,
      revalidate: force,
      priority: force ? "interactive" : "background",
      allowStaleOnFailure: true,
      allowExpiredCache: true,
    },
  );
  return {
    repoData,
    owner: repoData?.owner?.login || owner,
    repository: repoData?.name || repository,
    defaultBranch: repoData?.default_branch || "",
    private: Boolean(repoData?.private),
  };
}

/**
 * Queue a durable synchronization job for one branch. Repeated calls in the
 * same cycle collapse onto one job key; completed jobs can be re-armed for a
 * new cycle. This is the only path used by manual refresh and webhooks.
 */
async function scheduleRepositorySync(owner, repository, branch = "", { reason = "manual", force = false } = {}) {
  if (!isDatabaseConnected()) {
    throw Object.assign(new Error("Persistent synchronization storage is unavailable."), { status: 503 });
  }
  // Acknowledgement path must stay fast: resolve identity from cache (any
  // valid copy) and let the background job perform the forced revalidation.
  // Serializing a metadata fetch into the ack cost ~1s measured live.
  const identity = await resolveRepositoryIdentity(owner, repository, { force: false });
  if (identity.private) {
    throw Object.assign(new Error("Private repositories are not supported by this deployment."), { status: 403 });
  }
  const targetBranch = String(branch || identity.defaultBranch || "").trim();
  if (!targetBranch) {
    throw Object.assign(new Error("Repository has no branch to synchronize."), { status: 400 });
  }

  await syncState.ensureSyncState(identity.owner, identity.repository, targetBranch, {
    defaultBranch: Boolean(identity.defaultBranch && targetBranch === identity.defaultBranch),
  });

  const key = branchSyncJobKey(identity.owner, identity.repository, targetBranch);
  await enqueueJob(
    "sync",
    key,
    {
      kind: "repository",
      owner: identity.owner,
      repository: identity.repository,
      branch: targetBranch,
      reason,
      force,
    },
    { rearmCompleted: true, rearmFailed: true },
  );

  const job = await getJobByKey(key);
  if (job?.status === "queued") {
    await syncState.markSyncQueued(identity.owner, identity.repository, targetBranch, { reason }).catch(() => null);
  }
  const metadata = await getRepositorySyncMetadata(identity.owner, identity.repository, targetBranch);
  return {
    queued: job?.status === "queued",
    running: job?.status === "running",
    branch: targetBranch,
    defaultBranch: identity.defaultBranch,
    latestCommitSHA: metadata.latestCommitSHA,
    syncStatus: metadata.syncStatus,
    lastSyncedAt: metadata.lastSyncedAt,
    lastCheckedAt: metadata.lastCheckedAt,
    isStale: metadata.isStale,
    nextSyncAt: metadata.nextSyncAt,
    errorCode: metadata.errorCode || "",
    errorMessage: metadata.errorMessage || "",
  };
}

async function getRepositorySyncMetadata(owner, repository, branch, knownSnapshot, knownState) {
  const [state,snapshot] = await Promise.all([
    knownState || syncState.getSyncState(owner, repository, branch).catch(() => null),
    knownSnapshot === undefined ? getSnapshotStatus(owner, repository, branch).catch(() => null) : knownSnapshot,
  ]);
  const metadata = syncState.buildSyncMetadata(state, {
    snapshotStatus: snapshot?.status || "",
  });
  // Per-resource freshness (metadata/snapshot/activity/branches) and the
  // top-level rollup. The snapshot fields above remain for compatibility.
  const summary = branch
    ? await require("./resourceSyncStateService")
        .getResourceSyncSummary(owner, repository, branch, {
          snapshotState: state,
          snapshotStatus: snapshot?.status || "",
        })
        .catch(() => null)
    : null;
  return {
    ...metadata,
    branch,
    hasSnapshot: snapshot?.status === "ready",
    snapshotStatus: snapshot?.status || "missing",
    resources: summary?.resources || null,
    overallStatus: summary?.overallStatus || "",
  };
}

/**
 * Lightweight, throttled freshness trigger for repository page opens.
 * It never calls GitHub inside the HTTP request; it only claims the 15 minute
 * window and enqueues the durable branch HEAD check.
 */
async function maybeCheckFreshness(owner, repository, branch, { reason = "open" } = {}) {
  if (!isDatabaseConnected() || !owner || !repository || !branch) return { queued: false };
  const state = await syncState.getSyncState(owner, repository, branch).catch(() => null);
  if (!state) return { queued: false };
  if(state.syncStatus==="ready" && state.activeCommitSHA && Date.now()-new Date(state.lastCheckedAt).getTime()<require("../config/sync").OPEN_CHECK_MIN_INTERVAL_MS)return {queued:false,reason:"recently-checked"};
  if (state.syncStatus === "syncing" || state.syncStatus === "checking" || state.syncStatus === "queued") {
    return { queued: false, reason: "already-active" };
  }
  // Permanent authorization/not-found states must not cause repeated checks.
  if (state.syncStatus === "unauthorized" || state.syncStatus === "not_found") {
    return { queued: false, reason: state.syncStatus };
  }

  const claimed = await syncState.claimOpenCheck(owner, repository, branch).catch(() => null);
  if (!claimed) return { queued: false, reason: "recently-checked" };

  try {
    await enqueueJob(
      "sync",
      branchSyncJobKey(owner, repository, branch),
      { kind: "repository", owner, repository, branch, reason },
      { rearmCompleted: true, rearmFailed: true },
    );
    return { queued: true };
  } catch {
    await syncState.clearQueuedStatus(owner, repository, branch).catch(() => null);
    return { queued: false, reason: "queue-unavailable" };
  }
}

/**
 * Branch-aware synchronization. The active snapshot SHA is the comparison
 * point: a failed sync never changes cached data, and the new SHA is only
 * published after the snapshot job validates it.
 */
async function syncRepository(owner, repo, branch = "", options = {}) {
  const { force = false, priority = "background", reason = "manual", baseCommitSha = "" } = options;
  const repoPath = repositoryPath(owner, repo);
  const startedAt = Date.now();

  let identity;
  try {
    const identityStartedAt = Date.now();
    identity = await resolveRepositoryIdentity(owner, repo, { force });
    logTiming("identity", identityStartedAt, { repo: `${owner}/${repo}` });
  } catch (error) {
    if (error.status === 404) await forgetRepositoryFailure(owner, repo);
    else if (failureStatus(error) === "unauthorized") {
      await syncState
        .markRepositoryUnavailable(owner, repo, "unauthorized", "GitHub authorization is required for this repository.")
        .catch(() => null);
    }
    if (isPermanentGitHubError(error)) error.permanent = true;
    throw error;
  }

  const actualOwner = identity.owner;
  const actualRepo = identity.repository;
  if (normalize(actualOwner) !== normalize(owner) || normalize(actualRepo) !== normalize(repo)) {
    await handleRepositoryRename(owner, repo, actualOwner, actualRepo);
  }

  const targetBranch = String(branch || identity.defaultBranch || "").trim();
  if (!targetBranch) throw Object.assign(new Error("Repository has no default branch."), { status: 400 });

  const state = await syncState.ensureSyncState(actualOwner, actualRepo, targetBranch, {
    defaultBranch: Boolean(identity.defaultBranch && targetBranch === identity.defaultBranch),
  });

  if (identity.private) {
    await syncState
      .markSyncFailed(actualOwner, actualRepo, targetBranch, new Error("Private repositories are not supported by this deployment."), {
        status: "unauthorized",
        code: "access_denied",
        message: "Private repositories are not supported by this deployment",
      })
      .catch(() => null);
    return { skipped: true, private: true, owner: actualOwner, repository: actualRepo, branch: targetBranch };
  }

  const holder = `sync:${process.pid}:${crypto.randomUUID()}`;
  const lock = await syncState.acquireBranchLock(actualOwner, actualRepo, targetBranch, holder);
  if (!lock) {
    return {
      deferredUntil: new Date(Date.now() + 30_000),
      deferredReason: "Another worker is synchronizing this branch.",
    };
  }

  try {
    await syncState.markSyncStarted(actualOwner, actualRepo, targetBranch).catch(() => null);

    let latestCommits;
    try {
      const headStartedAt = Date.now();
      latestCommits = await githubRequest(
        `${repoPath}/commits`,
        { sha: targetBranch, per_page: 1 },
        { revalidate: true, priority, resourceType: "commits" },
      );
      logTiming("head-check", headStartedAt, { repo: `${actualOwner}/${actualRepo}`, branch: targetBranch });
    } catch (error) {
      if (error.status === 409) {
        // Empty repository: nothing to snapshot, but the check itself succeeded.
        await syncState.markSyncChecked(actualOwner, actualRepo, targetBranch, { latestCommitSHA: "" }).catch(() => null);
        return { skipped: true, reason: "empty-repository", owner: actualOwner, repository: actualRepo, branch: targetBranch };
      }
      if (error.status === 404) {
        await syncState
          .markSyncFailed(actualOwner, actualRepo, targetBranch, new Error("Branch not found on GitHub."), {
            status: "not_found",
            code: "not_found",
            message: "Branch not found on GitHub",
          })
          .catch(() => null);
        return { skipped: true, reason: "branch-not-found", owner: actualOwner, repository: actualRepo, branch: targetBranch };
      }
      // Let the outer catch record the failure once, with the correct status.
      if (isPermanentGitHubError(error)) error.permanent = true;
      throw error;
    }

    const latestSha = Array.isArray(latestCommits) && latestCommits[0]?.sha ? String(latestCommits[0].sha) : "";
    if (!latestSha) {
      throw new Error("GitHub did not report a branch HEAD commit.");
    }

    const detection = detectBranchChange(state, latestSha);

    if (!detection.changed) {
      const currentSnapshot = await getSnapshotStatus(actualOwner, actualRepo, targetBranch, state.activeCommitSHA || "");
      if (!currentSnapshot || currentSnapshot.status !== "ready") {
        // Metadata says the SHA is unchanged but the snapshot is missing or
        // failed: rebuild it without losing the previously active snapshot.
        const snapshot = await queueSnapshot(actualOwner, actualRepo, targetBranch, latestSha, {
          baseCommitSha: state.activeCommitSHA || baseCommitSha,
          reason,
        });
        if (snapshot?.reused) {
          await syncState.markSnapshotPublished(actualOwner, actualRepo, targetBranch, latestSha, {
            snapshotId: snapshot._id,
            changeSummary: snapshot.changeSummary || null,
          });
        } else {
          await syncState.markSyncObserved(actualOwner, actualRepo, targetBranch, {
            latestCommitSHA: latestSha,
            syncStatus: "syncing",
          });
          await syncState
            .setSyncProgress(actualOwner, actualRepo, targetBranch, { stage: "downloading files", current: 0, total: 0 })
            .catch(() => null);
        }
        return {
          owner: actualOwner,
          repository: actualRepo,
          branch: targetBranch,
          latestSha,
          commitsChanged: false,
          snapshotStatus: snapshot?.status || "queued",
          ...(await getRepositorySyncMetadata(actualOwner, actualRepo, targetBranch)),
        };
      }

      await syncState.markSyncChecked(actualOwner, actualRepo, targetBranch, { latestCommitSHA: latestSha });
      mongoWriteLog("repositorysyncstates", "unchanged", {
        owner: actualOwner,
        repository: actualRepo,
        branch: targetBranch,
        commit: latestSha.slice(0, 12),
      });
      return {
        owner: actualOwner,
        repository: actualRepo,
        branch: targetBranch,
        latestSha,
        commitsChanged: false,
        ...(await getRepositorySyncMetadata(actualOwner, actualRepo, targetBranch)),
      };
    }

    // The branch advanced. Queue a staged snapshot; the old snapshot remains
    // active until the new one is fully validated and published.
    const snapshot = await queueSnapshot(actualOwner, actualRepo, targetBranch, latestSha, {
      baseCommitSha: state.activeCommitSHA || baseCommitSha,
      reason,
    });
    if (snapshot?.reused) {
      await syncState.markSnapshotPublished(actualOwner, actualRepo, targetBranch, latestSha, {
        snapshotId: snapshot._id,
        changeSummary: snapshot.changeSummary || null,
      });
    } else {
      await syncState.markSyncObserved(actualOwner, actualRepo, targetBranch, {
        latestCommitSHA: latestSha,
        syncStatus: "syncing",
      });
      await syncState
        .setSyncProgress(actualOwner, actualRepo, targetBranch, { stage: "downloading files", current: 0, total: 0 })
        .catch(() => null);
    }

    // Branch-scoped GitHub cache entries describe the previous commit. Drop
    // them so the next file/commit request reads the new revision.
    await invalidateCacheByScope({
      owner: actualOwner,
      repository: actualRepo,
      branch: targetBranch,
      resourceTypes: ["contents", "commits", "derived"],
    });

    return {
      owner: actualOwner,
      repository: actualRepo,
      branch: targetBranch,
      latestSha,
      commitsChanged: true,
      previousSha: state.activeCommitSHA || "",
      snapshotStatus: snapshot?.status || "queued",
      ...(await getRepositorySyncMetadata(actualOwner, actualRepo, targetBranch)),
    };
  } catch (error) {
    await syncState
      .markSyncFailed(actualOwner, actualRepo, targetBranch, error, {
        retryAt: retryAtFor(error),
      })
      .catch(() => null);
    if (isPermanentGitHubError(error)) error.permanent = true;
    throw error;
  } finally {
    logTiming("sync-repository", startedAt, { repo: `${actualOwner}/${actualRepo}`, branch: targetBranch });
    await syncState.releaseBranchLock(actualOwner, actualRepo, targetBranch, holder).catch(() => null);
  }
}

let pollingInFlight = false;

async function pollStaleEntities() {
  if (pollingInFlight || !isDatabaseConnected()) return { queuedUsers: 0, queuedBranches: 0, skipped: true };
  const coreRate = getGitHubDiagnostics()?.rate?.core;
  if (coreRate && coreRate.remaining > 0 && coreRate.remaining <= 20 && coreRate.reset * 1000 > Date.now()) {
    return { queuedUsers: 0, queuedBranches: 0, skipped: true, reason: "low-rate-limit" };
  }
  pollingInFlight = true;
  try {
    const now = Date.now();
    const userCutoff = new Date(now - PROFILE_POLL_MS);
    const activeCutoff = new Date(now - require("../config/sync").ACTIVE_WINDOW_MS);

    // Projections are load-bearing for bandwidth: this poll runs hourly for
    // the lifetime of the process, and User documents embed the full
    // repositories array + activity calendar. Only the fields the enqueue
    // loop below actually reads are fetched, so an idle poll transfers
    // bytes rather than whole profile documents. Sorting/filtering still
    // happens server-side on the unprojected fields.
    const [staleUsers, dueBranches] = await Promise.all([
      User.find({
        $or: [{ lastSyncedAt: { $lt: userCutoff } }, { lastSyncedAt: { $exists: false } }],
        syncStatus: { $ne: "syncing" },
      })
        .sort({ lastSyncedAt: 1 })
        .limit(MAX_POLL_BATCH)
        .select("login githubUsername")
        .lean(),
      RepositorySyncState.find({
        lastAccessedAt: { $gte: activeCutoff },
        $or: [
          // Due branches. Authorization/not-found states are terminal and must
          // not be re-queued on every scheduler pass.
          {
            syncStatus: { $nin: ["syncing", "checking", "unauthorized", "not_found"] },
            nextSyncAt: { $lte: new Date(now) },
          },
          {
            syncStatus: { $nin: ["syncing", "checking", "unauthorized", "not_found"] },
            nextSyncAt: null,
          },
          // Recover branches whose worker lease expired mid-sync (process
          // restart) so they are never stuck in "syncing" forever.
          {
            syncStatus: { $in: ["syncing", "checking"] },
            lastAttemptedAt: { $lt: new Date(now - 2 * BRANCH_LOCK_MS) },
          },
        ],
      })
        .sort({ nextSyncAt: 1 })
        .limit(MAX_POLL_BATCH)
        .select("owner repository branch")
        .lean(),
    ]);

    let queuedUsers = 0;
    for (const user of staleUsers) {
      const username = user.login || user.githubUsername;
      if (!username) continue;
      await enqueueJob("sync", `sync:user:${normalize(username)}:${Math.floor(now / PROFILE_POLL_MS)}`, {
        kind: "user",
        username,
      }).catch(() => null);
      queuedUsers += 1;
    }

    let queuedBranches = 0;
    for (const branchState of dueBranches) {
      if (!branchState.owner || !branchState.repository || !branchState.branch) continue;
      try {
        await enqueueJob(
          "sync",
          branchSyncJobKey(branchState.owner, branchState.repository, branchState.branch),
          {
            kind: "repository",
            owner: branchState.owner,
            repository: branchState.repository,
            branch: branchState.branch,
            reason: "scheduled",
          },
          { rearmCompleted: true, rearmFailed: true },
        );
        // Advance only after the durable job exists. Failed jobs retry through
        // their own backoff, and a crash before this update re-selects the row.
        await RepositorySyncState.updateOne(
          { _id: branchState._id },
          { $set: { nextSyncAt: new Date(now + SYNC_INTERVAL_MS) } },
        ).catch(() => null);
        queuedBranches += 1;
      } catch {
        // Leave nextSyncAt untouched so the next scheduler pass retries.
      }
    }

    return { queuedUsers, queuedBranches };
  } finally {
    pollingInFlight = false;
  }
}

module.exports = {
  syncUserProfile,
  syncRepository,
  scheduleRepositorySync,
  getRepositorySyncMetadata,
  maybeCheckFreshness,
  branchSyncJobKey,
  handleRepositoryRename,
  pollStaleEntities,
};
