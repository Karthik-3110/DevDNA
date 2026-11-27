const User = require("../models/User");
const { isDatabaseConnected } = require("../config/db");
const { githubRequest, getGitHubErrorPayload, isStaleGitHubData } = require("../services/githubService");
const {
  getActivityScore,
  createEmptyActivityCalendar,
  getDeveloperDNA,
  getTopLanguages,
  getTopSkill,
} = require("../utils/analyzer");

const CACHE_DURATION_MS = 15 * 60 * 1000;

async function fetchGitHubUser(username) {
  return githubRequest(`/users/${username}`);
}

async function fetchGitHubRepos(username) {
  return githubRequest(`/users/${username}/repos`, {
    per_page: 100,
    sort: "updated",
  });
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

async function saveUser(username, profile) {
  if (!isDatabaseConnected()) {
    return;
  }

  await User.findOneAndUpdate(
    { githubUsername: normalizeUsername(username) },
    { githubUsername: normalizeUsername(username), ...profile },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  );
}

function isCacheFresh(storedUser) {
  if (!storedUser?.updatedAt) {
    // Documents created before timestamps were added must be refreshed once.
    return false;
  }

  const updatedAt = new Date(storedUser.updatedAt).getTime();
  return Number.isFinite(updatedAt) && Date.now() - updatedAt < CACHE_DURATION_MS;
}

function profileFromStoredUser(storedUser) {
  // Timestamps are internal cache metadata and must not change the API payload.
  const { createdAt, updatedAt, ...profile } = storedUser;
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
    // A manual refresh deliberately skips the cache read and always calls GitHub.
    if (!refresh) {
      storedUser = await getStoredUser(username);
    }

    // Only return a cached profile when it was refreshed within the last hour.
    if (storedUser && isCacheFresh(storedUser)) {
      return response.json({ ...profileFromStoredUser(storedUser), cache: { stale: false } });
    }

    const [githubUser, repos] = await Promise.all([
      fetchGitHubUser(username),
      fetchGitHubRepos(username),
    ]);
    const profile = buildProfile(githubUser, repos);

    await saveUser(username, profile);

    return response.json({ ...profile, cache: { stale: isStaleGitHubData(githubUser) || isStaleGitHubData(repos) } });
  } catch (error) {
    console.error("Failed to load GitHub profile:", error.githubMessage || error.message);

    // For normal requests, keep the app available when GitHub is temporarily
    // unavailable or rate-limited. refresh=true never falls back to the cache.
    if (!refresh && storedUser && isGitHubError(error) && error.status !== 404) {
      return response.json({ ...profileFromStoredUser(storedUser), cache: { stale: true } });
    }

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

module.exports = {
  getUserProfile,
};
