const BackgroundJob = require("../models/BackgroundJob");
const { isDatabaseConnected } = require("../config/db");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");

const LOCK_MS = 5 * 60_000;
const POLL_MS = Number(process.env.GITHUB_SYNC_POLL_MS || 15 * 60_000);
let timer;
let pollTimer;
let running = false;

async function enqueueJob(type, key, payload) {
  if (!isDatabaseConnected()) throw Object.assign(new Error("Persistent job storage is unavailable."), { status: 503 });
  // A repeated HTTP request must not turn an active or completed durable job
  // back into queued work. Failed jobs are the only jobs that may be retried
  // by a later explicit snapshot request.
  await BackgroundJob.updateOne(
    { key, status: "failed" },
    { $set: { type, payload, status: "queued", runAfter: new Date(), lockedUntil: null, error: "" } },
  );
  const job = await BackgroundJob.findOneAndUpdate(
    { key },
    { $setOnInsert: { key, type, payload, status: "queued", attempts: 0, runAfter: new Date(), lockedUntil: null, error: "" } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  mongoWriteLog("backgroundjobs", "queued", { type, key });
  void processJobs();
  return job;
}

async function claimJob() {
  const now = new Date();
  return BackgroundJob.findOneAndUpdate(
    {
      $or: [
        { status: "queued", runAfter: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
        // If a Render process restarts mid-job, its lock eventually expires
        // and another worker can safely resume the persistent queue.
        { status: "running", lockedUntil: { $lte: now } },
      ],
    },
    { $set: { status: "running", lockedUntil: new Date(Date.now() + LOCK_MS) }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, new: true },
  );
}

async function runJob(job) {
  // Lazy imports prevent a service initialization cycle.
  if (job.type === "snapshot") return require("./repositorySnapshotService").createSnapshot(job.payload);
  if (job.type === "architecture") return require("../utils/architecture/repositoryScanner").scanRepository(job.payload.owner, job.payload.repository, job.payload.branch, { commitSha: job.payload.commitSha });
  if (job.type === "index") return require("./repositoryRagService").indexRepository(job.payload.owner, job.payload.repository, job.payload.branch, false, job.payload.commitSha);
  if (job.type === "sync") {
    const sync = require("./githubSyncService");
    if (job.payload?.kind === "user") return sync.syncUserProfile(job.payload.username, { priority: "background" });
    return sync.syncRepository(job.payload.owner, job.payload.repository, job.payload.branch || "", { priority: "background" });
  }
  throw new Error(`Unknown background job type: ${job.type}`);
}

async function processJobs() {
  if (running || !isDatabaseConnected()) return;
  running = true;
  try {
    let job;
    while ((job = await claimJob())) {
      try {
        await runJob(job);
        await BackgroundJob.updateOne({ _id: job._id }, { $set: { status: "complete", lockedUntil: null, error: "" } });
        mongoWriteLog("backgroundjobs", "completed", { type: job.type, key: job.key });
      } catch (error) {
        const retry = job.attempts < 3;
        const resetAt = Number(error.rateLimitReset || 0) * 1000;
        const delay = resetAt > Date.now() ? resetAt - Date.now() + 1_000 : Math.min(15 * 60_000, 60_000 * (2 ** job.attempts));
        await BackgroundJob.updateOne({ _id: job._id }, { $set: { status: retry ? "queued" : "failed", lockedUntil: null, runAfter: new Date(Date.now() + delay), error: String(error.message || error).slice(0, 500) } });
        mongoWriteLog("backgroundjobs", retry ? "retry-scheduled" : "failed", { type: job.type, key: job.key });
      }
    }
  } finally { running = false; }
}

function startBackgroundWorker() {
  if (!timer) {
    timer = setInterval(() => void processJobs(), 10_000);
    timer.unref();
    void processJobs();
  }
  if (!pollTimer) {
    pollTimer = setInterval(() => {
      void require("./githubSyncService").pollStaleEntities().catch(() => null);
    }, POLL_MS);
    pollTimer.unref();
  }
}
module.exports = { enqueueJob, processJobs, startBackgroundWorker };
