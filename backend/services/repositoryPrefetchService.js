// Background repository metadata prefetch triggered immediately after a GitHub
// profile (and its numeric user ID) is loaded. It deliberately reuses the
// existing durable BackgroundJob queue and the existing GitHubCache / User
// collections instead of creating a second caching layer.
//
// Stage A only: public repository metadata + a small bounded number of default
// branch HEAD SHA checks. Source files/trees are NEVER downloaded here; they
// remain on-demand (Stage C) or incremental on repository open (Stage B).

const User = require("../models/User");
const BackgroundJob = require("../models/BackgroundJob");
const { isDatabaseConnected } = require("../config/db");
const {
  githubRequest,
  getCacheEntryMeta,
  isStaleGitHubData,
  classifySyncError,
} = require("./githubService");
const { enqueueJob, getJobByKey } = require("./backgroundJobService");
const {
  getActivityScore,
  getDeveloperDNA,
  getTopLanguages,
  getTopSkill,
} = require("../utils/analyzer");
const syncState = require("./repositorySyncStateService");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const { logTiming } = require("../utils/timing");
const {
  PREFETCH_FRESH_MS,
  PREFETCH_RETRY_COOLDOWN_MS,
  PREFETCH_MAX_PAGES,
  PREFETCH_HEAD_CHECKS,
  PREFETCH_HEAD_CHECK_TTL_MS,
  PREFETCH_TIMEOUT_MS,
  MAX_CONCURRENT_PREFETCHES,
} = require("../config/sync");

const USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const REPO_PARAMS = { type: "owner", per_page: 100, sort: "updated", direction: "desc" };

// Active prefetch keys in this process. Combined with the durable unique job
// key and worker lease this stops duplicate work both locally and across a
// Render restart.
const activePrefetches = new Set();

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function prefetchJobKey(githubId, username) {
  const id = Number(githubId);
  return Number.isInteger(id) && id > 0
    ? `prefetch:user:${id}`
    : `prefetch:user:login:${normalize(username)}`;
}

function isFreshPrefetch(user, now = Date.now()) {
  if (!user?.reposPrefetchedAt || user.reposPrefetchStatus !== "updated") return false;
  if (!Array.isArray(user.repositories)) return false;
  const fetchedAt = new Date(user.reposPrefetchedAt).getTime();
  return Number.isFinite(fetchedAt) && now - fetchedAt < PREFETCH_FRESH_MS;
}

/**
 * Enqueue a durable, deduplicated repository metadata prefetch without calling
 * GitHub in the profile request. Never throws: a scheduling failure must never
 * break profile search.
 */
async function scheduleUserRepositoryPrefetch({ githubId = null, username = "", reason = "profile-loaded" } = {}) {
  const cleanUsername = String(username || "").trim();
  if (!USERNAME_PATTERN.test(cleanUsername)) return { queued: false, reason: "invalid-username" };
  if (!isDatabaseConnected()) return { queued: false, reason: "database-unavailable" };

  try {
    const id = Number(githubId) || null;
    const key = prefetchJobKey(id, cleanUsername);
    const user = await User.findOne({ githubUsername: normalize(cleanUsername) })
      .select({githubId:1,repositories:{$slice:1},reposPrefetchedAt:1,reposPrefetchStatus:1,reposPrefetchCheckedAt:1})
      .lean();

    if (isFreshPrefetch(user)) return { queued: false, reason: "fresh" };

    const existing = await getJobByKey(key).catch(() => null);
    if (existing && (existing.status === "queued" || existing.status === "running")) {
      return { queued: false, reason: "already-scheduled" };
    }
    // Legacy users without githubId use a login-based key; avoid starting a
    // second job under the ID-based key once the ID becomes known.
    const escapedUsername = cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const activeForUser = await BackgroundJob.findOne({
      type: "prefetch",
      status: { $in: ["queued", "running"] },
      $or: [
        { "payload.username": { $regex: `^${escapedUsername}$`, $options: "i" } },
        ...(id ? [{ "payload.githubId": id }] : []),
      ],
    })
      .lean()
      .catch(() => null);
    if (activeForUser) return { queued: false, reason: "already-scheduled" };
    if (existing?.status === "failed") {
      const updatedAt = new Date(existing.updatedAt || existing.runAfter || 0).getTime();
      if (Number.isFinite(updatedAt) && Date.now() - updatedAt < PREFETCH_RETRY_COOLDOWN_MS) {
        return { queued: false, reason: "recently-failed" };
      }
    }

    await enqueueJob(
      "prefetch",
      key,
      { githubId: id, username: cleanUsername, reason },
      { rearmCompleted: true, rearmFailed: true },
    );
    // `checked` is distinct from `prefetched`: scheduling a job does not make
    // stale data look fresh, and never erases the last successful timestamp.
    await User.updateOne(
      { githubUsername: normalize(cleanUsername) },
      { $set: { reposPrefetchCheckedAt: new Date(), reposPrefetchStatus: "queued", reposPrefetchError: "" } },
    ).catch(() => null);
    return { queued: true, key };
  } catch {
    return { queued: false, reason: "scheduling-failed" };
  }
}

function isPublicRepository(repo) {
  return Boolean(repo && !repo.private && repo.visibility !== "private" && repo.name && REPO_NAME_PATTERN.test(repo.name));
}

async function fetchPublicRepositories(username) {
  const repos = [];
  const pages = [];
  let partial = false;
  for (let page = 1; page <= PREFETCH_MAX_PAGES; page += 1) {
    try {
      const result = await githubRequest(
        `/users/${encodeURIComponent(username)}/repos`,
        { ...REPO_PARAMS, page },
        {
          includeTopics: true,
          priority: "background",
          timeout: PREFETCH_TIMEOUT_MS,
        },
      );
      if (!Array.isArray(result)) break;
      partial = partial || isStaleGitHubData(result);
      pages.push(page);
      for (const repo of result) {
        if (isPublicRepository(repo)) repos.push(repo);
      }
      if (result.length < 100) break;
    } catch (error) {
      // Keep already cached pages intact, but rethrow the original error so
      // durable retries honor Retry-After / X-RateLimit-Reset headers.
      // A partial list must never be published as complete.
      throw error;
    }
  }
  return { repos, pages, partial };
}

/**
 * Record the latest default-branch commit SHA for a small bounded subset of
 * repositories using GitHubCache-backed HEAD checks. No tree/blob/source data
 * is requested; unchanged SHAs let Stage B reuse the existing cached snapshot.
 */
async function enrichDefaultBranchShas(repos) {
  if (PREFETCH_HEAD_CHECKS <= 0 || !isDatabaseConnected()) return 0;
  const candidates = repos
    .filter((repo) => repo.default_branch && repo.owner?.login)
    .sort((a, b) => String(b.pushed_at || b.updated_at || "").localeCompare(String(a.pushed_at || a.updated_at || "")))
    .slice(0, PREFETCH_HEAD_CHECKS);

  let checked = 0;
  for (const repo of candidates) {
    const owner = String(repo.owner.login);
    const name = String(repo.name);
    const branch = String(repo.default_branch);
    if (!USERNAME_PATTERN.test(owner) || !REPO_NAME_PATTERN.test(name)) continue;
    if (checked >= PREFETCH_HEAD_CHECKS) break;

    try {
      const state = await syncState.getSyncState(owner, name, branch).catch(() => null);
      if (state && ["syncing", "checking", "queued"].includes(state.syncStatus)) continue;
      const checkedAt = state?.lastCheckedAt ? new Date(state.lastCheckedAt).getTime() : 0;
      if (state?.latestCommitSHA && checkedAt && Date.now() - checkedAt < PREFETCH_HEAD_CHECK_TTL_MS) continue;

      const commits = await githubRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits`,
        { sha: branch, per_page: 1 },
        {
          priority: "background",
          resourceType: "commits",
          timeout: PREFETCH_TIMEOUT_MS,
        },
      );
      const sha = Array.isArray(commits) && commits[0]?.sha ? String(commits[0].sha) : "";
      if (sha) {
        await syncState.ensureSyncState(owner, name, branch, { defaultBranch: true }).catch(() => null);
        await syncState
          .markSyncObserved(owner, name, branch, {
            latestCommitSHA: sha,
            syncStatus: state?.syncStatus || "idle",
          })
          .catch(() => null);
        checked += 1;
      }
    } catch (error) {
      // One unavailable repository must never abort caching the rest. On rate
      // limits, stop the remaining optional checks to preserve interactive quota.
      if (error?.rateLimited || error?.status === 429) break;
    }
  }
  return checked;
}

function derivedProfileFields(existingUser, repos, githubId) {
  return {
    ...(githubId ? { githubId } : {}),
    repoCount: Number(existingUser?.repoCount || repos.length || 0),
    topSkill: getTopSkill(repos),
    dna: getDeveloperDNA(repos),
    topLanguages: getTopLanguages(repos),
    activityScore: getActivityScore(
      {
        followers: existingUser?.followers || 0,
      },
      repos,
      Number(existingUser?.contributionCount || 0),
    ),
  };
}

/**
 * Durable job handler invoked by backgroundJobService.runJob().
 */
async function runUserRepositoryPrefetch(payload = {}) {
  const startedAt = Date.now();
  const username = String(payload.username || "").trim();
  if (!USERNAME_PATTERN.test(username)) {
    const error = new Error("Invalid prefetch username");
    error.permanent = true;
    throw error;
  }
  if (!isDatabaseConnected()) {
    throw Object.assign(new Error("Persistent cache database is unavailable."), { status: 503 });
  }

  const key = prefetchJobKey(payload.githubId, username);
  if (activePrefetches.has(key) || activePrefetches.size >= MAX_CONCURRENT_PREFETCHES) {
    return {
      deferredUntil: Date.now() + 30_000,
      deferredReason: "Repository prefetch concurrency limit reached.",
    };
  }
  activePrefetches.add(key);
  try {
    const { repos, pages, partial } = await fetchPublicRepositories(username);
    if (partial) {
      // Do not overwrite a complete cached list with a partial result. Throwing
      // keeps the durable job alive for a later retry while GitHubCache retains
      // every page that did succeed.
      const error = new Error("Incomplete repository metadata prefetch");
      error.retryAfter = 30;
      throw error;
    }

    const canonicalLogin = normalize(username);
    const existing = await User.findOne({ githubUsername: canonicalLogin })
      .select("repositories reposPrefetchedAt followers repoCount contributionCount")
      .lean()
      .catch(() => null);
    const previousPrefetchedAt = new Date(existing?.reposPrefetchedAt || 0).getTime();
    if (previousPrefetchedAt > startedAt && Array.isArray(existing?.repositories)) {
      return { ok: true, skipped: "newer-cache", username: canonicalLogin };
    }

    const headChecks = await enrichDefaultBranchShas(repos);
    const now = new Date();
    const githubId = Number(payload.githubId) || Number(existing?.githubId) || null;
    const derived = derivedProfileFields(existing, repos, githubId);

    await User.findOneAndUpdate(
      { githubUsername: canonicalLogin },
      {
        $set: {
          ...derived,
          repositories: repos,
          fetchedAt: now,
          lastSyncedAt: now,
          syncStatus: "updated",
          reposPrefetchedAt: now,
          reposPrefetchCheckedAt: now,
          reposPrefetchStatus: "updated",
          reposPrefetchError: "",
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );

    mongoWriteLog("users", "prefetched-repositories", {
      username: canonicalLogin,
      repositories: repos.length,
      pages: pages.length,
      headChecks,
    });
    logTiming("repository-prefetch", startedAt, {
      username: canonicalLogin,
      pages: pages.length,
      repositories: repos.length,
      headChecks,
    });
    return {
      ok: true,
      username: canonicalLogin,
      pages: pages.length,
      repositories: repos.length,
      headChecks,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    // Record only the check timestamp and a sanitized status; cached repository
    // data and the last successful prefetch timestamp are left untouched.
    await User.updateOne(
      { githubUsername: normalize(username) },
      {
        $set: {
          reposPrefetchCheckedAt: new Date(),
          reposPrefetchStatus: "failed",
          reposPrefetchError: String(classifySyncError(error).message || "Repository prefetch failed").slice(0, 300),
        },
      },
    ).catch(() => null);
    throw error;
  } finally {
    activePrefetches.delete(key);
  }
}

// Read-only diagnostic helper: metadata about the stored repository-list cache
// without issuing an upstream GitHub request.
async function getPrefetchCacheMeta(username) {
  if (!isDatabaseConnected()) return null;
  const user = await User.findOne({ githubUsername: normalize(username) })
    .select("githubId reposPrefetchedAt reposPrefetchCheckedAt reposPrefetchStatus repositories")
    .lean()
    .catch(() => null);
  const pageOne = await getCacheEntryMeta(
    `/users/${encodeURIComponent(String(username || "").trim())}/repos`,
    { ...REPO_PARAMS, page: 1 },
  ).catch(() => null);
  return {
    fresh: isFreshPrefetch(user),
    reposPrefetchedAt: user?.reposPrefetchedAt || null,
    reposPrefetchCheckedAt: user?.reposPrefetchCheckedAt || null,
    reposPrefetchStatus: user?.reposPrefetchStatus || "idle",
    repositories: Array.isArray(user?.repositories) ? user.repositories.length : 0,
    pageOneFetchedAt: pageOne?.fetchedAt || null,
  };
}

module.exports = {
  prefetchJobKey,
  isFreshPrefetch,
  scheduleUserRepositoryPrefetch,
  runUserRepositoryPrefetch,
  getPrefetchCacheMeta,
};
