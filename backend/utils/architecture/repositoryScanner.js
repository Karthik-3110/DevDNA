const { getCachedDerived, cacheDerived } = require("../../services/githubService");
const { isManifest, roleForPath } = require("./fileClassifier");
const { buildArchitecture, ANALYSIS_VERSION } = require("./architectureBuilder");
const { readSnapshotFiles } = require("../../services/repositorySnapshotService");

const MAX_FILES = 150;
const MAX_FILE_SIZE = 180 * 1024;

function architectureCacheKey(owner, repo, branch, commitSha) {
  return `architecture:v${ANALYSIS_VERSION}:${owner}/${repo}@${branch}:${commitSha}`;
}

function fileSize(file) {
  const declared = Number(file.size);
  const contentBytes = Buffer.byteLength(
    String(file.content || ""),
    "utf8"
  );

  return Math.max(
    Number.isFinite(declared) && declared > 0 ? declared : 0,
    contentBytes
  );
}

function priority(file) {
  const role = roleForPath(file.path);
  const size = fileSize(file);

  return (
    (isManifest(file.path) ? 100 : 0) +
    (role !== "Source file" ? 30 : 0) +
    (/^(src|app|server|backend|frontend|client)\//.test(file.path) ? 10 : 0) -
    Math.min(size, MAX_FILE_SIZE) / MAX_FILE_SIZE
  );
}

async function scanRepository(owner, repo, branch, knownSnapshot = null) {
  const {
    snapshot,
    files: storedFiles = [],
  } = await readSnapshotFiles(
    owner,
    repo,
    branch,
    knownSnapshot?.commitSha || ""
  );

  // Snapshot is not ready yet.
  if (!snapshot) {
    const analysis = buildArchitecture([]);

    return {
      ...analysis,
      repository: { owner, repo },
      branch,
      analyzedAt: new Date().toISOString(),
      syncing: true,
      summary:
        "Source snapshot is syncing. Architecture will appear when the local snapshot is ready.",
      truncated: false,
      limits: {
        maxFiles: MAX_FILES,
        analyzed: 0,
      },
    };
  }

  // Cache key changes when analysis version, branch or commit changes.
  const cacheKey = architectureCacheKey(
    owner,
    repo,
    branch,
    snapshot.commitSha
  );

  const cached = await getCachedDerived(cacheKey);

  if (cached) {
    return cached;
  }

  // Select the most useful files for architecture analysis.
  const loaded = storedFiles
    .filter(
      (file) =>
        file &&
        file.content !== undefined &&
        fileSize(file) <= MAX_FILE_SIZE
    )
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, MAX_FILES);

  // Build architecture from the selected repository files.
  const analysis = buildArchitecture(loaded);

  const result = {
    ...analysis,
    repository: { owner, repo },
    branch,
    analyzedAt: new Date().toISOString(),

    // Indicates whether some repository files were not analyzed.
    truncated: Boolean(
      snapshot.truncated || storedFiles.length > loaded.length
    ),

    limits: {
      maxFiles: MAX_FILES,
      analyzed: loaded.length,
    },
  };

  // Store the derived architecture result.
  await cacheDerived(cacheKey, result, {
    resourceType: "architecture",
    owner,
    repository: repo,
    branch,
    sha: snapshot.commitSha,
  });

  return result;
}

module.exports = {
  scanRepository,
  architectureCacheKey,
};