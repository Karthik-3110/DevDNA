const BackgroundJob = require("../models/BackgroundJob");
const { isDatabaseConnected } = require("../config/db");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const {
  JOB_LOCK_MS,
  SCHEDULER_POLL_MS,
  MAX_SYNC_ATTEMPTS,
} = require("../config/sync");

let timer;
let pollTimer;
// Bounded worker parallelism: two claim loops per process so one slow
// snapshot job cannot head-of-line block an unrelated repository's sync.
// Duplicate execution is still prevented by unique job keys, atomic claims,
// and per-branch leases; GitHub request concurrency is capped downstream.
const MAX_WORKERS = 2;
let activeWorkers = 0;

async function enqueueJob(type, key, payload, options = {}) {
  if (!isDatabaseConnected()) {
    throw Object.assign(new Error("Persistent job storage is unavailable."), { status: 503 });
  }
  const now = new Date();
  const runAfter = options.runAfter ? new Date(options.runAfter) : now;

  // A completed durable job keeps its unique key forever. A new synchronization
  // cycle must explicitly re-arm it; repeated requests in the same cycle must
  // not create duplicate work or reset a running job.
  if (options.rearmCompleted) {
    await BackgroundJob.updateOne(
      { key, status: "complete" },
      {
        $set: {
          type,
          payload,
          status: "queued",
          runAfter,
          lockedUntil: null,
          error: "",
          attempts: 0,
        },
      },
    );
  }

  // An explicit refresh may retry a failed job with a fresh attempt budget.
  // Automatic retries go through the failure path below instead.
  await BackgroundJob.updateOne(
    { key, status: "failed" },
    {
      $set: {
        type,
        payload,
        status: "queued",
        runAfter,
        lockedUntil: null,
        error: "",
        ...(options.rearmFailed ? { attempts: 0 } : {}),
      },
    },
  );

  const job = await BackgroundJob.findOneAndUpdate(
    { key },
    {
      $setOnInsert: {
        key,
        type,
        payload,
        status: "queued",
        attempts: 0,
        runAfter,
        lockedUntil: null,
        error: "",
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  mongoWriteLog("backgroundjobs", "queued", { type, key });
  void processJobs();
  return job;
}

async function getJobByKey(key) {
  if (!isDatabaseConnected()) return null;
  return BackgroundJob.findOne({ key }).lean();
}

async function claimJob() {
  const now = new Date();
  return BackgroundJob.findOneAndUpdate(
    {
      $or: [
        // Queued jobs are only claimable once their runAfter has passed; this
        // is what makes deferrals and retry backoff actually wait.
        { status: "queued", runAfter: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
        // If a Render process restarts mid-job, its lease eventually expires and
        // another worker can safely resume the persistent queue.
        { status: "running", lockedUntil: { $lte: now } },
      ],
    },
    { $set: { status: "running", lockedUntil: new Date(Date.now() + JOB_LOCK_MS) }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, new: true },
  );
}

async function runJob(job) {
  // Lazy imports prevent a service initialization cycle.
  if (job.type === "snapshot") return require("./repositorySnapshotService").createSnapshot(job.payload);
  if (job.type === "architecture") {
    return require("../utils/architecture/repositoryScanner").scanRepository(
      job.payload.owner,
      job.payload.repository,
      job.payload.branch,
      { commitSha: job.payload.commitSha },
    );
  }
  if (job.type === "index") {
    return require("./repositoryRagService").indexRepository(
      job.payload.owner,
      job.payload.repository,
      job.payload.branch,
      false,
      job.payload.commitSha,
    );
  }
  if (job.type === "sync") {
    const sync = require("./githubSyncService");
    if (job.payload?.kind === "user") return sync.syncUserProfile(job.payload.username, { priority: "background" });
    return sync.syncRepository(job.payload.owner, job.payload.repository, job.payload.branch || "", {
      priority: "background",
      reason: job.payload.reason || "background",
      baseCommitSha: job.payload.baseCommitSha || "",
      force: Boolean(job.payload.force),
    });
  }
  throw new Error(`Unknown background job type: ${job.type}`);
}

// Bounded exponential backoff with jitter. `Retry-After` and GitHub's
// X-RateLimit-Reset take precedence; permanent failures are never retried.
function computeRetryDelay(attempts, error, now = Date.now()) {
  if (error?.permanent) return null;
  const retryAfterMs = Math.max(0, Number(error?.retryAfter || 0) * 1000);
  const resetAt = Number(error?.rateLimitReset || 0) * 1000;
  if (retryAfterMs > 0) return retryAfterMs + 1_000;
  if (resetAt > now) return resetAt - now + 1_000;
  const base = Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
  const jitter = Math.floor(Math.random() * base * 0.25);
  return base + jitter;
}

async function processJobs() {
  if (activeWorkers >= MAX_WORKERS || !isDatabaseConnected()) return;
  activeWorkers += 1;
  const { logTiming } = require("../utils/timing");
  try {
    let job;
    while ((job = await claimJob())) {
      const jobStartedAt = Date.now();
      try {
        const result = await runJob(job);
        if (result?.deferredUntil) {
          // Another worker owns the branch lease. Put the durable job back
          // without consuming an attempt.
          await BackgroundJob.updateOne(
            { _id: job._id },
            {
              $set: {
                status: "queued",
                lockedUntil: null,
                runAfter: new Date(result.deferredUntil),
                error: String(result.deferredReason || "Branch is locked by another worker.").slice(0, 500),
              },
              $inc: { attempts: -1 },
            },
          );
          mongoWriteLog("backgroundjobs", "deferred", { type: job.type, key: job.key });
          // Wake a worker promptly when the deferral expires instead of
          // waiting for the next 10s ticker pass.
          const wakeDelay = Math.max(0, new Date(result.deferredUntil).getTime() - Date.now());
          const wake = setTimeout(() => void processJobs(), wakeDelay);
          wake.unref();
          continue;
        }
        await BackgroundJob.updateOne(
          { _id: job._id },
          { $set: { status: "complete", lockedUntil: null, error: "" } },
        );
        mongoWriteLog("backgroundjobs", "completed", { type: job.type, key: job.key });
        logTiming(`job-${job.type}`, jobStartedAt, { key: job.key });
      } catch (error) {
        const delay = computeRetryDelay(job.attempts, error);
        const retry = delay !== null && job.attempts < MAX_SYNC_ATTEMPTS;
        await BackgroundJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: retry ? "queued" : "failed",
              lockedUntil: null,
              runAfter: new Date(Date.now() + (retry ? delay : 24 * 60 * 60_000)),
              error: String(error.message || error).slice(0, 500),
            },
          },
        );
        mongoWriteLog("backgroundjobs", retry ? "retry-scheduled" : "failed", {
          type: job.type,
          key: job.key,
          permanent: Boolean(error.permanent),
        });
        logTiming(`job-${job.type}-failed`, jobStartedAt, { key: job.key });
      }
    }
  } finally {
    activeWorkers -= 1;
  }
}

function startBackgroundWorker() {
  if (!timer) {
    timer = setInterval(() => void processJobs(), 10_000);
    timer.unref();
    void processJobs();

    // Recover jobs that were pending when the process restarted, and start the
    // durable scheduler without waiting a full poll interval.
    const kickoff = setTimeout(() => {
      void require("./githubSyncService").pollStaleEntities().catch(() => null);
    }, 5_000);
    kickoff.unref();
  }
  if (!pollTimer) {
    pollTimer = setInterval(() => {
      void require("./githubSyncService").pollStaleEntities().catch(() => null);
    }, SCHEDULER_POLL_MS);
    pollTimer.unref();
  }
}

module.exports = {
  enqueueJob,
  getJobByKey,
  processJobs,
  startBackgroundWorker,
  computeRetryDelay,
};
