const {
  checkRateLimit,
  deleteConversation,
  ensureIndex,
  getConversation,
  assertConversation,
  listConversations,
  renameConversation,
  streamAnswer,
  waitForIndex,
} = require("../services/repositoryRagService");
const { queueSnapshot, getSnapshotStatus } = require("../services/repositorySnapshotService");

function clientMessage(error) {
  return [400, 404, 429].includes(error.status) ? error.message : undefined;
}
function segment(value, pattern) {
  const clean = String(value || "").trim();
  if (!pattern.test(clean)) throw Object.assign(new Error("Invalid repository identifier"), { status: 400 });
  return clean;
}
function clientIp(request) {
  return String(request.ip || request.socket?.remoteAddress || "unknown");
}
function branchName(value) {
  const branch = String(value || "").trim();
  if (
    !branch ||
    branch.length > 255 ||
    /[\\\0\s~^:?*\[]/.test(branch) ||
    branch.includes("..") ||
    branch.split("/").some((part) => part === "." || part === "..")
  ) {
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
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/);
    const branch = branchName(request.query.branch);
    const force = request.query.retry === "1";
    await ensureLocalSnapshot(owner, repository, branch);
    return response.json(await ensureIndex(owner, repository, branch, force));
  } catch (error) {
    return response.status(error.status || 500).json({
      code: error.status === 404 ? "RESOURCE_NOT_FOUND" : undefined,
      message: clientMessage(error) || "Unable to read chat status",
    });
  }
}
async function postChat(request, response) {
  try {
    if (!checkRateLimit(clientIp(request)))
      return response.status(429).json({ message: "Too many chat requests. Please wait a minute." });
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/);
    const branch = branchName(request.body?.branch);
    const question = String(request.body?.question || "").trim();
    if (!question || question.length > 4000)
      return response
        .status(400)
        .json({ message: "A branch and a question up to 4,000 characters are required." });
    if (request.body?.conversationId)
      await assertConversation(request.user.uid, request.body.conversationId, { owner, repository, branch });
    await ensureLocalSnapshot(owner, repository, branch);
    const { status, hasChunks } = await waitForIndex(owner, repository, branch, { timeoutMs: 20_000 });
    if (status.status !== "ready" && !hasChunks) {
      if (status.status === "failed") {
        return response
          .status(503)
          .json({ status: "failed", message: status.error || "Unable to index repository source." });
      }
      return response.status(202).json({
        status: status.status,
        message: "Repository source is still syncing. Please try again shortly.",
      });
    }
    const tokens = [];
    const result = await streamAnswer({
      ownerUid: request.user.uid,
      owner,
      repository,
      branch,
      question,
      context: request.body?.context || {},
      conversationId: request.body?.conversationId,
      onToken: (token) => tokens.push(token),
    });
    return response.json({ ...result, answer: tokens.join("") || result.answer });
  } catch (error) {
    return response.status(error.status || 500).json({
      code: error.status === 404 ? "RESOURCE_NOT_FOUND" : undefined,
      message: clientMessage(error) || "Unable to answer repository question",
    });
  }
}
async function postChatStream(request, response) {
  try {
    if (!checkRateLimit(clientIp(request)))
      return response.status(429).json({ message: "Too many chat requests. Please wait a minute." });
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/);
    const branch = branchName(request.body?.branch);
    const question = String(request.body?.question || "").trim();
    if (!question || question.length > 4000)
      return response
        .status(400)
        .json({ message: "A branch and a question up to 4,000 characters are required." });

    if (request.body?.conversationId)
      await assertConversation(request.user.uid, request.body.conversationId, { owner, repository, branch });
    response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    response.setHeader("Cache-Control", "private, no-store, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.flushHeaders?.();

    const controller = new AbortController();
    response.once("close", () => controller.abort());
    const writeEvent = (event, data) => {
      if (response.writableEnded || controller.signal.aborted) return;
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      // Graph explanations use only the verified model, so no embedding or chunk index is required.
      if(request.body?.context?.scope!=="architecture"){
        await ensureLocalSnapshot(owner, repository, branch);
        const { status, hasChunks } = await waitForIndex(owner, repository, branch, {
          timeoutMs: 25_000,
          onProgress: (s) =>
            writeEvent("status", {
              status: s.status,
              stage: s.stage || "Indexing repository source...",
              fileCount: s.fileCount || 0,
              totalFiles: s.totalFiles || 0,
              chunkCount: s.chunkCount || 0,
              indexedChunks: s.indexedChunks || 0,
            }),
        });

        if (status.status !== "ready" && !hasChunks) {
          writeEvent("error", {
            status: status.status === "failed" ? 503 : 202,
            message:
              status.status === "failed"
                ? status.error || "Unable to index repository source. Click Retry to re-index."
                : "Repository source is still syncing large files. Please try again in a moment.",
          });
          return response.end();
        }

      }
      writeEvent("status", { status: "ready", stage: "Generating answer..." });

      const result = await streamAnswer({
        ownerUid: request.user.uid,
        owner,
        repository,
        branch,
        question,
        context: request.body?.context || {},
        conversationId: request.body?.conversationId,

        signal: controller.signal,
        onToken: (token) => writeEvent("token", { token }),
      });
      writeEvent("done", {
        conversationId: result.conversationId,
        sources: result.sources || [],
        actions: result.actions || [],
        status: result.status,
      });
    } catch (streamError) {
      writeEvent("error", {
        status: streamError.status || 500,
        message: clientMessage(streamError) || "Unable to generate response.",
      });
    }
    return response.end();
  } catch (error) {
    if (!response.headersSent) {
      return response.status(error.status || 500).json({
        code: error.status === 404 ? "RESOURCE_NOT_FOUND" : undefined,
        message: clientMessage(error) || "Unable to answer repository question",
      });
    }
    return response.end();
  }
}

async function listChatConversations(request, response) {
  try {
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/);
    const branch = branchName(request.query.branch);
    const conversations = await listConversations(request.user.uid, owner, repository, branch);
    return response.json({ conversations });
  } catch (error) {
    return response.status(error.status || 500).json({
      code: error.status === 404 ? "RESOURCE_NOT_FOUND" : undefined,
      message: clientMessage(error) || "Unable to load chat history",
    });
  }
}

async function renameChatConversation(request, response) {
  try {
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/);
    const branch = branchName(request.body?.branch || request.query.branch);
    const conversationId = String(request.params.conversationId || "").slice(0, 100);
    const updated = await renameConversation(
      request.user.uid,
      owner,
      repository,
      branch,
      conversationId,
      request.body?.title,
    );
    return response.json(updated);
  } catch (error) {
    return response.status(error.status || 500).json({
      code: error.status === 404 ? "RESOURCE_NOT_FOUND" : undefined,
      message: clientMessage(error) || "Unable to rename conversation",
    });
  }
}

async function deleteChatConversation(request, response) {
  try {
    const owner = segment(request.params.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
    const repository = segment(request.params.repo, /^[A-Za-z0-9._-]{1,100}$/);
    const branch = branchName(request.query.branch || request.body?.branch);
    const conversationId = String(request.params.conversationId || "").slice(0, 100);
    const result = await deleteConversation(request.user.uid, owner, repository, branch, conversationId);
    return response.json(result);
  } catch (error) {
    return response.status(error.status || 500).json({
      code: error.status === 404 ? "RESOURCE_NOT_FOUND" : undefined,
      message: clientMessage(error) || "Unable to delete conversation",
    });
  }
}

async function getChatConversation(request, response) {
  const scope =
    request.query.owner && request.query.repo
      ? { owner: String(request.query.owner).trim(), repository: String(request.query.repo).trim() }
      : null;
  try {
    return response.json(
      await getConversation(
        request.user.uid,
        String(request.params.conversationId || "").slice(0, 100),
        scope,
      ),
    );
  } catch (error) {
    return response
      .status(error.status || 503)
      .json({ code: error.code || "CHAT_UNAVAILABLE", message: "Conversation unavailable." });
  }
}

module.exports = {
  deleteChatConversation,
  getChatConversation,
  getChatStatus,
  listChatConversations,
  postChat,
  postChatStream,
  renameChatConversation,
};
