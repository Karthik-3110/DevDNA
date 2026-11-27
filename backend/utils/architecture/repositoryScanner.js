const { githubRequest, getCachedDerived, cacheDerived } = require("../../services/githubService");
const { isAnalyzable, isManifest, roleForPath } = require("./fileClassifier");
const { buildArchitecture } = require("./architectureBuilder");

const MAX_FILES = 150;
const MAX_FILE_SIZE = 180 * 1024;
function priority(file) {
  const role = roleForPath(file.path);
  return (isManifest(file.path) ? 100 : 0) + (role !== "Source file" ? 30 : 0) + (/^(src|app|server|backend|frontend|client)\//.test(file.path) ? 10 : 0) - Math.min(file.size || 0, MAX_FILE_SIZE) / MAX_FILE_SIZE;
}
async function mapWithConcurrency(items, limit, mapper) {
  const results = []; let index = 0;
  async function worker() { while (index < items.length) { const item = items[index++]; try { results.push(await mapper(item)); } catch { /* Individual unreadable files are intentionally skipped. */ } } }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker)); return results.filter(Boolean);
}
async function scanRepository(owner, repo, branch) {
  const tree = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}`, { recursive: 1 }, { priority: "background" });
  const cacheKey = `architecture:${owner}/${repo}@${branch}:${tree.sha || "unknown"}`;
  const cached = await getCachedDerived(cacheKey);
  if (cached) return cached;
  const files = (tree.tree || []).filter((entry) => entry.type === "blob" && entry.path && entry.size <= MAX_FILE_SIZE && isAnalyzable(entry)).sort((a, b) => priority(b) - priority(a)).slice(0, MAX_FILES);
  const loaded = await mapWithConcurrency(files, 8, async (file) => {
    const blob = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(file.sha)}`, {}, { priority: "background" });
    if (blob.encoding !== "base64" || !blob.content) return null;
    return { path: file.path, size: file.size || 0, content: Buffer.from(blob.content, "base64").toString("utf8") };
  });
  const analysis = buildArchitecture(loaded);
  const result = {
    ...analysis,
    repository: { owner, repo },
    branch,
    analyzedAt: new Date().toISOString(),
    truncated: Boolean(tree.truncated),
    limits: { maxFiles: MAX_FILES, analyzed: loaded.length },
  };
  await cacheDerived(cacheKey, result, { resourceType: "architecture", owner, repository: repo, branch, sha: tree.sha || "" });
  return result;
}
module.exports = { scanRepository };
