const User = require("../models/User");
const { isDatabaseConnected } = require("../config/db");
const { githubRequest, getGitHubErrorPayload, isStaleGitHubData, requirePersistentCache } = require("../services/githubService");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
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

async function fetchGitHubUser(username) {
  return githubRequest(`/users/${username}`);
}

async function fetchGitHubRepos(username) {
  const repos = [];
  for (let page = 1; ; page += 1) {
    const result = await githubRequest(`/users/${encodeURIComponent(username)}/repos`, { type: "owner", per_page: 100, sort: "updated", direction: "desc", page }, { includeTopics: true });
    repos.push(...result);
    if (result.length < 100) break;
  }
  return repos;
}

function buildProfile(githubUser, repos) {
  const activityCalendar = createEmptyActivityCalendar();
  const topSkill = getTopSkill(repos);
  const dna = getDeveloperDNA(repos);
  const topLanguages = getTopLanguages(repos);

  return {
    name: githubUser.name || githubUser.login || "Unknown Developer",
    login: githubUser.login || "",
    avatar_url: githubUser.avatar_url || "",
    html_url: githubUser.html_url || "",
    bio: githubUser.bio || "",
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

  return User.findOne({ githubUsername: normalizeUsername(username) }).lean();
}

async function saveUser(username, profile, repositories = [], syncStatus = "updated", lastSyncError = "") {
  if (!isDatabaseConnected()) {
    return;
  }

  await User.findOneAndUpdate(
    { githubUsername: normalizeUsername(username) },
    { githubUsername: normalizeUsername(username), ...profile, repositories, fetchedAt: new Date(), syncStatus, lastSyncError },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  );
  mongoWriteLog("users", "saved-profile", { username: normalizeUsername(username), repositories: repositories.length, status: syncStatus });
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
  // Timestamps are internal cache metadata and must not change the API payload.
  const { createdAt, updatedAt, fetchedAt, syncStatus, lastSyncError, repositories, ...profile } = storedUser;
  return profile;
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
  let storedUser = null;

  try {
    requirePersistentCache();
    // A manual refresh deliberately skips the cache read and always calls GitHub.
    if (!refresh) {
      storedUser = await getStoredUser(username);
    }

    // Fresh profile metadata is served for twelve hours.
    if (storedUser && isCacheFresh(storedUser)) {
      return response.json({ ...profileFromStoredUser(storedUser), cache: { stale: false, status: "cached", fetchedAt: storedUser.fetchedAt || storedUser.updatedAt } });
    }
    if (!storedUser && !allowUncachedSearch(String(request.ip || request.socket?.remoteAddress || "unknown"))) {
      return response.status(429).json({ message: "Too many uncached profile searches. Please wait a minute." });
    }
    if (storedUser && !refresh && Date.now() - new Date(storedUser.fetchedAt || storedUser.updatedAt).getTime() < STALE_DURATION_MS) {
      scheduleProfileRefresh(username);
      const status = storedUser.syncStatus === "failed" ? "failed" : "syncing";
      return response.json({ ...profileFromStoredUser(storedUser), cache: { stale: true, status, fetchedAt: storedUser.fetchedAt || storedUser.updatedAt } });
    }
    return response.json(await refreshProfile(username));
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

async function refreshProfile(username) {
  const key = normalizeUsername(username);
  if (profileInFlight.has(key)) return profileInFlight.get(key);
  const task = (async () => {
    const [githubUser, repos] = await Promise.all([fetchGitHubUser(username), fetchGitHubRepos(username)]);
    const profile = buildProfile(githubUser, repos);
    const stale = isStaleGitHubData(githubUser) || isStaleGitHubData(repos);
    await saveUser(username, profile, repos, stale ? "stale" : "updated");
    return { ...profile, cache: { stale, status: stale ? "stale" : "updated", fetchedAt: new Date() } };
  })();
  profileInFlight.set(key, task);
  try { return await task; } finally { profileInFlight.delete(key); }
}

function scheduleProfileRefresh(username) {
  const key = normalizeUsername(username);
  if (!profileInFlight.has(key)) {
    refreshProfile(username).catch((error) => markProfileSyncFailed(username, error));
  }
}

module.exports = {
  getUserProfile,
  scheduleProfileRefresh,
};
