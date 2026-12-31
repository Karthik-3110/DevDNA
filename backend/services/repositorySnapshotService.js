const crypto = require("crypto");
const { Readable } = require("stream");
const { finished } = require("stream/promises");
const mongoose = require("mongoose");
const RepositorySnapshot = require("../models/RepositorySnapshot");
const { isDatabaseConnected } = require("../config/db");
const { githubRequest, invalidateCacheByScope, classifySyncError } = require("./githubService");
const { enqueueJob } = require("./backgroundJobService");
const { isAnalyzable, languageFor,priority } = require("../utils/architecture/fileClassifier");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const { planSnapshotFiles, isCompareComplete, summarizeCompare } = require("../utils/snapshotPlanner");
const { logTiming } = require("../utils/timing");
const {
  BRANCH_LOCK_MS,
  MAX_COMPARE_FILES,
} = require("../config/sync");

const MAX_FILES = Number(process.env.SNAPSHOT_MAX_FILES || 300);
const MAX_FILE_BYTES = Number(process.env.SNAPSHOT_MAX_FILE_BYTES || 256 * 1024);
const MAX_TOTAL_BYTES = Number(process.env.SNAPSHOT_MAX_TOTAL_BYTES || 20 * 1024 * 1024);
const EXCLUDED = /(^|\/)(node_modules|dist|build|coverage|\.git|vendor|generated|__pycache__)(\/|$)|\.(min\.js|map|png|jpe?g|gif|webp|svg|pdf|zip|gz|woff2?|ttf|exe|dll|so|bin)$/i;
const FETCH_CONCURRENCY = 10;

function bucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "repositorySource" });
}
function keyFor(owner, repository, branch, sha) {
  return `snapshot:${String(owner).toLowerCase()}/${String(repository).toLowerCase()}@${String(branch).toLowerCase()}:${sha}`;
}
function safeTreePath(value) {
  const path = String(value || "");
  return Boolean(path) && path.length <= 1024 && !path.startsWith("/") && !path.includes("\\") && !path.split("/").some((part) => !part || part === "." || part === "..");
}
function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function identityQuery(owner, repository, branch) {
  const query = {
    owner: { $regex: new RegExp(`^${escapeRegExp(owner)}$`, "i") },
    repository: { $regex: new RegExp(`^${escapeRegExp(repository)}$`, "i") },
  };
  if (branch) query.branch = branch;
  return query;
}

async function resolveCommit(owner, repository, branch) {
  try {
    const ref = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/git/ref/heads/${encodeURIComponent(branch)}`,
      {},
      { priority: "interactive" },
    );
    if (ref?.object?.sha) return ref.object.sha;
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  // Fallback to branches endpoint in case branch name is a tag, complex ref, or HEAD.
  const branchData = await githubRequest(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/branches/${encodeURIComponent(branch)}`,
    {},
    { priority: "interactive" },
  );
  return branchData?.commit?.sha || "";
}

async function getActiveSnapshot(owner, repository, branch, projection = null) {
  if (!isDatabaseConnected()) return null;
  const stateService = require("./repositorySyncStateService");
  const state = await stateService.getSyncState(owner, repository, branch).catch(() => null);
  if (state?.activeSnapshotId) {
    const active = await RepositorySnapshot.findOne({ _id: state.activeSnapshotId, status: "ready" }, projection).lean();
    if (active) return active;
  }
  return RepositorySnapshot.findOne({ ...identityQuery(owner, repository, branch), status: "ready" }, projection)
    .sort({ syncedAt: -1, createdAt: -1 })
    .lean();
}

async function getSnapshotStatus(owner, repository, branch, commitSha = "") {
  if (!isDatabaseConnected()) return null;
  const query = identityQuery(owner, repository, branch);
  if (commitSha) {
    return RepositorySnapshot.findOne({ ...query, commitSha },"-files").sort({ syncedAt: -1 }).lean();
  }
  const active = await getActiveSnapshot(owner, repository, branch, "-files");
  if (active) return active;
  return RepositorySnapshot.findOne(query,"-files").sort({ status: -1, syncedAt: -1, createdAt: -1 }).lean();
}

async function queueSnapshot(owner, repository, branch, knownCommit = "", options = {}) {
  if (!isDatabaseConnected()) {
    throw Object.assign(new Error("Persistent snapshot storage is unavailable."), { status: 503 });
  }
  const cleanOwner = String(owner || "").trim();
  const cleanRepo = String(repository || "").trim();
  const cleanBranch = String(branch || "").trim();
  if (!cleanOwner || !cleanRepo || !cleanBranch) {
    throw Object.assign(new Error("Repository owner, name and branch are required."), { status: 400 });
  }

  let sha = knownCommit && /^[a-f0-9]{7,64}$/i.test(knownCommit) ? knownCommit : "";
  if (!sha) sha = await resolveCommit(cleanOwner, cleanRepo, cleanBranch);
  if (!/^[a-f0-9]{7,64}$/i.test(sha)) {
    throw Object.assign(new Error("Could not resolve the branch commit."), { status: 502 });
  }

  const existing = await RepositorySnapshot.findOne({
    ...identityQuery(cleanOwner, cleanRepo, cleanBranch),
    commitSha: sha,
  }).lean();

  if (existing?.status === "ready") return { ...existing, reused: true };

  let snapshot = existing;
  if (!existing) {
    snapshot = await RepositorySnapshot.findOneAndUpdate(
      { owner: cleanOwner, repository: cleanRepo, branch: cleanBranch, commitSha: sha },
      { $setOnInsert: { status: "queued", files: [], baseCommitSha: options.baseCommitSha || "" }, $set: { error: "" } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    ).lean();
  } else if (existing.status !== "syncing") {
    snapshot = await RepositorySnapshot.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          status: "queued",
          error: "",
          baseCommitSha: options.baseCommitSha || existing.baseCommitSha || "",
        },
      },
      { returnDocument: "after" },
    ).lean();
  }

  mongoWriteLog("repositorysnapshots", "queued", {
    owner: cleanOwner,
    repository: cleanRepo,
    branch: cleanBranch,
    commit: sha.slice(0, 12),
  });

  await enqueueJob(
    "snapshot",
    keyFor(cleanOwner, cleanRepo, cleanBranch, sha),
    {
      owner: snapshot?.owner || cleanOwner,
      repository: snapshot?.repository || cleanRepo,
      branch: snapshot?.branch || cleanBranch,
      commitSha: sha,
      baseCommitSha: options.baseCommitSha || "",
      reason: options.reason || "queue",
    },
    // A snapshot that was reset to "queued" must re-arm a previously completed
    // or exhausted durable job for the same commit.
    { rearmCompleted: true, rearmFailed: true },
  );
  return snapshot || existing;
}

async function putFile(name, content, metadata) {
  const upload = bucket().openUploadStream(name, { metadata });
  await finished(Readable.from(content).pipe(upload));
  return upload.id;
}

async function fetchBlob(owner, repository, sha) {
  const blob = await githubRequest(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/git/blobs/${encodeURIComponent(sha)}`,
    {},
    { priority: "background" },
  );
  if (blob.encoding !== "base64" || !blob.content) return null;
  const content = Buffer.from(blob.content, "base64");
  if (content.length > MAX_FILE_BYTES || content.includes(0)) return null;
  if (content.subarray(0, 64).toString("utf8").startsWith("version https://git-lfs.github.com/spec/v1")) return null;
  return content;
}

function isTransient(error) {
  if (!error) return false;
  if (error.permanent) return false;
  if (error.status === 401) return false;
  if (error.status === 403 && !error.rateLimited) return false;
  if (error.status === 404) return false;
  return true;
}

function failureStatus(error) {
  return classifySyncError(error).status;
}

async function createSnapshot({ owner, repository, branch, commitSha, baseCommitSha = "" }) {
  const stateService = require("./repositorySyncStateService");
  const holder = `snapshot:${process.pid}:${crypto.randomUUID()}`;
  const lock = await stateService.acquireBranchLock(owner, repository, branch, holder).catch(() => null);
  if (!lock) {
    return {
      // Short deferral: the synchronization job releases the branch lock
      // shortly after queueing the snapshot. Re-deferring is safe (the job
      // worker does not consume an attempt), so keep the wait brief rather
      // than parking the snapshot for seconds behind an almost-done sync.
      deferredUntil: new Date(Date.now() + Math.min(250, BRANCH_LOCK_MS / 4)),
      deferredReason: "Another worker is synchronizing this branch.",
    };
  }

  let snapshotId = null;
  const startedAt = Date.now();
  try {
    await RepositorySnapshot.updateOne(
      { ...identityQuery(owner, repository, branch), commitSha },
      { $set: { status: "syncing", error: "" } },
    );
    const current = await RepositorySnapshot.findOne({
      ...identityQuery(owner, repository, branch),
      commitSha,
    }).lean();
    snapshotId = current?._id || null;

    const previous =
      (await getActiveSnapshot(owner, repository, branch)) ||
      (await RepositorySnapshot.findOne({
        ...identityQuery(owner, repository, branch),
        status: "ready",
        commitSha: { $ne: commitSha },
      })
        .sort({ syncedAt: -1, createdAt: -1 })
        .lean());

    const base = baseCommitSha || previous?.commitSha || "";

    await stateService
      .setSyncProgress(owner, repository, branch, { stage: "fetching tree", current: 0, total: 0 })
      .catch(() => null);

    // Tree and compare are independent requests; run them concurrently.
    // Compare is used for an audit summary and to detect comparisons that are
    // too large/diverged. The recursive tree at commitSha remains the
    // authoritative file list, so a compare response is never trusted as the
    // complete source of truth.
    const fetchStartedAt = Date.now();
    const [tree, compare] = await Promise.all([
      githubRequest(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/git/trees/${encodeURIComponent(commitSha)}`,
        { recursive: 1 },
        { priority: "background" },
      ),
      base && base !== commitSha
        ? githubRequest(
            `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/compare/${encodeURIComponent(base)}...${encodeURIComponent(commitSha)}`,
            {},
            { priority: "background", allowStaleOnFailure: true },
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    logTiming("snapshot-tree-compare", fetchStartedAt, {
      repo: `${owner}/${repository}`,
      entries: Array.isArray(tree.tree) ? tree.tree.length : 0,
    });
    const compareSummary = compare ? summarizeCompare(compare) : null;
    const compareComplete = Boolean(compare && isCompareComplete(compare, MAX_COMPARE_FILES));

    const treeEntries = Array.isArray(tree.tree) ? tree.tree : [];
    const plan = planSnapshotFiles({
      treeEntries,
      previousFiles: previous?.files || [],
      isCandidate: (file) =>
        file.type === "blob" &&
        safeTreePath(file.path) &&
        Number(file.size || 0) <= MAX_FILE_BYTES &&
        !EXCLUDED.test(file.path) &&
        isAnalyzable(file),
    });

    const reuseByPath = new Map(plan.reuse.map((item) => [item.path, item]));
    const planned = [];
    let estimatedBytes = 0;
    plan.candidates.sort((a,b)=>priority(b.path)-priority(a.path))
    let omittedForBudget = treeEntries.filter(file=>file.type==="blob"&&Number(file.size)>MAX_FILE_BYTES&&!EXCLUDED.test(file.path)&&isAnalyzable(file)).length;
    for (const entry of plan.candidates) {
      if (planned.length >= MAX_FILES) {
        omittedForBudget += 1;
        continue;
      }
      const reuse = reuseByPath.get(entry.path);
      const size = Number(entry.size || reuse?.size || 0);
      if (estimatedBytes + size > MAX_TOTAL_BYTES) {
        omittedForBudget += 1;
        continue;
      }
      planned.push({ entry, reuse, size });
      estimatedBytes += size;
    }

    const downloadStartedAt = Date.now();
    await stateService
      .setSyncProgress(owner, repository, branch, { stage: "downloading files", current: 0, total: planned.length })
      .catch(() => null);

    const files = new Array(planned.length);
    let totalBytes = 0;
    let excludedByPolicy = 0;
    for (let offset = 0; offset < planned.length; offset += FETCH_CONCURRENCY) {
      const batch = planned.slice(offset, offset + FETCH_CONCURRENCY);
      const results = await Promise.all(
        batch.map(async ({ entry, reuse, size }) => {
          if (reuse?.storageId) {
            return {
              path: entry.path,
              sha: entry.sha,
              size: Number(reuse.size || size || 0),
              language: languageFor(entry.path),
              storageId: reuse.storageId,
            };
          }
          // Content-level exclusions (binary/LFS/oversized) are safe to omit;
          // transport and rate-limit failures propagate and fail the job so the
          // previous valid snapshot stays active.
          const content = await fetchBlob(owner, repository, entry.sha);
          if (!content) return null;
          const storageId = await putFile(
            `${owner}/${repository}/${commitSha}/${entry.path}`,
            content,
            { owner, repository, branch, commitSha, path: entry.path, sha: entry.sha },
          );
          return {
            path: entry.path,
            sha: entry.sha,
            size: content.length,
            language: languageFor(entry.path),
            storageId,
          };
        }),
      );
      for (let index = 0; index < results.length; index += 1) {
        const result = results[index];
        if (!result) {
          excludedByPolicy += 1;
          continue;
        }
        files[offset + index] = result;
        totalBytes += result.size;
      }
      await stateService
        .setSyncProgress(owner, repository, branch, {
          stage: "downloading files",
          current: Math.min(planned.length, offset + batch.length),
          total: planned.length,
        })
        .catch(() => null);
    }
    logTiming("snapshot-downloads", downloadStartedAt, {
      repo: `${owner}/${repository}`,
      files: planned.length,
      fetched: plan.counts.fetched,
      reused: plan.counts.reused,
    });
    await stateService
      .setSyncProgress(owner, repository, branch, { stage: "validating snapshot", current: planned.length, total: planned.length })
      .catch(() => null);

    const finalFiles = files.filter(Boolean);
    const changeSummary = {
      baseCommitSha: base,
      added: plan.counts.added,
      modified: plan.counts.modified,
      deleted: plan.counts.deleted,
      renamed: plan.counts.renamed,
      reused: plan.counts.reused,
      fetched: plan.counts.fetched,
      excludedByPolicy,
      compare: compareSummary,
      // A truncated or incomplete compare is reported explicitly; the file
      // list was still rebuilt from the authoritative full tree.
      compareComplete,
      truncated: Boolean(tree.truncated) || omittedForBudget > 0,
      omittedForBudget,
    };

    const publishedSnapshot = await RepositorySnapshot.findOneAndUpdate(
      {
        ...identityQuery(owner, repository, branch),
        commitSha,
        status: { $in: ["syncing", "queued"] },
      },
      {
        $set: {
          status: "ready",
          files: finalFiles,
          fileCount: finalFiles.length,
          totalBytes,
          truncated: Boolean(tree.truncated) || omittedForBudget > 0,
          baseCommitSha: base,
          changeSummary,
          syncedAt: new Date(),
          error: "",
        },
      },
      { returnDocument: "after" },
    ).lean();

    if (!publishedSnapshot) {
      mongoWriteLog("repositorysnapshots", "aborted", { owner, repository, branch, commit: commitSha.slice(0, 12) });
      return { status: "aborted", reason: "snapshot-state-changed" };
    }

    mongoWriteLog("repositorysnapshots", "saved", {
      owner,
      repository,
      branch,
      commit: commitSha.slice(0, 12),
      files: finalFiles.length,
      bytes: totalBytes,
      reused: plan.counts.reused,
      fetched: plan.counts.fetched,
    });

    // Publish the new snapshot as the active branch version only when it still
    // matches the newest commit observed for that branch.
    const publish = await stateService.markSnapshotPublished(owner, repository, branch, commitSha, {
      snapshotId: publishedSnapshot._id,
      changeSummary,
    });
    if (!publish.published) {
      mongoWriteLog("repositorysnapshots", "not-published", {
        owner,
        repository,
        branch,
        commit: commitSha.slice(0, 12),
        reason: publish.reason,
      });
      return { status: "ready", published: false, reason: publish.reason, files: finalFiles };
    }

    await invalidateCacheByScope({
      owner,
      repository,
      branch,
      resourceTypes: ["contents", "commits", "derived"],
    });

    logTiming("snapshot-publish", startedAt, { repo: `${owner}/${repository}`, branch });

    // Architecture regeneration (which may call Gemini) runs as its own
    // durable background job after publish, never inline on the snapshot
    // job's critical path. Cache keys include the commit SHA, so analysis is
    // only regenerated for the new revision; unchanged commits reuse cache.
    try {
      await enqueueJob("architecture", `architecture:${owner.toLowerCase()}/${repository.toLowerCase()}@${branch}:${commitSha}`, {
        owner,
        repository,
        branch,
        commitSha,
      });
    } catch (architectureError) {
      console.warn("Architecture warm-up queue failed:", architectureError.message);
    }

    return { status: "ready", published: true, files: finalFiles, changeSummary };
  } catch (error) {
    const message = String(error.message || error).slice(0, 500);
    await RepositorySnapshot.updateOne(
      { ...identityQuery(owner, repository, branch), commitSha },
      { $set: { status: "failed", error: message } },
    ).catch(() => null);
    await stateService
      .markSyncFailed(owner, repository, branch, error)
      .catch(() => null);
    mongoWriteLog("repositorysnapshots", "failed", { owner, repository, branch, commit: commitSha.slice(0, 12) });
    if (!isTransient(error) || classifySyncError(error).permanent) error.permanent = true;
    throw error;
  } finally {
    logTiming("snapshot-total", startedAt, { repo: `${owner}/${repository}`, branch });
    await stateService.releaseBranchLock(owner, repository, branch, holder).catch(() => null);
  }
}

async function readSnapshotFiles(owner, repository, branch, commitSha = "") {
  const query = { ...identityQuery(owner, repository, branch), status: "ready" };
  if (commitSha) query.commitSha = commitSha;

  let snapshot;
  if (commitSha) {
    snapshot = await RepositorySnapshot.findOne(query).sort({ syncedAt: -1 }).lean();
  } else {
    snapshot = (await getActiveSnapshot(owner, repository, branch)) || (await RepositorySnapshot.findOne(query).sort({ syncedAt: -1 }).lean());
  }
  if (!snapshot) return { snapshot: null, files: [] };
  const store = bucket();

  const filesList = snapshot.files || [];
  const files=[]
  // Leave database connections available for interactive API requests.
  for(let i=0;i<filesList.length;i+=8){
    const batch=await Promise.all(filesList.slice(i,i+8).map(async (file) => {
      try {
        const chunks = [];
        await finished(store.openDownloadStream(file.storageId).on("data", (chunk) => chunks.push(chunk)));
        return { path: file.path, sha: file.sha, size: file.size, content: Buffer.concat(chunks).toString("utf8") };
      } catch {
        return null;
      }
    }),
  );

    files.push(...batch)
  }
  return { snapshot, files: files.filter(Boolean) };
}

module.exports = {
  queueSnapshot,
  getSnapshotStatus,
  getActiveSnapshot,
  createSnapshot,
  readSnapshotFiles,
  resolveCommit,
};
