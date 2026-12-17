const assert = require("node:assert/strict");
const test = require("node:test");

test("cold-start retry helpers classify retryable vs non-retryable errors and bound backoff", async () => {
  const { isRetryableError, computeRetryDelayMs } = await import("../../frontend/src/lib/githubApi.js");

  // Retryable: 502/503/504, network TypeError, timeout AbortError
  assert.equal(isRetryableError({ response: { status: 502 } }), true);
  assert.equal(isRetryableError({ response: { status: 503 } }), true);
  assert.equal(isRetryableError({ response: { status: 504 } }), true);
  assert.equal(isRetryableError(new TypeError("Failed to fetch")), true);
  const abortErr = new Error("Aborted");
  abortErr.name = "AbortError";
  assert.equal(isRetryableError(abortErr, { aborted: false }), true);

  // Non-retryable: caller aborted, 400, 404, 429, 500
  assert.equal(isRetryableError(abortErr, { aborted: true }), false);
  assert.equal(isRetryableError({ response: { status: 400 } }), false);
  assert.equal(isRetryableError({ response: { status: 404 } }), false);
  assert.equal(isRetryableError({ response: { status: 429 } }), false);
  assert.equal(isRetryableError({ response: { status: 500 } }), false);

  // Bounded exponential backoff with jitter, clamped to remaining deadline
  assert.equal(computeRetryDelayMs(0, 10_000, () => 0), 1_000);
  assert.equal(computeRetryDelayMs(1, 10_000, () => 0), 2_000);
  assert.equal(computeRetryDelayMs(4, 20_000, () => 0.999), 8_499);
  assert.equal(computeRetryDelayMs(3, 1_500, () => 0.5), 1_500);
  assert.equal(computeRetryDelayMs(0, 0, () => 0.5), 0);
});
