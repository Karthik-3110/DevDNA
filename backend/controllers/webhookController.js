const crypto = require("crypto");
const { isDatabaseConnected } = require("../config/db");
const WebhookDelivery = require("../models/WebhookDelivery");
const { invalidateCacheByScope } = require("../services/githubService");
const { handleRepositoryRename, scheduleRepositorySync } = require("../services/githubSyncService");
const {
  markRepositoryUnavailable,
  removeBranchState,
} = require("../services/repositorySyncStateService");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true;
  if (!signatureHeader || !rawBody) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const sigBuf = Buffer.from(String(signatureHeader));
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

async function claimDelivery(deliveryId, meta = {}) {
  if (!deliveryId || !isDatabaseConnected()) return { duplicate: false, persisted: false };
  try {
    await WebhookDelivery.create({ deliveryId, ...meta });
    return { duplicate: false, persisted: true };
  } catch (error) {
    if (error?.code === 11000) return { duplicate: true, persisted: true };
    throw error;
  }
}

function databaseUnavailableResponse(response) {
  return response.status(503).json({ message: "Persistent webhook queue is unavailable." });
}

async function handleGitHubWebhook(request, response) {
  const secret = String(process.env.GITHUB_WEBHOOK_SECRET || "").trim();
  const signature = request.headers["x-hub-signature-256"];

  // A webhook without signature verification would let anyone invalidate cache
  // entries or queue work. Refuse events when no secret is configured.
  if (!secret) {
    return response.status(503).json({ message: "GitHub webhook secret is not configured." });
  }
  if (!verifyWebhookSignature(request.rawBody, signature, secret)) {
    return response.status(401).json({ message: "Invalid webhook signature." });
  }

  const event = String(request.headers["x-github-event"] || "").trim().toLowerCase();
  const delivery = String(request.headers["x-github-delivery"] || "");
  const payload = request.body || {};

  if (!event) return response.status(400).json({ message: "Missing GitHub event type." });

  if (event === "ping") {
    return response.json({ ok: true, event: "ping", delivery });
  }

  const supportedEvents = new Set(["push", "repository", "create", "delete"]);
  if (!supportedEvents.has(event)) {
    return response.json({ ok: true, event, ignored: true });
  }

  const repoObj = payload.repository || {};
  const owner = String(repoObj.owner?.login || repoObj.owner?.name || "");
  const repository = String(repoObj.name || "");
  if (!OWNER_PATTERN.test(owner) || !REPOSITORY_PATTERN.test(repository)) {
    return response.status(400).json({ message: "Invalid repository identity in webhook payload." });
  }

  try {
    // Delivery IDs are durable across restarts; a redelivered event is a
    // no-op even if the original job has already completed.
    const claim = await claimDelivery(delivery, { event, owner, repository });
    if (claim.duplicate) {
      return response.json({ ok: true, event, duplicate: true, delivery });
    }

    if (event === "push") {
      const ref = String(payload.ref || "");
      const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
      const afterSha = String(payload.after || "");
      const deleted = payload.deleted === true || /^0+$/.test(afterSha);
      if (branch.length > 255 || /[\0\\]/.test(branch)) {
        return response.status(400).json({ message: "Invalid branch in webhook payload." });
      }

      await invalidateCacheByScope({
        owner,
        repository,
        branch,
        resourceTypes: ["contents", "commits", "derived", "repository"],
      });

      if (!branch) {
        // Tag or non-branch refs do not affect branch snapshots.
        return response.json({ ok: true, event, owner, repository, ignored: true, reason: "not-a-branch" });
      }

      if (deleted) {
        await removeBranchState(owner, repository, branch).catch(() => null);
        return response.json({ ok: true, event, owner, repository, branch, deleted: true });
      }

      if (!isDatabaseConnected()) {
        if (process.env.NODE_ENV === "production") return databaseUnavailableResponse(response);
        mongoWriteLog("webhooks", "accepted-without-queue", { owner, repository, branch });
        return response.json({ ok: true, event, owner, repository, branch, queued: false, delivery });
      }

      // Never trust the payload as repository content. The durable job performs
      // a verified branch HEAD check and snapshot synchronization.
      const result = await scheduleRepositorySync(owner, repository, branch, {
        reason: "webhook-push",
      });
      return response.json({
        ok: true,
        event,
        owner,
        repository,
        branch,
        delivery,
        queued: result.queued,
        running: result.running,
      });
    }

    if (event === "repository") {
      const action = String(payload.action || "");
      if (action === "renamed" && payload.changes?.repository?.name?.from) {
        const oldName = payload.changes.repository.name.from;
        await handleRepositoryRename(owner, oldName, owner, repository);
      } else {
        await invalidateCacheByScope({ owner, repository });
      }

      if (action === "deleted") {
        await markRepositoryUnavailable(owner, repository, "not_found", "Repository was deleted on GitHub.").catch(() => null);
        return response.json({ ok: true, event, action, owner, repository });
      }

      if (!isDatabaseConnected()) {
        if (process.env.NODE_ENV === "production") return databaseUnavailableResponse(response);
        return response.json({ ok: true, event, action, owner, repository, queued: false });
      }

      const result = await scheduleRepositorySync(owner, repository, repoObj.default_branch || "", {
        reason: `webhook-repository-${action || "updated"}`,
      });
      return response.json({ ok: true, event, action, owner, repository, queued: result.queued, running: result.running });
    }

    if (event === "create" || event === "delete") {
      const refType = String(payload.ref_type || "");
      const branch = String(payload.ref || "");
      await invalidateCacheByScope({ owner, repository, resourceTypes: ["branches", "repository"] });
      if (event === "delete" && refType === "branch" && branch) {
        await removeBranchState(owner, repository, branch).catch(() => null);
        await invalidateCacheByScope({ owner, repository, branch, resourceTypes: ["contents", "commits", "derived"] });
      }
      return response.json({ ok: true, event, owner, repository, branch, refType });
    }

    return response.json({ ok: true, event, owner, repository, ignored: true });
  } catch (error) {
    console.error("GitHub webhook handling failed:", error.message);
    return response.status(error.status || 500).json({ message: "Webhook processing failed." });
  }
}

module.exports = { handleGitHubWebhook, verifyWebhookSignature };
