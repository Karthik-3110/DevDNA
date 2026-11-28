const { Readable } = require("stream");
const { finished } = require("stream/promises");
const mongoose = require("mongoose");
const RepositorySnapshot = require("../models/RepositorySnapshot");
const { isDatabaseConnected } = require("../config/db");
const { githubRequest } = require("./githubService");
const { enqueueJob } = require("./backgroundJobService");
const { isAnalyzable, languageFor } = require("../utils/architecture/fileClassifier");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");

const MAX_FILES = Number(process.env.SNAPSHOT_MAX_FILES || 300);
const MAX_FILE_BYTES = Number(process.env.SNAPSHOT_MAX_FILE_BYTES || 256 * 1024);
const MAX_TOTAL_BYTES = Number(process.env.SNAPSHOT_MAX_TOTAL_BYTES || 20 * 1024 * 1024);
const EXCLUDED = /(^|\/)(node_modules|dist|build|coverage|\.git|vendor|generated|__pycache__)(\/|$)|\.(min\.js|map|png|jpe?g|gif|webp|svg|pdf|zip|gz|woff2?|ttf|exe|dll|so|bin)$/i;

function bucket() { return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "repositorySource" }); }
function keyFor(owner, repository, branch, sha) { return `snapshot:${owner.toLowerCase()}/${repository.toLowerCase()}@${branch}:${sha}`; }
function safeTreePath(value) {
  const path = String(value || "");
  return Boolean(path) && path.length <= 1024 && !path.startsWith("/") && !path.includes("\\") && !path.split("/").some((part) => !part || part === "." || part === "..");
}
async function resolveCommit(owner, repository, branch) {
  const ref = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/git/ref/heads/${encodeURIComponent(branch)}`, {}, { priority: "interactive" });
  return ref.object?.sha || "";
}
async function queueSnapshot(owner, repository, branch, knownCommit = "") {
  if (!isDatabaseConnected()) throw Object.assign(new Error("Persistent snapshot storage is unavailable."), { status: 503 });
  const commitSha = knownCommit && /^[a-f0-9]{7,64}$/i.test(knownCommit) ? knownCommit : await resolveCommit(owner, repository, branch);
  // A caller may provide a branch as the known value; resolve it safely.
  const sha = /^[a-f0-9]{7,64}$/i.test(commitSha) ? commitSha : await resolveCommit(owner, repository, branch);
  const existing = await RepositorySnapshot.findOne({ owner, repository, branch, commitSha: sha }).lean();
  if (existing?.status === "ready") return { ...existing, reused: true };
  const snapshot = await RepositorySnapshot.findOneAndUpdate({ owner, repository, branch, commitSha: sha }, { $setOnInsert: { status: "queued", files: [] }, $set: { error: "" } }, { upsert: true, new: true }).lean();
  mongoWriteLog("repositorysnapshots", "queued", { owner, repository, branch, commit: sha.slice(0, 12) });
  await enqueueJob("snapshot", keyFor(owner, repository, branch, sha), { owner, repository, branch, commitSha: sha });
  return snapshot;
}
async function getSnapshotStatus(owner, repository, branch) { return RepositorySnapshot.findOne({ owner, repository, branch }).sort({ syncedAt: -1, createdAt: -1 }).lean(); }
async function putFile(name, content, metadata) {
  const upload = bucket().openUploadStream(name, { metadata });
  await finished(Readable.from(content).pipe(upload));
  return upload.id;
}
async function createSnapshot({ owner, repository, branch, commitSha }) {
  await RepositorySnapshot.updateOne({ owner, repository, branch, commitSha }, { $set: { status: "syncing", error: "" } });
  try {
    const tree = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/git/trees/${encodeURIComponent(commitSha)}`, { recursive: 1 }, { priority: "background" });
    // Tree entries are never extracted to disk. Still reject traversal-like
    // names before using them as object-store metadata; gitlinks/submodules
    // are excluded because only blob source content is accepted.
    const candidates = (tree.tree || []).filter((file) => file.type === "blob" && safeTreePath(file.path) && file.size <= MAX_FILE_BYTES && !EXCLUDED.test(file.path) && isAnalyzable(file)).slice(0, MAX_FILES);
    const files = []; let totalBytes = 0;
    for (const file of candidates) {
      if (totalBytes + file.size > MAX_TOTAL_BYTES) break;
      const blob = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/git/blobs/${encodeURIComponent(file.sha)}`, {}, { priority: "background" });
      if (blob.encoding !== "base64" || !blob.content) continue;
      const content = Buffer.from(blob.content, "base64");
      // Git LFS returns a small pointer file through the blob API, not the
      // original binary. Keeping it would create misleading RAG evidence.
      if (content.length > MAX_FILE_BYTES || content.includes(0) || content.subarray(0, 64).toString("utf8").startsWith("version https://git-lfs.github.com/spec/v1")) continue;
      const storageId = await putFile(`${owner}/${repository}/${commitSha}/${file.path}`, content, { owner, repository, branch, commitSha, path: file.path, sha: file.sha });
      files.push({ path: file.path, sha: file.sha, size: content.length, language: languageFor(file.path), storageId }); totalBytes += content.length;
    }
    await RepositorySnapshot.updateOne({ owner, repository, branch, commitSha }, { $set: { status: "ready", files, fileCount: files.length, totalBytes, truncated: Boolean(tree.truncated) || candidates.length >= MAX_FILES, syncedAt: new Date(), error: "" } });
    mongoWriteLog("repositorysnapshots", "saved", { owner, repository, branch, commit: commitSha.slice(0, 12), files: files.length, bytes: totalBytes });
    await enqueueJob("index", `index:${owner.toLowerCase()}/${repository.toLowerCase()}@${branch}:${commitSha}`, { owner, repository, branch, commitSha });
    return { status: "ready", files };
  } catch (error) {
    await RepositorySnapshot.updateOne({ owner, repository, branch, commitSha }, { $set: { status: "failed", error: String(error.message || error).slice(0, 500) } });
    mongoWriteLog("repositorysnapshots", "failed", { owner, repository, branch, commit: commitSha.slice(0, 12) });
    throw error;
  }
}
async function readSnapshotFiles(owner, repository, branch, commitSha = "") {
  const query = { owner, repository, branch, status: "ready" }; if (commitSha) query.commitSha = commitSha;
  const snapshot = await RepositorySnapshot.findOne(query).sort({ syncedAt: -1 }).lean();
  if (!snapshot) return { snapshot: null, files: [] };
  const store = bucket(); const files = [];
  for (const file of snapshot.files || []) {
    const chunks = []; await finished(store.openDownloadStream(file.storageId).on("data", (chunk) => chunks.push(chunk)));
    files.push({ path: file.path, sha: file.sha, size: file.size, content: Buffer.concat(chunks).toString("utf8") });
  }
  return { snapshot, files };
}
module.exports = { queueSnapshot, getSnapshotStatus, createSnapshot, readSnapshotFiles };
