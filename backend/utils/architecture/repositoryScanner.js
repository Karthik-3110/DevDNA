const { getCachedDerived, cacheDerived } = require("../../services/githubService");
const { isManifest, roleForPath } = require("./fileClassifier");
const { buildArchitecture } = require("./architectureBuilder");
const { readSnapshotFiles } = require("../../services/repositorySnapshotService");

const MAX_FILES = 150;
const MAX_FILE_SIZE = 180 * 1024;
function priority(file) {
  const role = roleForPath(file.path);
  return (isManifest(file.path) ? 100 : 0) + (role !== "Source file" ? 30 : 0) + (/^(src|app|server|backend|frontend|client)\//.test(file.path) ? 10 : 0) - Math.min(file.size || 0, MAX_FILE_SIZE) / MAX_FILE_SIZE;
}
async function scanRepository(owner, repo, branch, knownSnapshot = null) {
  const { snapshot, files: storedFiles } = await readSnapshotFiles(owner, repo, branch, knownSnapshot?.commitSha || "");
  if (!snapshot) {
    const analysis = buildArchitecture([]);
    return { ...analysis, repository: { owner, repo }, branch, analyzedAt: new Date().toISOString(), syncing: true, summary: "Source snapshot is syncing. Architecture will appear when the local snapshot is ready.", truncated: false, limits: { maxFiles: MAX_FILES, analyzed: 0 } };
  }
  const cacheKey = `architecture:${owner}/${repo}@${branch}:${snapshot.commitSha}`;
  const cached = await getCachedDerived(cacheKey);
  if (cached) return cached;
  const loaded = storedFiles.filter((file) => file.size <= MAX_FILE_SIZE).sort((a, b) => priority(b) - priority(a)).slice(0, MAX_FILES);
  const analysis = buildArchitecture(loaded);
  const result = {
    ...analysis,
    repository: { owner, repo },
    branch,
    analyzedAt: new Date().toISOString(),
    truncated: Boolean(snapshot.truncated),
    limits: { maxFiles: MAX_FILES, analyzed: loaded.length },
  };
  await cacheDerived(cacheKey, result, { resourceType: "architecture", owner, repository: repo, branch, sha: snapshot.commitSha });
  return result;
}
module.exports = { scanRepository };
