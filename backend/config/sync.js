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
  SCHEDULER_POLL_MS: positiveNumber(process.env.GITHUB_SYNC_POLL_MS, 15 * MINUTE_MS),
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
};
