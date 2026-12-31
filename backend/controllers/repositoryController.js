const {
  encodePath,
  getCachedDerived,
  cacheDerived,
  getGitHubErrorPayload,
  githubRequest,
  githubStreamRequest,
  isStaleGitHubData,
  requirePersistentCache,
} = require("../services/githubService");
const User = require("../models/User");
const { isDatabaseConnected } = require("../config/db");
const { scheduleProfileRefresh, getInFlightProfilePromise } = require("./userController");
const { logTiming } = require("../utils/timing");
const {
  queueSnapshot,
  getSnapshotStatus,
} = require("../services/repositorySnapshotService");
const {
  scheduleRepositorySync,
  getRepositorySyncMetadata,
  maybeCheckFreshness,
} = require("../services/githubSyncService");
const {
  touchBranch,
  getDefaultBranchState,
} = require("../services/repositorySyncStateService");
const {
  getResourceRecord,
  buildResourceStatus,
} = require("../services/resourceSyncStateService");
const { ACTIVITY_FRESH_MS, BRANCHES_FRESH_MS, PREFETCH_FRESH_MS } = require("../config/sync");
const { scheduleUserRepositoryPrefetch } = require("../services/repositoryPrefetchService");
const { Readable } = require("stream");




const MAX_TEXT_FILE_SIZE = 500 * 1024;
const BINARY_EXTENSIONS = new Set([
  "7z", "avi", "bmp", "class", "dll", "exe", "gif", "gz", "ico", "jpeg", "jpg", "mov", "mp3", "mp4", "pdf", "png", "svg", "tar", "ttf", "wav", "webm", "woff", "woff2", "zip",
]);
const MAX_FOLDER_DOWNLOAD_FILES = 150;
const MAX_FOLDER_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const ACTIVITY_PAGE_SIZE = 20;
const MAX_ACTIVITY_COMMITS = 5000;

function requireSegment(value, label, pattern) {
  const cleanValue = String(value || "").trim();
  if (!pattern.test(cleanValue)) {
    const error = new Error(`Invalid ${label}`);
    error.status = 400;
    throw error;
  }
  return cleanValue;
}

function getRepositoryParams(request) {
  return {
    owner: requireSegment(request.params.owner, "repository owner", /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/),
    repo: requireSegment(request.params.repo, "repository name", /^[A-Za-z0-9._-]{1,100}$/),
  };
}

function getSafeRef(value) {
  const ref = String(value || "").trim();
  if (!ref) {
    return "";
  }
  if (ref.length > 255 || /[\\\0\s~^:?*\[]/.test(ref) || ref.includes("..") || ref.split("/").some((part) => part === "." || part === "..")) {
    const error = new Error("Invalid branch");
    error.status = 400;
    throw error;
  }
  return ref;
}

function getSafeActivityDate(value, label, endOfDay = false) {
  const date = String(value || "").trim();
  if (!date) return "";
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    const error = new Error(`Invalid ${label}`);
    error.status = 400;
    throw error;
  }
  return `${date}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`;
}

function getActivityPage(value) {
  const page = Number.parseInt(String(value || "1"), 10);
  if (!Number.isInteger(page) || page < 1 || page > 500) {
    const error = new Error("Invalid activity page");
    error.status = 400;
    throw error;
  }
  return page;
}

function getActivityContributor(value) {
  const contributor = String(value || "").trim();
  if (!contributor) return "";
  // GitHub accepts a username or commit email in the `author` filter. Keep it
  // deliberately conservative because this value is forwarded upstream.
  if (contributor.length > 254 || /[\0\r\n]/.test(contributor)) {
    const error = new Error("Invalid contributor");
    error.status = 400;
    throw error;
  }
  return contributor;
}

function getSafePath(value) {
  const path = String(value || "").trim();
  if (!path) {
    return "";
  }
  if (
    path.length > 500 ||
    path.startsWith("/") ||
    /[\\\0]/.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    const error = new Error("Invalid repository path");
    error.status = 400;
    throw error;
  }
  return path;
}

function serializeRepository(repository) {
  return {
    id: repository.id,
    name: repository.name,
    fullName: repository.full_name,
    owner: repository.owner?.login || "",
    description: repository.description || "",
    htmlUrl: repository.html_url,
    language: repository.language || "",
    stars: Number(repository.stargazers_count || 0),
    forks: Number(repository.forks_count || 0),
    // GitHub's `watchers_count` mirrors the star count on repository objects;
    // only `subscribers_count` is the real watcher/subscriber count. The
    // repository-list endpoint omits subscribers_count entirely, so it stays
    // null there instead of inventing a value from the star count.
    watchers: repository.subscribers_count ?? null,
    size: Number(repository.size || 0),
    // pushed_at is the last code push; updated_at changes on any metadata
    // activity (stars, forks, comments). "Updated" UI dates use pushed_at.
    pushedAt: repository.pushed_at || "",
    updatedAt: repository.updated_at || "",
    createdAt: repository.created_at || "",
    openIssues: Number(repository.open_issues_count || 0),
    defaultBranch: repository.default_branch || "",
    visibility: repository.private ? "private" : repository.visibility || "public",
    archived: Boolean(repository.archived),
    topics: Array.isArray(repository.topics) ? repository.topics : [],
  };
}

function serializeContentItem(item) {
  return {
    name: item.name,
    path: item.path,
    type: item.type,
    sha: item.sha,
    size: Number(item.size || 0),
    htmlUrl: item.html_url || "",
  };
}

function isBinaryFile(file, decodedContent) {
  const extension = file.name?.split(".").pop()?.toLowerCase() || "";
  if (BINARY_EXTENSIONS.has(extension)) {
    return true;
  }

  return decodedContent.includes("\u0000");
}

// This deployment has no end-user GitHub authentication. Private repositories
// must therefore never be served from the shared server cache. Repository
// metadata is cached for 12 hours, so this guard normally costs no request.
async function requirePublicRepository(owner, repo) {
  const repository = await githubRequest(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    {},
    { priority: "interactive", allowExpiredCache: true },
  );
  if (repository?.private) {
    const error = new Error("Private repositories are not supported by this deployment.");
    error.status = 403;
    throw error;
  }
  return repository;
}

function serializeSnapshot(snapshot) {
  if (!snapshot) return { status: "missing" };
  return {
    status: snapshot.status,
    branch: snapshot.branch,
    commitSha: snapshot.commitSha || "",
    baseCommitSha: snapshot.baseCommitSha || "",
    fileCount: Number(snapshot.fileCount || 0),
    totalBytes: Number(snapshot.totalBytes || 0),
    truncated: Boolean(snapshot.truncated),
    changeSummary: snapshot.changeSummary || null,
    syncedAt: snapshot.syncedAt || null,
    error: snapshot.error || "",
  };
}

function sendRepositoryError(response, error, resourceName) {
  console.error(`Failed to load GitHub ${resourceName}:`, error.githubMessage || error.message);
  if (error.status === 400 || error.status === 403 || error.status === 413 || error.status === 503) {
    return response.status(error.status).json({ message: error.message });
  }
  if (error.isGitHubError) {
    const payload = getGitHubErrorPayload(error, resourceName);
    return response.status(payload.status).json(payload);
  }
  return response.status(500).json({ message: "Failed to load repository data" });
}

function safeDownloadName(value, fallback) {
  const name = String(value || fallback).replace(/[\\/:*?"<>|\x00-\x1F]/g, "-").trim();
  return name || fallback;
}

function setAttachment(response, filename, type = "application/octet-stream") {
  response.set({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${safeDownloadName(filename, "download")}"`,
    "Cache-Control": "private, no-store",
  });
}

// Minimal ZIP writer using uncompressed entries. It avoids a new runtime
// dependency and keeps folder downloads bounded by the limits above.
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipFolder(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, "/"));
    const data = entry.data;
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

async function collectFolderFiles(owner, repo, folderPath, ref) {
  // A recursive tree is one request regardless of nesting, unlike walking each
  // directory through the contents endpoint.
  const tree = await githubRequest(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref || "HEAD")}`,
    { recursive: 1 },
    { priority: "interactive" },
  );
  const prefix = `${folderPath.replace(/\/+$/, "")}/`;
  const files = (tree.tree || [])
    .filter((item) => item.type === "blob" && item.path?.startsWith(prefix))
    .map((item) => ({ ...item, type: "file" }));
  if (!files.length) {
    const error = new Error("The requested path is not a folder or has no downloadable files");
    error.status = 400;
    throw error;
  }
  if (files.length > MAX_FOLDER_DOWNLOAD_FILES) {
    const error = new Error(`Folder is too large to download here (limit: ${MAX_FOLDER_DOWNLOAD_FILES} files)`);
    error.status = 413;
    throw error;
  }
  return files;
}

async function getUserRepositories(request, response) {
  const startedAt = Date.now();
  try {
    requirePersistentCache();
    const username = requireSegment(request.params.username, "username", /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const loadCachedRepos = () =>
      isDatabaseConnected()
        ? User.findOne({ githubUsername: username.toLowerCase() })
            .select("githubId repositories fetchedAt reposPrefetchedAt")
            .lean()
        : Promise.resolve(null);

    let cachedUser = await loadCachedRepos();
    if (!cachedUser) {
      // Coalesce with an in-flight profile fetch so an uncached dashboard load
      // does not paginate /users/:username/repos twice in parallel.
      const pendingProfile = getInFlightProfilePromise(username);
      if (pendingProfile) {
        await pendingProfile.catch(() => null);
        cachedUser = await loadCachedRepos();
      }
    }

    // An empty array with no successful prefetch timestamp means the profile was
    // just saved while durable repository warming is still in flight; treat it
    // as a cache miss rather than an authoritative "this user has no repos".
    const hasCachedList = Array.isArray(cachedUser?.repositories) &&
      (cachedUser.repositories.length > 0 || cachedUser.reposPrefetchedAt);
    if (hasCachedList) {
      const fetchedAt = new Date(cachedUser.reposPrefetchedAt || cachedUser.fetchedAt || 0).getTime();
      const fresh = Date.now() - fetchedAt < PREFETCH_FRESH_MS;
      if (!fresh) {
        scheduleProfileRefresh(username);
        void scheduleUserRepositoryPrefetch({
          githubId: cachedUser.githubId,
          username,
          reason: "repo-list-stale",
        });
      }
      if (fresh) {
        response.setHeader?.("Cache-Control", "private, no-store");
      }
      logTiming("user-repos-endpoint", startedAt, { id: request.requestId, source: fresh ? "cache-fresh" : "cache-stale", count: cachedUser.repositories.length });
      return response.json({
        repositories: cachedUser.repositories.filter(item=>!item.private && (!item.visibility || item.visibility==="public")).map(serializeRepository),
        cache: { stale: !fresh, status: fresh ? "cached" : "syncing", fetchedAt: cachedUser.reposPrefetchedAt || cachedUser.fetchedAt },
      });
    }
    const repositories = [];
    let stale = false;

    // Paginate only this metadata endpoint so users can see all public
    // repositories before the durable prefetch finishes. githubRequest shares
    // its in-flight map and GitHubCache entries with the background prefetch,
    // so concurrent calls never double-fetch the same page.
    for (let page = 1; ; page += 1) {
      const result = await githubRequest(`/users/${encodeURIComponent(username)}/repos`, {
        type: "owner",
        sort: "updated",
        direction: "desc",
        per_page: 100,
        page,
      }, { includeTopics: true, priority: "interactive" });
      stale = stale || isStaleGitHubData(result);
      repositories.push(...result.filter(item=>!item.private && (!item.visibility || item.visibility==="public")).map(serializeRepository));
      if (result.length < 100) {
        break;
      }
    }

    void scheduleUserRepositoryPrefetch({
      githubId: cachedUser?.githubId,
      username,
      reason: "repo-list-miss",
    });

    return response.json({ repositories, cache: { stale, status: stale ? "stale" : "updated" } });
  } catch (error) {
    return sendRepositoryError(response, error, "user");
  }
}

async function getRepository(request, response) {
  try {
    requirePersistentCache();
    const { owner, repo } = getRepositoryParams(request);
    // allowExpiredCache makes this cache-first even when the cached metadata is
    // older than the normal stale window; GitHub is refreshed in the background.
    const repository =
      request.publicRepository ||
      (await githubRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        {},
        { includeTopics: true, priority: "interactive", allowExpiredCache: true },
      ));
    if (repository?.private) {
      const error = new Error("Private repositories are not supported by this deployment.");
      error.status = 403;
      throw error;
    }

    const actualOwner = repository.owner?.login || owner;
    const actualRepo = repository.name || repo;
    const defaultBranch = repository.default_branch || "";
    const requestedBranch = getSafeRef(request.query.branch);
    const branch = requestedBranch || defaultBranch;

    const issues = githubRequest(
      "/search/issues",
      { q: `repo:${actualOwner}/${actualRepo} is:issue is:open`, per_page: 1 },
      { priority: "background", allowExpiredCache: true, allowStaleOnFailure: true, timeout: 4000 },
    ).catch(() => null);
    let snapshot = null,
      metadata = null;
    if (branch) {
      const [state, current] = await Promise.all([
        touchBranch(actualOwner, actualRepo, branch, { defaultBranch: branch === defaultBranch }),
        getSnapshotStatus(actualOwner, actualRepo, branch),
      ]);
      snapshot = current;
      const schedule = () => {
        if (!current) {
          void queueSnapshot(actualOwner, actualRepo, branch, state?.latestCommitSHA || "", {
            baseCommitSha: state?.activeCommitSHA || "",
            reason: "open",
          }).catch(() => null);
        }
        void maybeCheckFreshness(actualOwner, actualRepo, branch, { reason: "open" }).catch(() => null);
      };
      schedule();
      metadata = await getRepositorySyncMetadata(actualOwner, actualRepo, branch, current, state).catch(
        () => null,
      );
    }
    const repositoryStale = isStaleGitHubData(repository);
    const sync = {
      branch,
      defaultBranch,
      lastContentUpdatedAt: metadata?.lastContentUpdatedAt || null,
      lastSyncedAt: metadata?.lastSyncedAt || null,
      lastCheckedAt: metadata?.lastCheckedAt || null,
      isStale: repositoryStale || Boolean(metadata?.isStale ?? true),
      syncStatus: metadata?.syncStatus || (snapshot?.status === "ready" ? "ready" : "idle"),
      latestCommitSHA: metadata?.latestCommitSHA || "",
      activeCommitSHA: metadata?.activeCommitSHA || snapshot?.commitSha || "",
      nextSyncAt: metadata?.nextSyncAt || null,
      lastError: metadata?.lastError || "",
      errorCode: metadata?.errorCode || "",
      errorMessage: metadata?.errorMessage || "",
      overallStatus: metadata?.overallStatus || "",
      resources: metadata?.resources || null,
      progress: metadata?.progress || null,
    };

    // GitHub's open_issues_count includes pull requests. Prefer the true
    // open-issue count from search; any failure falls back to the metadata
    // field instead of blocking or inventing a value.
    const serializedRepository = serializeRepository(repository);
    const issueSearch = await issues;
    if (issueSearch?.partial_results !== true && Number.isFinite(Number(issueSearch?.total_count))) {
      serializedRepository.openIssues = Number(issueSearch.total_count);
    }

    return response.json({
      repository: serializedRepository,
      cache: {
        stale: sync.isStale,
        status: sync.syncStatus,
        lastSyncedAt: sync.lastSyncedAt,
        lastCheckedAt: sync.lastCheckedAt,
        isStale: sync.isStale,
        syncStatus: sync.syncStatus,
        latestCommitSHA: sync.latestCommitSHA,
        nextSyncAt: sync.nextSyncAt,
        errorCode: sync.errorCode,
        errorMessage: sync.errorMessage,
      },
      sync,
      snapshot: serializeSnapshot(snapshot),
    });
  } catch (error) {
    return sendRepositoryError(response, error, "repository");
  }
}

async function getRepositoryBranches(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    const branches = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`, { per_page: 100 });
    const branchesRecord = await getResourceRecord(owner, repo, "branches", "").catch(() => null);
    return response.json({
      branches: branches.map((branch) => ({ name: branch.name, protected: Boolean(branch.protected) })),
      cache: { stale: isStaleGitHubData(branches) },
      sync: buildResourceStatus(branchesRecord, BRANCHES_FRESH_MS),
    });
  } catch (error) {
    return sendRepositoryError(response, error, "repository branches");
  }
}

function commitDate(commit) {
  return commit?.commit?.author?.date || commit?.commit?.committer?.date || "";
}

function contributorFromCommit(commit) {
  const login = commit?.author?.login || "";
  const email = commit?.commit?.author?.email || "";
  const id = login || email;
  if (!id) return null;
  return {
    id,
    name: commit?.author?.login || commit?.commit?.author?.name || id,
    avatarUrl: commit?.author?.avatar_url || "",
  };
}

function serializeActivityCommit(commit, detail) {
  const files = Array.isArray(detail?.files) ? detail.files.map((file) => ({
    filename: file.filename || "",
    status: file.status || "modified",
    additions: Number(file.additions || 0),
    deletions: Number(file.deletions || 0),
  })) : [];
  const author = contributorFromCommit(detail || commit) || { id: "", name: "Unknown author", avatarUrl: "" };
  return {
    sha: commit.sha || detail?.sha || "",
    shortSha: (commit.sha || detail?.sha || "").slice(0, 7),
    message: detail?.commit?.message || commit?.commit?.message || "No commit message",
    date: commitDate(detail) || commitDate(commit),
    author,
    htmlUrl: detail?.html_url || commit?.html_url || "",
    additions: Number(detail?.stats?.additions || 0),
    deletions: Number(detail?.stats?.deletions || 0),
    changedFiles: files.length,
    files,
  };
}

async function getRepositoryActivity(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    const branch = getSafeRef(request.query.branch);
    const repository = request.publicRepository || await requirePublicRepository(owner, repo);
    const trackedBranch = branch || repository?.default_branch || "";
    if (trackedBranch) {
      void touchBranch(repository?.owner?.login || owner, repository?.name || repo, trackedBranch, {
        defaultBranch: Boolean(repository?.default_branch && trackedBranch === repository.default_branch),
      });
    }
    const contributor = getActivityContributor(request.query.contributor);
    const since = getSafeActivityDate(request.query.since, "start date");
    const until = getSafeActivityDate(request.query.until, "end date", true);
    const page = getActivityPage(request.query.page);
    if (since && until && new Date(since) > new Date(until)) {
      const error = new Error("Start date must be before end date");
      error.status = 400;
      throw error;
    }

    const params = { per_page: 100 };
    if (branch) params.sha = branch;
    if (contributor) params.author = contributor;
    if (since) params.since = since;
    if (until) params.until = until;

    const commits = [];
    let historyTruncated = false;
    for (let githubPage = 1; commits.length < MAX_ACTIVITY_COMMITS; githubPage += 1) {
      const result = await githubRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits`,
        { ...params, page: githubPage },
        { priority: "interactive", resourceType: "commits" },
      );
      commits.push(...result);
      if (result.length < 100) break;
      if (commits.length >= MAX_ACTIVITY_COMMITS) historyTruncated = true;
    }

    const contributors = new Map();
    const days = new Map();
    for (const commit of commits) {
      const date = commitDate(commit);
      const day = date ? date.slice(0, 10) : "";
      if (day) days.set(day, (days.get(day) || 0) + 1);
      const author = contributorFromCommit(commit);
      if (author && !contributors.has(author.id.toLowerCase())) contributors.set(author.id.toLowerCase(), author);
    }

    const offset = (page - 1) * ACTIVITY_PAGE_SIZE;
    const pageCommits = commits.slice(offset, offset + ACTIVITY_PAGE_SIZE);
    const detailedResults = await Promise.all(pageCommits.map(async (commit) => {
      const detail = await githubRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(commit.sha)}`,
        {},
        { priority: "interactive", resourceType: "commit" },
      );
      return { commit: serializeActivityCommit(commit, detail), stale: isStaleGitHubData(detail) };
    }));
    const detailedCommits = detailedResults.map((result) => result.commit);

    // Activity freshness is tracked independently of the snapshot: this
    // timestamp only moves when commit-history fetches actually succeed.
    const activityRecord = await getResourceRecord(owner, repo, "activity", trackedBranch || "").catch(() => null);

    return response.json({
      sync: buildResourceStatus(activityRecord, ACTIVITY_FRESH_MS),
      summary: {
        totalCommits: commits.length,
        activeDays: days.size,
        contributors: contributors.size,
        lastCommit: commitDate(commits[0]),
      },
      contributors: [...contributors.values()].sort((a, b) => a.name.localeCompare(b.name)),
      days: [...days.entries()].map(([date, count]) => ({ date, count })),
      commits: detailedCommits,
      pagination: {
        page,
        pageSize: ACTIVITY_PAGE_SIZE,
        total: commits.length,
        totalPages: Math.ceil(commits.length / ACTIVITY_PAGE_SIZE),
        hasNextPage: offset + ACTIVITY_PAGE_SIZE < commits.length,
        hasPreviousPage: page > 1,
      },
      historyTruncated,
      cache: { stale: commits.some(isStaleGitHubData) || detailedResults.some((result) => result.stale) },
    });
  } catch (error) {
    return sendRepositoryError(response, error, "repository activity");
  }
}

async function getRepositoryContents(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    const path = getSafePath(request.query.path);
    const ref = getSafeRef(request.query.branch);
    const repository = request.publicRepository || await requirePublicRepository(owner, repo);
    const trackedBranch = ref || repository?.default_branch || "";
    if (trackedBranch) {
      // Exploring a branch opts it into tracked synchronization without making
      // this request wait for a database write.
      void touchBranch(repository?.owner?.login || owner, repository?.name || repo, trackedBranch, {
        defaultBranch: Boolean(repository?.default_branch && trackedBranch === repository.default_branch),
      });
    }
    const pathname = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents${path ? `/${encodePath(path)}` : ""}`;
    const content = await githubRequest(pathname, ref ? { ref } : {});

    if (Array.isArray(content)) {
      return response.json({ type: "directory", path, items: content.map(serializeContentItem), cache: { stale: isStaleGitHubData(content) } });
    }

    const file = serializeContentItem(content);
    if (content.type !== "file") {
      return response.json({ type: "file", file, isUnsupported: true, isTooLarge: false, isBinary: false, content: "", cache: { stale: isStaleGitHubData(content) } });
    }
    if (file.size > MAX_TEXT_FILE_SIZE) {
      return response.json({ type: "file", file, isUnsupported: false, isTooLarge: true, isBinary: false, content: "", cache: { stale: isStaleGitHubData(content) } });
    }

    const decodedContent = content.encoding === "base64" && content.content
      ? Buffer.from(content.content.replace(/\n/g, ""), "base64").toString("utf8")
      : "";
    const isBinary = isBinaryFile(file, decodedContent);

    return response.json({
      type: "file",
      file,
      isUnsupported: false,
      isBinary,
      isTooLarge: false,
      content: isBinary ? "" : decodedContent,
      cache: { stale: isStaleGitHubData(content) },
    });
  } catch (error) {
    return sendRepositoryError(response, error, "repository content");
  }
}

async function getRepositoryArchitecture(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    let repository = request.publicRepository || await requirePublicRepository(owner, repo);
    let branch = getSafeRef(request.query.branch);
    if (!branch) {
      if (!repository) {
        repository = await githubRequest(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
          {},
          { priority: "interactive", allowExpiredCache: true },
        );
      }
      if (!repository?.default_branch) {
        const error = new Error("Repository has no default branch");
        error.status = 400;
        throw error;
      }
      branch = repository.default_branch;
    }

    const actualOwner = repository?.owner?.login || owner;
    const actualRepo = repository?.name || repo;
    if(request.query.cached==="1"){
      const current=await getSnapshotStatus(actualOwner,actualRepo,branch)
      if(!current?.commitSha)return response.status(204).end()
      const {architectureCacheKey}=require("../utils/architecture/repositoryScanner")
      const model=await require("../services/githubService").getCachedDerived(architectureCacheKey(actualOwner,actualRepo,branch,current.commitSha))
      return model?response.json(model):response.status(204).end()
    }
    void touchBranch(actualOwner, actualRepo, branch, {
      defaultBranch: Boolean(repository?.default_branch && branch === repository.default_branch),
    });

    const current = await getSnapshotStatus(actualOwner, actualRepo, branch);
    let snapshot = current;
    if (!current) {
      // Only the first request needs to create snapshot work. Failed snapshots
      // are retried by the throttled synchronization scheduler.
      const metadata = await getRepositorySyncMetadata(actualOwner, actualRepo, branch).catch(() => null);
      snapshot = await queueSnapshot(actualOwner, actualRepo, branch, metadata?.latestCommitSHA || "", {
        baseCommitSha: metadata?.activeCommitSHA || "",
        reason: "architecture",
      }).catch(() => null);
    }
    const architecture = await (require("../utils/architecture/repositoryScanner").scanRepository)(actualOwner, actualRepo, branch, snapshot);
    return response.json(architecture);
  } catch (error) {
    return sendRepositoryError(response, error, "repository architecture");
  }
}

const PREVIEW_IDENTIFIER = /^[A-Za-z_$][\w$]{0,80}$/;

// The export name is used to look a value up on the module namespace, so it has
// to be a real identifier.
function getPreviewExportName(value) {
  const name = String(value || "").trim();
  if (!name) {
    return "";
  }
  if (name !== "default" && !PREVIEW_IDENTIFIER.test(name)) {
    const error = new Error("Invalid export name");
    error.status = 400;
    throw error;
  }
  return name;
}

// The component name is only shown in messages, so a file named
// "activity-gauge.jsx" is sanitised rather than rejected.
function getPreviewComponentName(value) {
  return String(value || "")
    .trim()
    .replace(/[^\w$. -]/g, "")
    .slice(0, 80);
}

async function resolveBranch(owner, repo, requested) {
  if (requested) {
    return requested;
  }
  const repository = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
  if (!repository.default_branch) {
    const error = new Error("Repository has no default branch");
    error.status = 400;
    throw error;
  }
  return repository.default_branch;
}

/*
 * Builds a real, runnable bundle for one component so the browser can render the
 * actual repository module. A failed build is still a successful request: the
 * response carries a typed failure the UI turns into a specific error panel.
 */
async function getRepositoryPreview(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    request.publicRepository || await requirePublicRepository(owner, repo);
    const path = getSafePath(request.query.path);
    if (!path) {
      const error = new Error("A file path is required");
      error.status = 400;
      throw error;
    }
    const ref = await resolveBranch(owner, repo, getSafeRef(request.query.branch));
    const exportName = getPreviewExportName(request.query.export);
    const componentName = getPreviewComponentName(request.query.component);
    const mode = request.query.mode === "entry" ? "entry" : "mount";

    const result = await (require("../utils/preview/previewBundler").buildPreview)({ owner, repo, ref, path, exportName, componentName, mode });
    response.set("Cache-Control", "private, no-store");
    return response.json(result);
  } catch (error) {
    return sendRepositoryError(response, error, "component preview");
  }
}

async function downloadRepositoryFile(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    request.publicRepository || await requirePublicRepository(owner, repo);
    const path = getSafePath(request.query.path);
    const ref = getSafeRef(request.query.branch);
    if (!path) {
      const error = new Error("A file path is required");
      error.status = 400;
      throw error;
    }
    const upstream = await githubStreamRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}`,
      ref ? { ref } : {},
    );
    setAttachment(response, path.split("/").pop());
    if (!upstream.body) return response.end();
    Readable.fromWeb(upstream.body).on("error", () => response.destroy()).pipe(response);
  } catch (error) {
    return sendRepositoryError(response, error, "repository file");
  }
}

async function downloadRepositoryFolder(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    request.publicRepository || await requirePublicRepository(owner, repo);
    const path = getSafePath(request.query.path);
    const ref = getSafeRef(request.query.branch);
    if (!path) {
      const error = new Error("A folder path is required");
      error.status = 400;
      throw error;
    }
    const files = await collectFolderFiles(owner, repo, path, ref);
    let totalBytes = 0;
    const rootName = path.split("/").pop();
    const entries = [];
    for (const file of files) {
      totalBytes += Number(file.size || 0);
      if (totalBytes > MAX_FOLDER_DOWNLOAD_BYTES) {
        const error = new Error("Folder is too large to download here (limit: 25 MB)");
        error.status = 413;
        throw error;
      }
      const upstream = await githubStreamRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(file.path)}`,
        ref ? { ref } : {},
      );
      const data = Buffer.from(await upstream.arrayBuffer());
      const relativeName = file.path.slice(path.length).replace(/^\//, "");
      entries.push({ name: `${rootName}/${relativeName}`, data });
    }
    setAttachment(response, `${rootName}.zip`, "application/zip");
    return response.end(zipFolder(entries));
  } catch (error) {
    return sendRepositoryError(response, error, "repository folder");
  }
}

async function downloadRepositoryArchive(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    request.publicRepository || await requirePublicRepository(owner, repo);
    const ref = getSafeRef(request.query.branch);
    const upstream = await githubStreamRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(ref || "HEAD")}`,
      {},
      { accept: "application/vnd.github+json" },
    );
    setAttachment(response, `${repo}-${safeDownloadName(ref || "HEAD", "HEAD")}.zip`, "application/zip");
    if (!upstream.body) return response.end();
    Readable.fromWeb(upstream.body).on("error", () => response.destroy()).pipe(response);
  } catch (error) {
    return sendRepositoryError(response, error, "repository archive");
  }
}

async function summarizeReadmeRepository(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    const branch = getSafeRef(request.body.branch || request.query.branch || "HEAD");
    const commitSha = String(request.body.commitSha || request.query.commitSha || "").trim();
    let content = String(request.body.content || "").trim();

    if (!content) {
      try {
        const readmeData = await githubRequest(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`,
          branch ? { ref: branch } : {}
        );
        if (readmeData?.content && readmeData?.encoding === "base64") {
          content = Buffer.from(readmeData.content, "base64").toString("utf8");
        }
      } catch (err) {
        // Continue if fetch fails
      }
    }

    if (!content) {
      return response.status(400).json({
        ok: false,
        message: "No README content available to summarize.",
      });
    }

    const digest=require("node:crypto").createHash("sha256").update(content).digest("hex");
    const cacheKey = `readme-summary:${digest}:${owner.toLowerCase()}:${repo.toLowerCase()}:${branch.toLowerCase() || "default"}:${commitSha.toLowerCase() || "head"}`;
    const cached = await getCachedDerived(cacheKey);
    if (cached?.summary) {
      return response.json({
        ok: true,
        summary: cached.summary,
        cached: true,
      });
    }

    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    const isRealKey = apiKey && !/your_gemini_api_key|placeholder|demo_key/i.test(apiKey);

    if (!isRealKey) {
      return response.status(503).json({
        ok: false,
        message: "Google Gemini API key is not configured on the server. Please set GEMINI_API_KEY in backend/.env.",
      });
    }

    const ai = new (require("@google/genai").GoogleGenAI)({ apiKey, apiVersion: "v1beta" });
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    const systemInstruction =
      "You are an expert software developer and technical writer. Provide a clear, structured, and insightful summary of the provided GitHub repository README. Format your output with concise markdown bullet points and clear headings covering:\n\n### Overview\nA 1-2 sentence description of what the project is and why it exists.\n\n### Key Features\n3-5 bullet points highlighting the most important capabilities.\n\n### Tech Stack & Architecture\nKey technologies, libraries, and design patterns used.\n\n### Getting Started\nQuick-start instructions for running or using the project.\n\nKeep it concise, high-value, and easy to read. Base your summary solely on the provided README content. Do not include conversational intro or outro filler.";

    const result = await ai.models.generateContent({
      model,
      contents: `Repository: ${owner}/${repo}\n\nREADME Content:\n${require("../utils/aiSafety").redact(content).slice(0,12000)}`,
      config: {
        systemInstruction,
        maxOutputTokens: 650,
        temperature: 0.2,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });

    const summary = String(result?.text || "").trim();

    if (!summary) {
      return response.status(502).json({
        ok: false,
        message: "Google Gemini returned an empty summary. Please try again.",
      });
    }

    await cacheDerived(
      cacheKey,
      { summary, generatedAt: new Date().toISOString() },
      {
        resourceType: "readme-summary",
        owner,
        repository: repo,
        branch,
        sha: commitSha,
      }
    );

    return response.json({
      ok: true,
      summary,
      cached: false,
    });
  } catch (error) {
    const isNetwork =
      error.cause?.code === "ENOTFOUND" ||
      error.message?.includes("fetch failed") ||
      error.message?.includes("Connection error");
    const isQuota = error.status === 429 || /quota|rate limit/i.test(error.message);
    const isAuth =
      error.status === 401 ||
      error.status === 403 ||
      /api[ _-]?key|unauthorized|permission/i.test(error.message);

    let userMessage = error.message || "Failed to generate README summary using Google Gemini.";
    if (isNetwork) {
      userMessage = "Unable to connect to Google Gemini API. Please check your network connection.";
    } else if (isQuota) {
      userMessage = "Google Gemini API rate limit or quota exceeded. Please try again shortly.";
    } else if (isAuth) {
      userMessage = "Invalid or unauthorized GEMINI_API_KEY. Please verify your API key in backend/.env.";
    }

    return response.status(error.status || 500).json({
      ok: false,
      message: userMessage,
    });
  }
}

async function syncRepositoryHandler(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    const branch = getSafeRef(request.query.branch || request.body?.branch || "");
    const force = String(request.query.force || request.body?.force || "false").toLowerCase() === "true";
    // Queue first and return immediately. The repository page stays usable and
    // observers poll the status endpoint for completion.
    const { logTiming } = require("../utils/timing");
    const ackStartedAt = Date.now();
    const result = await scheduleRepositorySync(owner, repo, branch, {
      reason: force ? "manual-force" : "manual",
      force,
    });
    logTiming("refresh-ack", ackStartedAt, { repo: `${owner}/${repo}`, branch: result.branch || branch });
    return response.status(202).json({ ok: true, ...result });
  } catch (error) {
    if (error.isGitHubError) {
      const payload = getGitHubErrorPayload(error, "repository");
      const { classifySyncError } = require("../services/githubService");
      const info = classifySyncError(error);
      return response.status(payload.status).json({ ...payload, errorCode: info.code, errorMessage: info.message });
    }
    // Never surface raw internal error text (database/driver messages) to clients.
    if (error.status && error.status < 500) {
      return response.status(error.status).json({ message: error.message || "Repository sync failed" });
    }
    console.error("Repository sync scheduling failed:", error.message);
    return response.status(500).json({
      message: "Repository update failed due to an internal error",
      errorCode: "internal_error",
      errorMessage: "Repository update failed due to an internal error",
    });
  }
}

async function getRepositorySyncStatus(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    let branch = getSafeRef(request.query.branch);
    if (!branch) {
      const defaultState = await getDefaultBranchState(owner, repo).catch(() => null);
      branch = defaultState?.branch || "";
    }
    if (!branch) {
      const repository = await githubRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        {},
        { priority: "interactive", allowExpiredCache: true },
      ).catch(() => null);
      branch = repository?.default_branch || "";
    }

    const { getCacheEntryMeta } = require("../services/githubService");
    const [meta, sync, snapshot] = await Promise.all([
      getCacheEntryMeta(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`).catch(() => null),
      branch ? getRepositorySyncMetadata(owner, repo, branch) : null,
      branch ? getSnapshotStatus(owner, repo, branch).catch(() => null) : null,
    ]);

    return response.json({
      ok: true,
      owner,
      repository: repo,
      branch,
      etag: meta?.etag || "",
      lastModified: meta?.lastModified || "",
      lastSyncedAt: sync?.lastSyncedAt || meta?.lastSyncedAt || null,
      lastCheckedAt: sync?.lastCheckedAt || null,
      nextSyncAt: sync?.nextSyncAt || null,
      isStale: sync ? sync.isStale : true,
      latestCommitSHA: sync?.latestCommitSHA || "",
      activeCommitSHA: sync?.activeCommitSHA || "",
      syncStatus: sync?.syncStatus || meta?.syncStatus || "uncached",
      lastError: sync?.lastError || meta?.lastError || "",
      errorCode: sync?.errorCode || "",
      errorMessage: sync?.errorMessage || sync?.lastError || "",
      overallStatus: sync?.overallStatus || "",
      resources: sync?.resources || null,
      progress: sync?.progress || null,
      snapshot: serializeSnapshot(snapshot),
    });
  } catch (error) {
    return response.status(error.status || 500).json({ message: error.message || "Unable to read sync status" });
  }
}

module.exports = {
  getUserRepositories,
  getRepository,
  getRepositoryBranches,
  getRepositoryActivity,
  getRepositoryContents,
  getRepositoryArchitecture,
  getRepositoryPreview,
  summarizeReadmeRepository,
  syncRepositoryHandler,
  getRepositorySyncStatus,
  downloadRepositoryFile,
  downloadRepositoryFolder,
  downloadRepositoryArchive,
};
