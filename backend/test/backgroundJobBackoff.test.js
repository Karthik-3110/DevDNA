const assert = require("node:assert/strict");
const test = require("node:test");

const {
  JOB_CLAIM_MIN_IDLE_MS,
  JOB_CLAIM_MAX_IDLE_MS,
  JOB_CLAIM_BACKOFF_FACTOR,
} = require("../config/sync");
const {
  computeNextIdleDelayMs,
  claimDelayAfterPoll,
  isInQuietWindow,
  startBackgroundWorker,
  stopBackgroundWorker,
} = require("../services/backgroundJobService");

const NEUTRAL_RANDOM = () => 0.5; // jitter factor exactly 1.0

test("idle claim delay grows by the backoff factor from the minimum", () => {
  assert.equal(
    computeNextIdleDelayMs(JOB_CLAIM_MIN_IDLE_MS, NEUTRAL_RANDOM),
    Math.round(JOB_CLAIM_MIN_IDLE_MS * JOB_CLAIM_BACKOFF_FACTOR),
  );
});

test("idle claim delay is jittered but never exceeds the maximum", () => {
  const low = computeNextIdleDelayMs(JOB_CLAIM_MIN_IDLE_MS, () => 0);
  const high = computeNextIdleDelayMs(JOB_CLAIM_MIN_IDLE_MS, () => 0.999);
  assert.ok(low < JOB_CLAIM_MIN_IDLE_MS * JOB_CLAIM_BACKOFF_FACTOR);
  assert.ok(high > JOB_CLAIM_MIN_IDLE_MS * JOB_CLAIM_BACKOFF_FACTOR);
  assert.equal(computeNextIdleDelayMs(JOB_CLAIM_MAX_IDLE_MS, () => 0.999), JOB_CLAIM_MAX_IDLE_MS);
  assert.equal(computeNextIdleDelayMs(JOB_CLAIM_MAX_IDLE_MS * 4, NEUTRAL_RANDOM), JOB_CLAIM_MAX_IDLE_MS);
});

test("activity resets the claim delay to the minimum (enqueue/drain reset)", () => {
  assert.deepEqual(
    claimDelayAfterPoll({ processed: 3, idle: true }, JOB_CLAIM_MAX_IDLE_MS, NEUTRAL_RANDOM),
    { delayMs: JOB_CLAIM_MIN_IDLE_MS, nextDelayMs: JOB_CLAIM_MIN_IDLE_MS },
  );
});

test("an idle poll waits the current delay, then backs off for the next", () => {
  const current = JOB_CLAIM_MIN_IDLE_MS * 2;
  const result = claimDelayAfterPoll({ processed: 0, idle: true }, current, NEUTRAL_RANDOM);
  assert.equal(result.delayMs, current);
  assert.equal(result.nextDelayMs, computeNextIdleDelayMs(current, NEUTRAL_RANDOM));
  assert.ok(result.nextDelayMs > current);
});

test("a skipped poll retries at the minimum without disturbing backoff state", () => {
  const current = JOB_CLAIM_MIN_IDLE_MS * 8;
  assert.deepEqual(
    claimDelayAfterPoll({ processed: 0, idle: false, skipped: true }, current, NEUTRAL_RANDOM),
    { delayMs: JOB_CLAIM_MIN_IDLE_MS, nextDelayMs: current },
  );
  assert.deepEqual(
    claimDelayAfterPoll(undefined, current, NEUTRAL_RANDOM),
    { delayMs: JOB_CLAIM_MIN_IDLE_MS, nextDelayMs: current },
  );
});

test("repeated idle polls reach the cap quickly and stay there (steady state ~1 poll per cap)", () => {
  let current = JOB_CLAIM_MIN_IDLE_MS;
  let pollsToCap = 0;
  while (current < JOB_CLAIM_MAX_IDLE_MS && pollsToCap < 50) {
    current = claimDelayAfterPoll({ processed: 0, idle: true }, current, NEUTRAL_RANDOM).nextDelayMs;
    pollsToCap += 1;
  }
  assert.equal(current, JOB_CLAIM_MAX_IDLE_MS);
  assert.ok(pollsToCap <= 20, `expected cap within 20 polls, took ${pollsToCap}`);
  const atCap = claimDelayAfterPoll({ processed: 0, idle: true }, current, NEUTRAL_RANDOM);
  assert.equal(atCap.delayMs, JOB_CLAIM_MAX_IDLE_MS);
  assert.equal(atCap.nextDelayMs, JOB_CLAIM_MAX_IDLE_MS);
});

test("quiet window is disabled by default and respects [start, end) UTC semantics", () => {
  const at = (hour) => new Date(Date.UTC(2026, 0, 1, hour));
  assert.equal(isInQuietWindow(at(3), { enabled: false, startHour: 0, endHour: 6 }), false);
  assert.equal(isInQuietWindow(at(3), { enabled: true, startHour: 0, endHour: 6 }), true);
  assert.equal(isInQuietWindow(at(0), { enabled: true, startHour: 0, endHour: 6 }), true);
  assert.equal(isInQuietWindow(at(6), { enabled: true, startHour: 0, endHour: 6 }), false);
  assert.equal(isInQuietWindow(at(23), { enabled: true, startHour: 0, endHour: 6 }), false);
});

test("quiet window wraps past midnight and an empty window never matches", () => {
  const at = (hour) => new Date(Date.UTC(2026, 0, 1, hour));
  const wrap = { enabled: true, startHour: 22, endHour: 6 };
  assert.equal(isInQuietWindow(at(22), wrap), true);
  assert.equal(isInQuietWindow(at(23), wrap), true);
  assert.equal(isInQuietWindow(at(3), wrap), true);
  assert.equal(isInQuietWindow(at(6), wrap), false);
  assert.equal(isInQuietWindow(at(12), wrap), false);
  assert.equal(isInQuietWindow(at(21), wrap), false);
  assert.equal(isInQuietWindow(at(3), { enabled: true, startHour: 4, endHour: 4 }), false);
});

test("background worker start/stop is idempotent without a database", () => {
  startBackgroundWorker();
  startBackgroundWorker();
  stopBackgroundWorker();
  stopBackgroundWorker();
  startBackgroundWorker();
  stopBackgroundWorker();
});
