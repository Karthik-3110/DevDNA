// Centralized repository synchronization configuration.
//
// Every value has a safe default so the application runs without extra
// environment variables. Values are read from the environment once at startup.
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function positiveNumber(rawValue, fallback) {
  const value = Number(rawValue);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function hourOfDay(rawValue, fallback) {
  const value = Number(rawValue);
  return Number.isInteger(value) && value >= 0 && value <= 23 ? value : fallback;
}

function backoffFactor(rawValue, fallback) {
  const value = Number(rawValue);
  return Number.isFinite(value) && value > 1 ? value : fallback;
}

function nonNegativeNumber(rawValue, fallback) {
  const value = Number(rawValue);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

const syncIntervalHours = positiveNumber(process.env.REPO_SYNC_INTERVAL_HOURS, 24);
const activeWindowDays = positiveNumber(process.env.REPO_ACTIVE_WINDOW_DAYS, 30);
const openCheckMinutes = positiveNumber(process.env.REPO_OPEN_CHECK_MINUTES, 15);

module.exports = {
  // Target full synchronization interval for a tracked branch.
  SYNC_INTERVAL_MS: syncIntervalHours * HOUR_MS,
  // Repositories that have not been opened within this window are not
  // synchronized by the daily scheduler. Configurable policy window.
  ACTIVE_WINDOW_MS: activeWindowDays * DAY_MS,
  // Minimum interval between lightweight branch HEAD checks triggered by a
  // repository page being opened.
  OPEN_CHECK_MIN_INTERVAL_MS: openCheckMinutes * MINUTE_MS,
  // How often the durable scheduler scans for due repositories. This is not
  // the synchronization interval; it only controls how often work is queued.
  // Hourly is far more frequent than the 24h sync interval it feeds, and due
  // work is discovered within one poll either way (nextSyncAt is advanced on
  // enqueue, so extra polls never re-queue the same cycle).
  SCHEDULER_POLL_MS: positiveNumber(process.env.GITHUB_SYNC_POLL_MS, 60 * MINUTE_MS),
  // Adaptive idle backoff for the durable job claim loop. After activity the
  // loop polls at the minimum delay; while claimJob keeps returning nothing
  // the delay grows by the backoff factor (with jitter, applied in
  // backgroundJobService) up to the maximum, then stays there. Enqueueing a
  // job resets the delay to the minimum and kicks a claim immediately.
  JOB_CLAIM_MIN_IDLE_MS: positiveNumber(process.env.BACKGROUND_JOB_POLL_MIN_MS, 10 * 1000),
  JOB_CLAIM_MAX_IDLE_MS: positiveNumber(process.env.BACKGROUND_JOB_POLL_MAX_MS, 5 * MINUTE_MS),
  JOB_CLAIM_BACKOFF_FACTOR: backoffFactor(process.env.BACKGROUND_JOB_POLL_BACKOFF_FACTOR, 1.75),
  // Optional quiet-hours window (UTC hours, [start, end) semantics; start >
  // end wraps past midnight; start === end means empty/disabled). Default
  // OFF. When enabled, only timer-driven background polling pauses inside
  // the window; enqueue-triggered (user-initiated) work still runs at once.
  QUIET_HOURS_ENABLED: process.env.QUIET_HOURS_ENABLED === "true",
  QUIET_HOURS_START_UTC: hourOfDay(process.env.QUIET_HOURS_START_UTC, 0),
  QUIET_HOURS_END_UTC: hourOfDay(process.env.QUIET_HOURS_END_UTC, 6),
  // Lease held by a worker while it processes a durable job.
  JOB_LOCK_MS: positiveNumber(process.env.SYNC_JOB_LOCK_MS, 5 * MINUTE_MS),
  // Lease held while one worker mutates a repository branch snapshot.
  BRANCH_LOCK_MS: positiveNumber(process.env.SYNC_BRANCH_LOCK_MS, 10 * MINUTE_MS),
  // Maximum attempts for temporary synchronization failures.
  MAX_SYNC_ATTEMPTS: positiveNumber(process.env.SYNC_MAX_ATTEMPTS, 4),
  // Batch size for the scheduler and stale profile polling.
  SCHEDULER_BATCH_SIZE: positiveNumber(process.env.SYNC_SCHEDULER_BATCH, 5),
  // Do not rewrite lastAccessedAt on every read; hourly granularity is enough
  // for the 30-day active window policy.
  ACCESS_TOUCH_INTERVAL_MS: HOUR_MS,
  // Number of source files whose blob content is reused from a previous
  // snapshot when a branch advances. Full resyncs remain bounded by the
  // snapshot limits in repositorySnapshotService.
  MAX_COMPARE_FILES: 300,
  // Per-resource freshness windows used by the repository page rollup. These
  // mirror the GitHubCache TTLs (metadata 12h, branches 30m); activity reuse
  // the on-open check interval so a recent HEAD/activity check counts current.
  METADATA_FRESH_MS: 12 * HOUR_MS,
  BRANCHES_FRESH_MS: 30 * MINUTE_MS,
  ACTIVITY_FRESH_MS: openCheckMinutes * MINUTE_MS,
  // Background repository-list prefetch triggered by a successful profile load.
  // Freshness covers both the embedded User.repositories array and the paginated
  // GitHubCache entries, so repeated profile searches never re-fetch the list.
  PREFETCH_FRESH_MS: positiveNumber(process.env.PREFETCH_METADATA_FRESH_HOURS, 12) * HOUR_MS,
  // Minimum delay before re-arming an exhausted failed prefetch job.
  PREFETCH_RETRY_COOLDOWN_MS: positiveNumber(process.env.PREFETCH_RETRY_COOLDOWN_HOURS, 6) * HOUR_MS,
  // Bound pagination (100 repos/page) so a huge account cannot monopolize the worker.
  PREFETCH_MAX_PAGES: Math.floor(positiveNumber(process.env.PREFETCH_MAX_PAGES, 20)),
  // Bounded optional default-branch HEAD SHA checks for the most recently pushed
  // public repositories. Zero disables these checks entirely. No source files
  // are ever downloaded during profile prefetch.
  PREFETCH_HEAD_CHECKS: Math.floor(nonNegativeNumber(process.env.PREFETCH_HEAD_CHECKS, 3)),
  PREFETCH_HEAD_CHECK_TTL_MS: positiveNumber(process.env.PREFETCH_HEAD_CHECK_TTL_MINUTES, 30) * MINUTE_MS,
  PREFETCH_TIMEOUT_MS: positiveNumber(process.env.PREFETCH_TIMEOUT_MS, 10_000),
  MAX_CONCURRENT_PREFETCHES: Math.floor(positiveNumber(process.env.MAX_CONCURRENT_PREFETCHES, 2)),
};
