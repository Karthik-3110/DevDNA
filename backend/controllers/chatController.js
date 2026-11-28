const { checkRateLimit, ensureIndex, getConversation, streamAnswer } = require("../services/repositoryRagService");
const { queueSnapshot, getSnapshotStatus } = require("../services/repositorySnapshotService");

function segment(value, pattern) { const clean = String(value || "").trim(); if (!pattern.test(clean)) throw Object.assign(new Error("Invalid repository identifier"), { status: 400 }); return clean; }
function clientIp(request) { return String(request.ip || request.socket?.remoteAddress || "unknown"); }
function branchName(value) {
  const branch = String(value || "").trim();
  if (!branch || branch.length > 255 || /[\\\0\s~^:?*\[]/.test(branch) || branch.includes("..") || branch.split("/").some((part) => part === "." || part === "..")) {
    throw Object.assign(new Error("Invalid branch"), { status: 400 });
  }
  return branch;
}

async function ensureLocalSnapshot(owner, repository, branch) {
  // Chat must stay wholly local after the repository-open snapshot has
  // completed. Only a repository with no snapshot starts the initial job.
  const snapshot = await getSnapshotStatus(owner, repository, branch);
  return snapshot || queueSnapshot(owner, repository, branch);
}

async function getChatStatus(request, response) {
  try {
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/); const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/); const branch = branchName(request.query.branch);
    await ensureLocalSnapshot(owner, repository, branch);
    return response.json(await ensureIndex(owner, repository, branch));
  } catch (error) { return response.status(error.status || 500).json({ message: error.message || "Unable to read chat status" }); }
}
async function postChat(request, response) {
  try {
    if (!checkRateLimit(clientIp(request))) return response.status(429).json({ message: "Too many chat requests. Please wait a minute." });
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/); const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/); const branch = branchName(request.body?.branch); const question = String(request.body?.question || "").trim();
    if (!question || question.length > 4000) return response.status(400).json({ message: "A branch and a question up to 4,000 characters are required." });
    await ensureLocalSnapshot(owner, repository, branch);
    const status = await ensureIndex(owner, repository, branch);
    if (status.status !== "ready") return response.status(202).json({ status: status.status, message: "Repository source is indexing. Try again shortly." });
    const tokens = []; const result = await streamAnswer({ owner, repository, branch, question, context: request.body?.context || {}, conversationId: request.body?.conversationId, sessionId: request.body?.sessionId, onToken: (token) => tokens.push(token) });
    return response.json({ ...result, answer: tokens.join("") || result.answer });
  } catch (error) { return response.status(error.status || 500).json({ message: error.message || "Unable to answer repository question" }); }
}
async function getChatConversation(request, response) { return response.json(await getConversation(String(request.params.conversationId || "").slice(0, 100))); }
module.exports = { getChatStatus, postChat, getChatConversation };
