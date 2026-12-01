const crypto = require("crypto");
const { isDatabaseConnected } = require("../config/db");
const { invalidateCacheByScope } = require("../services/githubService");
const { enqueueJob } = require("../services/backgroundJobService");
const { handleRepositoryRename } = require("../services/githubSyncService");

function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true;
  if (!signatureHeader || !rawBody) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const sigBuf = Buffer.from(String(signatureHeader));
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

async function handleGitHubWebhook(request, response) {
  const secret = String(process.env.GITHUB_WEBHOOK_SECRET || "").trim();
  const signature = request.headers["x-hub-signature-256"];

  if (secret && !verifyWebhookSignature(request.rawBody, signature, secret)) {
    return response.status(401).json({ message: "Invalid webhook signature." });
  }

  const event = String(request.headers["x-github-event"] || "").trim().toLowerCase();
  const delivery = String(request.headers["x-github-delivery"] || "");
  const payload = request.body || {};

  if (event === "ping") {
    return response.json({ ok: true, event: "ping", delivery });
  }

  const repoObj = payload.repository || {};
  const owner = repoObj.owner?.login || repoObj.owner?.name || "";
  const repository = repoObj.name || "";

  try {
    if (event === "push" && owner && repository) {
      const ref = String(payload.ref || "");
      const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
      const afterSha = String(payload.after || "");
      const invalidated = await invalidateCacheByScope({
        owner,
        repository,
        branch,
        resourceTypes: ["contents", "commits", "derived", "repo"],
      });
      if (isDatabaseConnected()) {
        await enqueueJob("sync", `webhook:push:${owner.toLowerCase()}/${repository.toLowerCase()}:${branch || "default"}:${afterSha || delivery || Date.now()}`, {
          kind: "repository",
          owner,
          repository,
          branch,
        }).catch(() => null);
      }
      return response.json({ ok: true, event, owner, repository, branch, invalidated });
    }

    if (event === "repository" && owner && repository) {
      const action = String(payload.action || "");
      if (action === "renamed" && payload.changes?.repository?.name?.from) {
        const oldName = payload.changes.repository.name.from;
        await handleRepositoryRename(owner, oldName, owner, repository);
      } else {
        await invalidateCacheByScope({ owner, repository });
      }
      if (action !== "deleted" && isDatabaseConnected()) {
        await enqueueJob("sync", `webhook:repo:${owner.toLowerCase()}/${repository.toLowerCase()}:${delivery || Date.now()}`, {
          kind: "repository",
          owner,
          repository,
          branch: repoObj.default_branch || "",
        }).catch(() => null);
      }
      return response.json({ ok: true, event, action, owner, repository });
    }

    if ((event === "create" || event === "delete") && owner && repository) {
      await invalidateCacheByScope({ owner, repository, resourceTypes: ["branches", "repo"] });
      return response.json({ ok: true, event, owner, repository });
    }

    if (owner && repository) {
      await invalidateCacheByScope({ owner, repository, resourceTypes: ["repo"] });
      return response.json({ ok: true, event, owner, repository });
    }

    return response.json({ ok: true, event: event || "ignored" });
  } catch (error) {
    console.error("GitHub webhook handling failed:", error.message);
    return response.status(500).json({ message: "Webhook processing failed." });
  }
}

module.exports = { handleGitHubWebhook, verifyWebhookSignature };
