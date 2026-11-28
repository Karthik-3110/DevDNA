const {
  encodePath,
  getGitHubErrorPayload,
  githubRequest,
  githubStreamRequest,
  isStaleGitHubData,
  requirePersistentCache,
} = require("../services/githubService");
const User = require("../models/User");
const { isDatabaseConnected } = require("../config/db");
const { scheduleProfileRefresh } = require("./userController");
const { queueSnapshot, getSnapshotStatus } = require("../services/repositorySnapshotService");
const { Readable } = require("stream");
const { scanRepository } = require("../utils/architecture/repositoryScanner");
const { buildPreview } = require("../utils/preview/previewBundler");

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
    watchers: Number(repository.subscribers_count || repository.watchers_count || 0),
    size: Number(repository.size || 0),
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

function sendRepositoryError(response, error, resourceName) {
  console.error(`Failed to load GitHub ${resourceName}:`, error.githubMessage || error.message);
  if (error.status === 400 || error.status === 413 || error.status === 503) {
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
  try {
    requirePersistentCache();
    const username = requireSegment(request.params.username, "username", /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const cachedUser = isDatabaseConnected() ? await User.findOne({ githubUsername: username.toLowerCase() }).lean() : null;
    const fetchedAt = new Date(cachedUser?.fetchedAt || 0).getTime();
    if (cachedUser && Array.isArray(cachedUser.repositories)) {
      const fresh = Date.now() - fetchedAt < 12 * 60 * 60 * 1000;
      if (!fresh) scheduleProfileRefresh(username);
      return response.json({ repositories: cachedUser.repositories.map(serializeRepository), cache: { stale: !fresh, status: fresh ? "cached" : "syncing", fetchedAt: cachedUser.fetchedAt } });
    }
    const repositories = [];
    let stale = false;

    // Paginate only this metadata endpoint so users can see all public repositories.
    for (let page = 1; ; page += 1) {
      const result = await githubRequest(`/users/${encodeURIComponent(username)}/repos`, {
        type: "owner",
        sort: "updated",
        direction: "desc",
        per_page: 100,
        page,
      }, { includeTopics: true });
      stale = stale || isStaleGitHubData(result);
      repositories.push(...result.map(serializeRepository));
      if (result.length < 100) {
        break;
      }
    }

    return response.json({ repositories, cache: { stale, status: stale ? "stale" : "updated" } });
  } catch (error) {
    return sendRepositoryError(response, error, "user");
  }
}

async function getRepository(request, response) {
  try {
    requirePersistentCache();
    const { owner, repo } = getRepositoryParams(request);
    const repository = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {}, { includeTopics: true });
    // Opening a repository schedules a bounded source snapshot. Profile search
    // intentionally never takes this path.
    const snapshot = await queueSnapshot(owner, repo, repository.default_branch, repository.default_branch).catch(() => null);
    return response.json({ repository: serializeRepository(repository), cache: { stale: isStaleGitHubData(repository), status: isStaleGitHubData(repository) ? "stale" : "updated" }, snapshot: snapshot || { status: "failed" } });
  } catch (error) {
    return sendRepositoryError(response, error, "repository");
  }
}

async function getRepositoryBranches(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
    const branches = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`, { per_page: 100 });
    return response.json({
      branches: branches.map((branch) => ({ name: branch.name, protected: Boolean(branch.protected) })), cache: { stale: isStaleGitHubData(branches) },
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

    return response.json({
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
    const branch = getSafeRef(request.query.branch);
    if (!branch) {
      const repository = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
      if (!repository.default_branch) {
        const error = new Error("Repository has no default branch");
        error.status = 400;
        throw error;
      }
      const current = await getSnapshotStatus(owner, repo, repository.default_branch);
      const snapshot = current?.status === "ready" ? current : await queueSnapshot(owner, repo, repository.default_branch, repository.default_branch);
      return response.json(await scanRepository(owner, repo, repository.default_branch, snapshot));
    }
    const current = await getSnapshotStatus(owner, repo, branch);
    const snapshot = current?.status === "ready" ? current : await queueSnapshot(owner, repo, branch, branch);
    return response.json(await scanRepository(owner, repo, branch, snapshot));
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

    const result = await buildPreview({ owner, repo, ref, path, exportName, componentName, mode });
    response.set("Cache-Control", "private, no-store");
    return response.json(result);
  } catch (error) {
    return sendRepositoryError(response, error, "component preview");
  }
}

async function downloadRepositoryFile(request, response) {
  try {
    const { owner, repo } = getRepositoryParams(request);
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

module.exports = {
  getUserRepositories,
  getRepository,
  getRepositoryBranches,
  getRepositoryActivity,
  getRepositoryContents,
  getRepositoryArchitecture,
  getRepositoryPreview,
  downloadRepositoryFile,
  downloadRepositoryFolder,
  downloadRepositoryArchive,
};
