const BackgroundJob = require("../models/BackgroundJob");
const { isDatabaseConnected } = require("../config/db");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");
const {
  JOB_LOCK_MS,
  SCHEDULER_POLL_MS,
  MAX_SYNC_ATTEMPTS,
  JOB_CLAIM_MIN_IDLE_MS,
  JOB_CLAIM_MAX_IDLE_MS,
  JOB_CLAIM_BACKOFF_FACTOR,
  QUIET_HOURS_ENABLED,
  QUIET_HOURS_START_UTC,
  QUIET_HOURS_END_UTC,
} = require("../config/sync");

let timer;
let pollTimer;
let workerStarted = false;
const wakeTimers = new Set();
// Adaptive idle backoff state for the claim loop: the delay to use for the
// next scheduled poll after an idle poll. Grows while the queue is empty,
// resets to the minimum on activity, and never exceeds the configured cap.
const CLAIM_MIN_IDLE_MS = JOB_CLAIM_MIN_IDLE_MS;
const CLAIM_MAX_IDLE_MS = Math.max(CLAIM_MIN_IDLE_MS, JOB_CLAIM_MAX_IDLE_MS);
let idleDelayMs = CLAIM_MIN_IDLE_MS;

function defaultQuietWindow() {
  return {
    enabled: QUIET_HOURS_ENABLED,
    startHour: QUIET_HOURS_START_UTC,
    endHour: QUIET_HOURS_END_UTC,
  };
}

// Pure testable helper: is `now` inside the quiet-hours window (UTC)?
// [start, end) semantics; wraps past midnight when start > end; an empty
// window (start === end) or a disabled flag never matches.
function isInQuietWindow(now = new Date(), window = defaultQuietWindow()) {
  if (!window.enabled || window.startHour === window.endHour) return false;
  const hour = now.getUTCHours();
  return window.startHour < window.endHour
    ? hour >= window.startHour && hour < window.endHour
    : hour >= window.startHour || hour < window.endHour;
}

// Pure testable helper: next idle delay after an empty claim, growing by the
// configured factor with ±10% jitter, capped at the maximum idle delay.
function computeNextIdleDelayMs(currentDelayMs, random = Math.random) {
  const grown = Math.max(CLAIM_MIN_IDLE_MS, Number(currentDelayMs) || CLAIM_MIN_IDLE_MS) * JOB_CLAIM_BACKOFF_FACTOR;
  const jittered = grown * (0.9 + random() * 0.2);
  return Math.min(CLAIM_MAX_IDLE_MS, Math.max(CLAIM_MIN_IDLE_MS, Math.round(jittered)));
}

// Pure testable helper: given a claim poll outcome and the current idle
// delay, decide how long to wait before the next poll and what idle delay
// to carry forward. Activity resets to the minimum; an idle poll waits the
// current delay then backs off; a skipped poll (workers busy, DB down, or
// an error) retries at the minimum without changing the backoff state.
function claimDelayAfterPoll(outcome, currentDelayMs, random = Math.random) {
  if (outcome?.processed > 0) {
    return { delayMs: CLAIM_MIN_IDLE_MS, nextDelayMs: CLAIM_MIN_IDLE_MS };
  }
  if (!outcome?.idle) {
    return { delayMs: CLAIM_MIN_IDLE_MS, nextDelayMs: currentDelayMs };
  }
  const delayMs = Math.min(CLAIM_MAX_IDLE_MS, Math.max(CLAIM_MIN_IDLE_MS, Number(currentDelayMs) || CLAIM_MIN_IDLE_MS));
  return { delayMs, nextDelayMs: computeNextIdleDelayMs(delayMs, random) };
}

function resetIdleBackoff() {
  idleDelayMs = CLAIM_MIN_IDLE_MS;
}

function scheduleClaimPoll(delayMs) {
  if (!workerStarted) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void pollOnce();
  }, delayMs);
  timer.unref();
}

// One claim-loop iteration: run the worker, then schedule the next poll
// according to the adaptive backoff. Timer-driven polling (only) pauses in
// the quiet-hours window; direct processJobs() calls from enqueueJob are
// unaffected, so user-triggered work stays immediate.
async function pollOnce() {
  if (!workerStarted) return;
  let outcome;
  if (isInQuietWindow()) {
    outcome = { processed: 0, idle: true, skipped: "quiet-hours" };
  } else {
    try {
      outcome = await processJobs();
    } catch {
      outcome = { processed: 0, idle: false, skipped: "error" };
    }
  }
  if (!workerStarted) return;
  const { delayMs, nextDelayMs } = claimDelayAfterPoll(outcome, idleDelayMs);
  idleDelayMs = nextDelayMs;
  scheduleClaimPoll(delayMs);
}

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
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();
  mongoWriteLog("backgroundjobs", "queued", { type, key });
  // Activity ends idle backoff: reset the claim delay and re-arm the poll
  // timer at the minimum so follow-up jobs chained shortly after this one
  // are picked up promptly, then claim immediately as before.
  resetIdleBackoff();
  scheduleClaimPoll(CLAIM_MIN_IDLE_MS);
  void processJobs().catch(()=>console.warn("Job processing interrupted. Pending work will be retried."));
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
    { sort: { createdAt: 1 }, returnDocument: "after" },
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
  if (job.type === "prefetch") {
    return require("./repositoryPrefetchService").runUserRepositoryPrefetch(job.payload);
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

// Runs queued jobs until the queue drains. Resolves with an outcome the
// adaptive claim loop uses for backoff: `processed` counts jobs attempted
// (including deferrals), and `idle` is true only when the loop ended on an
// empty claim. Skipped runs (all workers busy, DB disconnected) report
// neither, so the caller retries soon without disturbing the backoff state.
async function processJobs() {
  if (activeWorkers >= MAX_WORKERS || !isDatabaseConnected()) {
    return { processed: 0, idle: false, skipped: true };
  }
  activeWorkers += 1;
  const { logTiming } = require("../utils/timing");
  let processed = 0;
  try {
    let job;
    while ((job = await claimJob())) {
      processed += 1;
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
          // waiting for the next claim poll (which may be backed off).
          const wakeDelay = Math.max(0, new Date(result.deferredUntil).getTime() - Date.now());
          const wake = setTimeout(() => {
            wakeTimers.delete(wake);
            if (workerStarted) void processJobs();
          }, wakeDelay);
          wakeTimers.add(wake);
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
    // The while loop only exits when claimJob() returns nothing: the queue
    // is drained (or was empty to begin with).
    return { processed, idle: true };
  } finally {
    activeWorkers -= 1;
  }
}

function startBackgroundWorker() {
  if (!workerStarted) {
    workerStarted = true;
    resetIdleBackoff();
    // Claim immediately to recover jobs pending at startup, then follow the
    // adaptive idle backoff instead of a fixed interval (see pollOnce).
    void pollOnce();
  }
  if (!pollTimer) {
    pollTimer = setInterval(() => {
      if (isInQuietWindow()) return;
      void require("./githubSyncService").pollStaleEntities().catch(() => null);
    }, SCHEDULER_POLL_MS);
    pollTimer.unref();
  }
}

function stopBackgroundWorker() {
  workerStarted = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  for (const wake of wakeTimers) {
    clearTimeout(wake);
  }
  wakeTimers.clear();
  resetIdleBackoff();
}

module.exports = {
  enqueueJob,
  getJobByKey,
  processJobs,
  startBackgroundWorker,
  stopBackgroundWorker,
  computeRetryDelay,
  computeNextIdleDelayMs,
  claimDelayAfterPoll,
  isInQuietWindow,
};
