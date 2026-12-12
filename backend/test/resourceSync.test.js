const assert = require("node:assert/strict");
const test = require("node:test");

process.env.NODE_ENV = "test";

const {
  buildResourceStatus,
  computeOverallStatus,
} = require("../services/resourceSyncStateService");
const { getRepositoryActivity, getRepositoryBranches } = require("../controllers/repositoryController");
const { invalidateCacheByScope } = require("../services/githubService");

const NOW = Date.now();
const MINUTE = 60_000;

function fresh(overrides = {}) {
  return {
    lastSuccessfulSyncAt: new Date(NOW - 5 * MINUTE).toISOString(),
    lastCheckedAt: new Date(NOW - 5 * MINUTE).toISOString(),
    syncStatus: "ready",
    isStale: false,
    lastError: "",
    errorCode: "",
    ...overrides,
  };
}

function allFresh() {
  return { metadata: fresh(), snapshot: fresh(), activity: fresh(), branches: fresh() };
}

test("overall status is up_to_date only when every required resource is fresh", () => {
  assert.equal(computeOverallStatus(allFresh()), "up_to_date");
});

test("snapshot fresh but activity failed is partially_updated, never up to date", () => {
  const resources = allFresh();
  resources.activity = fresh({
    syncStatus: "unauthorized",
    isStale: true,
    errorCode: "authentication_failed",
    lastError: "GitHub authentication failed",
  });
  assert.equal(computeOverallStatus(resources), "partially_updated");
});

test("activity fresh but snapshot failed is partially_updated", () => {
  const resources = allFresh();
  resources.snapshot = fresh({ syncStatus: "network_error", isStale: true });
  assert.equal(computeOverallStatus(resources), "partially_updated");
});

test("all resources failing is update_failed; none fresh without failures is cached", () => {
  const failed = {
    metadata: fresh({ syncStatus: "rate_limited", isStale: true }),
    snapshot: fresh({ syncStatus: "network_error", isStale: true }),
    activity: fresh({ syncStatus: "failed", isStale: true }),
    branches: fresh({ syncStatus: "temporarily_unavailable", isStale: true }),
  };
  assert.equal(computeOverallStatus(failed), "update_failed");

  const untracked = {
    metadata: fresh({ lastSuccessfulSyncAt: null, isStale: true, syncStatus: "idle" }),
    snapshot: fresh({ lastSuccessfulSyncAt: null, isStale: true, syncStatus: "idle" }),
    activity: fresh({ lastSuccessfulSyncAt: null, isStale: true, syncStatus: "idle" }),
    branches: fresh({ lastSuccessfulSyncAt: null, isStale: true, syncStatus: "idle" }),
  };
  assert.equal(computeOverallStatus(untracked), "cached");
});

test("any in-progress resource makes the overall status updating", () => {
  const resources = allFresh();
  resources.activity = fresh({ syncStatus: "checking" });
  assert.equal(computeOverallStatus(resources), "updating");

  resources.activity = fresh({ syncStatus: "failed", isStale: true });
  resources.snapshot = fresh({ syncStatus: "syncing", isStale: true });
  assert.equal(computeOverallStatus(resources), "updating");
});

test("a stale-but-previously-successful resource is not fresh", () => {
  const resources = allFresh();
  resources.activity = buildResourceStatus(
    {
      lastSuccessfulSyncAt: new Date(NOW - 30 * MINUTE),
      lastCheckedAt: new Date(NOW - 30 * MINUTE),
      syncStatus: "ready",
      lastError: "",
      lastErrorCode: "",
    },
    15 * MINUTE,
    NOW,
  );
  assert.equal(resources.activity.isStale, true);
  assert.equal(computeOverallStatus(resources), "cached");
});

test("missing records build an idle stale status with no invented timestamps", () => {
  const status = buildResourceStatus(null, 15 * MINUTE, NOW);
  assert.equal(status.syncStatus, "idle");
  assert.equal(status.isStale, true);
  assert.equal(status.lastSuccessfulSyncAt, null);
});

function mockResponse(status, body = {}, headers = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]),
  );
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name) {
        return normalized[String(name || "").toLowerCase()] || null;
      },
    },
    async json() {
      return body;
    },
  };
}

const RATE_HEADERS = {
  "x-ratelimit-limit": "5000",
  "x-ratelimit-remaining": "4999",
  "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 3600),
  etag: '"resource-sync-test"',
};

function fakeResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("empty commit history is a successful empty activity result, not a failure", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/repos/empty-owner/empty-repo") {
      return mockResponse(200, {
        name: "empty-repo",
        full_name: "empty-owner/empty-repo",
        owner: { login: "empty-owner" },
        default_branch: "main",
        private: false,
        html_url: "https://github.com/empty-owner/empty-repo",
      }, RATE_HEADERS);
    }
    if (parsed.pathname === "/repos/empty-owner/empty-repo/commits") {
      return mockResponse(200, [], RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };

  try {
    const result = fakeResponse();
    await getRepositoryActivity(
      { params: { owner: "empty-owner", repo: "empty-repo" }, query: { branch: "main" } },
      result,
    );
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.summary.totalCommits, 0);
    assert.deepEqual(result.body.commits, []);
    assert.ok(result.body.sync);
    assert.equal(typeof result.body.sync.isStale, "boolean");
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "empty-owner", repository: "empty-repo" });
  }
});

test("branches response carries its own sync status independent of the snapshot", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/repos/branch-owner/branch-repo/branches") {
      return mockResponse(200, [{ name: "main", protected: true }], RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };

  try {
    const result = fakeResponse();
    await getRepositoryBranches({ params: { owner: "branch-owner", repo: "branch-repo" }, query: {} }, result);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.branches[0].name, "main");
    assert.ok(result.body.sync);
    assert.equal(typeof result.body.sync.isStale, "boolean");
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "branch-owner", repository: "branch-repo" });
  }
});
