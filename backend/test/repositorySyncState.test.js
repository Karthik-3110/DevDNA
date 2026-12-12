const assert = require("node:assert/strict");
const test = require("node:test");

const {
  branchStateKey,
  buildSyncMetadata,
  shouldPublishSnapshot,
} = require("../services/repositorySyncStateService");
const { computeRetryDelay } = require("../services/backgroundJobService");

const HOUR_MS = 60 * 60 * 1000;

test("branch state keys keep owner/repository case-insensitive but branch names exact", () => {
  const first = branchStateKey("Octo", "Repo", "Feature");
  const second = branchStateKey("octo", "repo", "feature");
  assert.equal(first, "octo/repo@Feature");
  assert.notEqual(first, second);
});

test("sync metadata reports fresh, stale, and commit-mismatch states", () => {
  const now = Date.now();
  const fresh = buildSyncMetadata(
    {
      lastSyncedAt: new Date(now - 2 * HOUR_MS),
      lastCheckedAt: new Date(now - HOUR_MS),
      latestCommitSHA: "abc",
      activeCommitSHA: "abc",
      syncStatus: "ready",
      nextSyncAt: new Date(now + 22 * HOUR_MS),
    },
    { now, snapshotStatus: "ready" },
  );
  assert.equal(fresh.isStale, false);
  assert.equal(fresh.syncStatus, "ready");
  assert.equal(fresh.latestCommitSHA, "abc");
  assert.ok(fresh.lastSyncedAt);
  assert.ok(fresh.nextSyncAt);

  const stale = buildSyncMetadata(
    {
      lastSyncedAt: new Date(now - 25 * HOUR_MS),
      lastCheckedAt: new Date(now - 24 * HOUR_MS),
      latestCommitSHA: "abc",
      activeCommitSHA: "abc",
      syncStatus: "ready",
    },
    { now, snapshotStatus: "ready" },
  );
  assert.equal(stale.isStale, true);

  const mismatched = buildSyncMetadata(
    {
      lastSyncedAt: new Date(now - HOUR_MS),
      lastCheckedAt: new Date(now - HOUR_MS),
      latestCommitSHA: "new",
      activeCommitSHA: "old",
      syncStatus: "syncing",
    },
    { now, snapshotStatus: "ready" },
  );
  assert.equal(mismatched.isStale, true);
  assert.equal(mismatched.syncStatus, "syncing");
});

test("a recent HEAD check keeps an unchanged cache fresh without a full sync", () => {
  const now = Date.now();
  const metadata = buildSyncMetadata(
    {
      lastSyncedAt: new Date(now - 48 * HOUR_MS),
      lastCheckedAt: new Date(now - 5 * 60 * 1000),
      latestCommitSHA: "same",
      activeCommitSHA: "same",
      syncStatus: "ready",
    },
    { now, snapshotStatus: "ready" },
  );
  assert.equal(metadata.isStale, false);
});

test("claiming an on-open check does not mark stale data fresh before GitHub answers", () => {
  const now = Date.now();
  const metadata = buildSyncMetadata(
    {
      lastSyncedAt: new Date(now - 48 * HOUR_MS),
      lastCheckedAt: new Date(now - 48 * HOUR_MS),
      // The claim itself is recent, but no HEAD check has completed yet.
      lastOpenCheckAt: new Date(now - 1_000),
      lastAttemptedAt: new Date(now - 1_000),
      latestCommitSHA: "old",
      activeCommitSHA: "old",
      syncStatus: "queued",
    },
    { now, snapshotStatus: "ready" },
  );
  assert.equal(metadata.isStale, true);
  assert.equal(metadata.syncStatus, "queued");
});

test("authorization and not-found states are always stale and never reported as ready", () => {
  const unauthorized = buildSyncMetadata({ syncStatus: "unauthorized" });
  assert.equal(unauthorized.syncStatus, "unauthorized");
  assert.equal(unauthorized.isStale, true);

  const notFound = buildSyncMetadata({ syncStatus: "not_found" });
  assert.equal(notFound.syncStatus, "not_found");
  assert.equal(notFound.isStale, true);
});

test("a snapshot may only publish when it matches the newest observed commit", () => {
  assert.equal(shouldPublishSnapshot({ latestCommitSHA: "" }, "abc"), true);
  assert.equal(shouldPublishSnapshot({ latestCommitSHA: "abc" }, "abc"), true);
  assert.equal(shouldPublishSnapshot({ latestCommitSHA: "newer" }, "abc"), false);
  assert.equal(shouldPublishSnapshot({ latestCommitSHA: "abc" }, ""), false);
});

test("retry delay is bounded, honours rate-limit resets, and never retries permanent failures", () => {
  const now = 1_000_000;
  assert.equal(computeRetryDelay(1, { permanent: true }, now), null);
  assert.equal(computeRetryDelay(1, { retryAfter: 30 }, now), 31_000);
  assert.equal(computeRetryDelay(1, { rateLimitReset: 1_060 }, now), 61_000);

  const first = computeRetryDelay(1, {}, now);
  const later = computeRetryDelay(3, {}, now);
  assert.ok(first >= 30_000 && first <= 30_000 * 1.25);
  assert.ok(later >= 120_000);
  assert.ok(later <= 15 * 60_000 * 1.25);
});
