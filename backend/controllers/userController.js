const User = require("../models/User");
const { isDatabaseConnected } = require("../config/db");
const { githubRequest, getGitHubErrorPayload, isStaleGitHubData, requirePersistentCache, getCachedDerived, cacheDerived } = require("../services/githubService");
const { scheduleUserRepositoryPrefetch } = require("../services/repositoryPrefetchService");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const { logTiming } = require("../utils/timing");
const {
  getActivityScore,
  createEmptyActivityCalendar,
  getDeveloperDNA,
  getTopLanguages,
  getTopSkill,
} = require("../utils/analyzer");

const CACHE_DURATION_MS = 12 * 60 * 60 * 1000;
const STALE_DURATION_MS = 48 * 60 * 60 * 1000;
const profileInFlight = new Map();
const uncachedSearchBuckets = new Map();

function allowUncachedSearch(ip) {
  const now = Date.now(); const recent = (uncachedSearchBuckets.get(ip) || []).filter((time) => now - time < 60_000);
  if (recent.length >= 10) return false;
  recent.push(now); uncachedSearchBuckets.set(ip, recent); return true;
}

async function fetchGitHubUser(username, options = {}) {
  return githubRequest(`/users/${encodeURIComponent(username)}`, {}, options);
}

async function fetchGitHubSocialAccounts(username, options = {}) {
  const derivedKey = `social_accounts:${normalizeUsername(username)}`;
  if (!options.revalidate && !options.force) {
    const cachedEmpty = await getCachedDerived(derivedKey).catch(() => null);
    if (Array.isArray(cachedEmpty)) return cachedEmpty;
  }
  try {
    const result = await githubRequest(
      `/users/${encodeURIComponent(username)}/social_accounts`,
      {},
      { ...options, allowStaleOnFailure: true },
    );
    return Array.isArray(result) ? result : [];
  } catch {
    if (!options.revalidate && !options.force) {
      await cacheDerived(derivedKey, [], { resourceType: "social-accounts", owner: username }).catch(() => null);
    }
    return [];
  }
}

function normalizeWebsiteUrl(rawUrl) {
  const value = String(rawUrl || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

function normalizeSocialAccounts(accounts = []) {
  if (!Array.isArray(accounts)) return [];
  return accounts
    .map((item) => ({
      provider: String(item?.provider || "").trim().toLowerCase() || "link",
      url: String(item?.url || "").trim(),
    }))
    .filter((item) => /^https?:\/\//i.test(item.url));
}

function buildProfile(githubUser, repos, socialAccounts = []) {
  const activityCalendar = createEmptyActivityCalendar();
  const topSkill = getTopSkill(repos);
  const dna = getDeveloperDNA(repos);
  const topLanguages = getTopLanguages(repos);
  const normalizedSocials = normalizeSocialAccounts(socialAccounts);
  const blog = normalizeWebsiteUrl(githubUser.blog);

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
    topSkill,
    dna,
    topLanguages,
    activityScore: getActivityScore(githubUser, repos, 0),
    contributionCount: 0,
    contributionSource: "unavailable",
    hasRealContributionActivity: false,
    activityCalendar,
  };
}

function normalizeUsername(username) {
  return username.trim().toLowerCase();
}

async function getStoredUser(username) {
  if (!isDatabaseConnected()) {
    return null;
  }

  // Exclude the embedded repositories array so profile reads stay lightweight.
  return User.findOne({ githubUsername: normalizeUsername(username) }).select("-repositories").lean();
}

async function saveUser(username, profile, repositories = undefined, syncStatus = "updated", lastSyncError = "") {
  if (!isDatabaseConnected()) {
    return;
  }

  // Omitting `repositories` preserves a previously prefetched list when only
  // profile fields are refreshed. It is never replaced with an empty array.
  const repositoryUpdate = Array.isArray(repositories) ? { repositories } : {};
  await User.findOneAndUpdate(
    { githubUsername: normalizeUsername(username) },
    { githubUsername: normalizeUsername(username), ...profile, ...repositoryUpdate, fetchedAt: new Date(), syncStatus, lastSyncError },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  );
  mongoWriteLog("users", "saved-profile", { username: normalizeUsername(username), repositories: Array.isArray(repositories) ? repositories.length : "preserved", status: syncStatus });
}

async function markProfileSyncFailed(username, error) {
  if (!isDatabaseConnected()) return;
  try {
    await User.updateOne(
      { githubUsername: normalizeUsername(username) },
      { $set: { syncStatus: "failed", lastSyncError: String(error?.message || "GitHub refresh failed").slice(0, 300) } },
    );
    mongoWriteLog("users", "marked-sync-failed", { username: normalizeUsername(username) });
  } catch {
    // The original GitHub refresh failure is more useful than a secondary log failure.
  }
}

function isCacheFresh(storedUser) {
  if (!storedUser?.updatedAt) {
    // Documents created before timestamps were added must be refreshed once.
    return false;
  }

  const updatedAt = new Date(storedUser.fetchedAt || storedUser.updatedAt).getTime();
  return Number.isFinite(updatedAt) && Date.now() - updatedAt < CACHE_DURATION_MS;
}

function profileFromStoredUser(storedUser) {
  // Timestamps and prefetch bookkeeping are internal cache metadata and must
  // not change the API payload.
  const {
    createdAt,
    updatedAt,
    fetchedAt,
    syncStatus,
    lastSyncError,
    repositories,
    reposPrefetchedAt,
    reposPrefetchCheckedAt,
    reposPrefetchStatus,
    reposPrefetchError,
    ...profile
  } = storedUser;
  return profile;
}

// True only after the background prefetch has published the repository list.
// `getStoredUser` excludes the embedded repositories array for bandwidth, so
// the prefetch status/timestamp fields are the authoritative signal there.
// While warming, the existing frontend "syncing" badge triggers one profile
// re-read so derived DNA/top languages update once metadata is cached.
function hasPrefetchedRepos(storedUser) {
  return Boolean(
    storedUser &&
      (Array.isArray(storedUser.repositories) && storedUser.repositories.length > 0 ||
        storedUser.reposPrefetchStatus === "updated" ||
        storedUser.reposPrefetchedAt),
  );
}

function isGitHubError(error) {
  return Boolean(error.isGitHubError);
}

async function getUserProfile(request, response) {
  const username = request.params.username ? request.params.username.trim() : "";

  if (!username) {
    return response.status(400).json({
      message: "Username is required",
    });
  }

  const refresh = String(request.query.refresh || "").toLowerCase() === "true";
  const startedAt = Date.now();
  let storedUser = null;

  try {
    requirePersistentCache();
    // A manual refresh deliberately skips the cache read and always calls GitHub.
    if (!refresh) {
      const cacheStartedAt = Date.now();
      storedUser = await getStoredUser(username);
      logTiming("profile-cache-lookup", cacheStartedAt, { id: request.requestId, hit: Boolean(storedUser) });
    }

    // Fresh profile metadata is served for twelve hours.
    if (storedUser && isCacheFresh(storedUser)) {
      void scheduleUserRepositoryPrefetch({
        githubId: storedUser.githubId,
        username: storedUser.login || username,
        reason: "profile-cache-hit",
      });
      response.setHeader?.("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
      logTiming("profile-endpoint", startedAt, { id: request.requestId, source: "cache-fresh" });
      const warming = !hasPrefetchedRepos(storedUser);
      return response.json({
        ...profileFromStoredUser(storedUser),
        cache: {
          stale: false,
          status: warming ? "syncing" : "cached",
          repositoryPrefetch: warming ? "warming" : "ready",
          fetchedAt: storedUser.fetchedAt || storedUser.updatedAt,
        },
      });
    }
    if (!storedUser && !allowUncachedSearch(String(request.ip || request.socket?.remoteAddress || "unknown"))) {
      return response.status(429).json({ message: "Too many uncached profile searches. Please wait a minute." });
    }
    if (storedUser && !refresh && Date.now() - new Date(storedUser.fetchedAt || storedUser.updatedAt).getTime() < STALE_DURATION_MS) {
      void scheduleUserRepositoryPrefetch({
        githubId: storedUser.githubId,
        username: storedUser.login || username,
        reason: "profile-cache-stale",
      });
      scheduleProfileRefresh(username);
      const status = storedUser.syncStatus === "failed" ? "failed" : "syncing";
      response.setHeader?.("Cache-Control", "private, no-store");
      logTiming("profile-endpoint", startedAt, { id: request.requestId, source: "cache-stale" });
      return response.json({ ...profileFromStoredUser(storedUser), cache: { stale: true, status, fetchedAt: storedUser.fetchedAt || storedUser.updatedAt } });
    }
    const freshProfile = await refreshProfile(username, refresh);
    if (!refresh) {
      response.setHeader?.("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    }
    logTiming("profile-endpoint", startedAt, { id: request.requestId, source: "github" });
    return response.json(freshProfile);
  } catch (error) {
    console.error("Failed to load GitHub profile:", error.githubMessage || error.message);

    // For normal requests, keep the app available when GitHub is temporarily
    // unavailable or rate-limited. refresh=true never falls back to the cache.
    if (!refresh && storedUser && isGitHubError(error) && error.status !== 404) {
      return response.json({ ...profileFromStoredUser(storedUser), cache: { stale: true, status: "failed", fetchedAt: storedUser.fetchedAt || storedUser.updatedAt } });
    }

    if (error.databaseUnavailable) return response.status(503).json({ message: "Persistent cache is unavailable; GitHub requests are paused.", cache: { status: "failed" } });
    if (error.status === 404) {
      return response.status(404).json({
        message: "User not found",
      });
    }

    if (isGitHubError(error)) {
      const payload = getGitHubErrorPayload(error, "user");
      return response.status(payload.status).json(payload);
    }

    return response.status(500).json({
      message: "Failed to fetch GitHub profile",
    });
  }
}

async function refreshProfile(username, forceRevalidate = false) {
  const key = `${normalizeUsername(username)}:${forceRevalidate ? "force" : "normal"}`;
  if (profileInFlight.has(key)) return profileInFlight.get(key);
  const task = (async () => {
    const reqOpts = forceRevalidate ? { revalidate: true, allowStaleOnFailure: false } : {};
    // Only the GitHub profile (which carries the numeric user ID) is awaited
    // here. Repository pagination is handed to a durable background prefetch
    // job so profile search stays fast even on a cold Render instance.
    const [githubUser, socialAccounts] = await Promise.all([
      fetchGitHubUser(username, reqOpts),
      fetchGitHubSocialAccounts(username, reqOpts),
    ]);
    const canonicalLogin = normalizeUsername(githubUser.login || username);
    const storedRepos = isDatabaseConnected()
      ? await User.findOne({ githubUsername: canonicalLogin || normalizeUsername(username) })
          .select("repositories reposPrefetchStatus reposPrefetchedAt")
          .lean()
          .catch(() => null)
      : null;
    if (canonicalLogin && canonicalLogin !== normalizeUsername(username) && isDatabaseConnected()) {
      await User.deleteOne({ githubUsername: normalizeUsername(username) });
    }
    const knownRepos = Array.isArray(storedRepos?.repositories) ? storedRepos.repositories : [];
    const profile = buildProfile(githubUser, knownRepos, socialAccounts);
    const stale = isStaleGitHubData(githubUser) || isStaleGitHubData(socialAccounts);
    await saveUser(canonicalLogin || username, profile, undefined, stale ? "stale" : "updated");
    void scheduleUserRepositoryPrefetch({
      githubId: profile.githubId,
      username: canonicalLogin || username,
      reason: "profile-loaded",
    });
    const warming = !hasPrefetchedRepos({ repositories: knownRepos, reposPrefetchStatus: storedRepos?.reposPrefetchStatus, reposPrefetchedAt: storedRepos?.reposPrefetchedAt });
    return {
      ...profile,
      cache: {
        stale,
        status: stale ? "stale" : warming ? "syncing" : "updated",
        repositoryPrefetch: warming ? "warming" : "ready",
        fetchedAt: new Date(),
      },
    };
  })();
  profileInFlight.set(key, task);
  try { return await task; } finally { profileInFlight.delete(key); }
}

function scheduleProfileRefresh(username) {
  const key = `${normalizeUsername(username)}:force`;
  if (!profileInFlight.has(key)) {
    refreshProfile(username, true).catch((error) => markProfileSyncFailed(username, error));
  }
}

function getInFlightProfilePromise(username) {
  const clean = normalizeUsername(username);
  return profileInFlight.get(`${clean}:normal`) || profileInFlight.get(`${clean}:force`) || null;
}

module.exports = {
  getUserProfile,
  scheduleProfileRefresh,
  getInFlightProfilePromise,
};
