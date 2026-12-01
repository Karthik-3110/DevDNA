const User = require("../models/User");
const GitHubCache = require("../models/GitHubCache");
const RepositorySnapshot = require("../models/RepositorySnapshot");
const RepositoryKnowledge = require("../models/RepositoryKnowledge");
const { isDatabaseConnected } = require("../config/db");
const {
  githubRequest,
  getCacheEntryMeta,
  getGitHubDiagnostics,
  invalidateCacheByScope,
  isStaleGitHubData,
} = require("./githubService");
const { enqueueJob } = require("./backgroundJobService");
const { queueSnapshot } = require("./repositorySnapshotService");
const {
  getActivityScore,
  createEmptyActivityCalendar,
  getDeveloperDNA,
  getTopLanguages,
  getTopSkill,
} = require("../utils/analyzer");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");

const PROFILE_POLL_MS = Number(process.env.GITHUB_PROFILE_POLL_MS || 12 * 60 * 60_000);
const REPO_POLL_MS = Number(process.env.GITHUB_REPO_POLL_MS || 60 * 60_000);
const MAX_POLL_BATCH = 5;

function normalize(value) {
  return String(value || "").trim().toLowerCase();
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
  const syncStatus = stale ? "stale" : "updated";
  const [userMeta, reposMeta] = await Promise.all([
    getCacheEntryMeta(`/users/${encodeURIComponent(username)}`),
    getCacheEntryMeta(`/users/${encodeURIComponent(username)}/repos`, { type: "owner", per_page: 100, sort: "updated", direction: "desc", page: 1 }),
  ]);

  if (isDatabaseConnected()) {
    const now = new Date();
    // Handle renamed GitHub accounts: migrate/remove old key if login changed.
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
        syncStatus,
        lastSyncError: "",
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    mongoWriteLog("users", "synced-profile", { username: canonicalLogin, repos: repos.length, syncStatus });
  }

  return {
    ...profile,
    repositories: repos,
    cache: { stale, status: syncStatus, fetchedAt: new Date(), etag: userMeta?.etag || "" },
  };
}

async function handleRepositoryRename(oldOwner, oldRepo, newOwner, newRepo) {
  await invalidateCacheByScope({ owner: oldOwner, repository: oldRepo });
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

async function syncRepository(owner, repo, branch = "", { force = false, priority = "background" } = {}) {
  const reqOptions = { revalidate: true, force, priority, allowStaleOnFailure: false };
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const repoData = await githubRequest(repoPath, {}, reqOptions);

  const actualOwner = repoData.owner?.login || owner;
  const actualRepo = repoData.name || repo;
  if (normalize(actualOwner) !== normalize(owner) || normalize(actualRepo) !== normalize(repo)) {
    await handleRepositoryRename(owner, repo, actualOwner, actualRepo);
  }

  const targetBranch = branch || repoData.default_branch || "";
  await githubRequest(`${repoPath}/branches`, { per_page: 100 }, reqOptions).catch(() => null);

  let latestSha = "";
  let commitsChanged = false;
  if (targetBranch) {
    const latestCommits = await githubRequest(
      `${repoPath}/commits`,
      { sha: targetBranch, per_page: 1 },
      reqOptions,
    ).catch(() => []);
    latestSha = Array.isArray(latestCommits) && latestCommits[0]?.sha ? latestCommits[0].sha : "";

    const existingSnapshot = isDatabaseConnected()
      ? await RepositorySnapshot.findOne({ owner: actualOwner, repository: actualRepo, branch: targetBranch }).lean()
      : null;

    if (latestSha && existingSnapshot?.commitSha && existingSnapshot.commitSha !== latestSha) {
      commitsChanged = true;
    } else if (latestSha && !existingSnapshot) {
      commitsChanged = true;
    }

    if (commitsChanged || force) {
      await invalidateCacheByScope({
        owner: actualOwner,
        repository: actualRepo,
        branch: targetBranch,
        resourceTypes: ["contents", "commits", "derived"],
      });
      if (isDatabaseConnected()) {
        await queueSnapshot(actualOwner, actualRepo, targetBranch, latestSha).catch(() => null);
      }
    }
  }

  const meta = await getCacheEntryMeta(repoPath);
  return {
    owner: actualOwner,
    repository: actualRepo,
    branch: targetBranch,
    latestSha,
    commitsChanged,
    etag: meta?.etag || "",
    lastSyncedAt: meta?.lastSyncedAt || new Date(),
    syncStatus: meta?.syncStatus || "updated",
  };
}

let pollingInFlight = false;

async function pollStaleEntities() {
  if (pollingInFlight || !isDatabaseConnected()) return { queuedUsers: 0, queuedRepos: 0, skipped: true };
  const coreRate = getGitHubDiagnostics()?.rate?.core;
  if (coreRate && coreRate.remaining > 0 && coreRate.remaining <= 20 && coreRate.reset * 1000 > Date.now()) {
    return { queuedUsers: 0, queuedRepos: 0, skipped: true, reason: "low-rate-limit" };
  }
  pollingInFlight = true;
  try {
  const userCutoff = new Date(Date.now() - PROFILE_POLL_MS);
  const repoCutoff = new Date(Date.now() - REPO_POLL_MS);

  const [staleUsers, staleRepos] = await Promise.all([
    User.find({
      $or: [{ lastSyncedAt: { $lt: userCutoff } }, { lastSyncedAt: { $exists: false } }],
      syncStatus: { $ne: "syncing" },
    })
      .sort({ lastSyncedAt: 1 })
      .limit(MAX_POLL_BATCH)
      .lean(),
    GitHubCache.find({
      resourceType: "repo",
      $or: [{ lastSyncedAt: { $lt: repoCutoff } }, { lastSyncedAt: { $exists: false } }],
      syncStatus: { $ne: "syncing" },
    })
      .sort({ lastSyncedAt: 1 })
      .limit(MAX_POLL_BATCH)
      .lean(),
  ]);

  let queuedUsers = 0;
  for (const user of staleUsers) {
    const username = user.login || user.githubUsername;
    if (!username) continue;
    await enqueueJob("sync", `sync:user:${normalize(username)}:${Math.floor(Date.now() / PROFILE_POLL_MS)}`, {
      kind: "user",
      username,
    }).catch(() => null);
    queuedUsers += 1;
  }

  let queuedRepos = 0;
  for (const entry of staleRepos) {
    if (!entry.owner || !entry.repository) continue;
    await enqueueJob("sync", `sync:repo:${normalize(entry.owner)}/${normalize(entry.repository)}:${Math.floor(Date.now() / REPO_POLL_MS)}`, {
      kind: "repository",
      owner: entry.owner,
      repository: entry.repository,
      branch: entry.branch || "",
    }).catch(() => null);
    queuedRepos += 1;
  }

  return { queuedUsers, queuedRepos };
  } finally {
    pollingInFlight = false;
  }
}

module.exports = {
  syncUserProfile,
  syncRepository,
  handleRepositoryRename,
  pollStaleEntities,
};
