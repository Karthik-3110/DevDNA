const assert = require("node:assert/strict");
const { test, mock, beforeEach, afterEach } = require("node:test");

process.env.NODE_ENV = "test";
process.env.MONGO_WRITE_LOGGING = "false";

const fakeMongo = require("./helpers/fakeMongo");
const { invalidateCacheByScope } = require("../services/githubService");
const { getUserProfile } = require("../controllers/userController");
const { processJobs, computeRetryDelay } = require("../services/backgroundJobService");
const { scheduleUserRepositoryPrefetch, runUserRepositoryPrefetch } = require("../services/repositoryPrefetchService");
const { PREFETCH_FRESH_MS } = require("../config/sync");

const RATE_HEADERS = {
  "x-ratelimit-limit": "5000",
  "x-ratelimit-remaining": "4999",
  "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 3600),
};

function mockResponse(status, body = {}, headers = {}) {
  const normalized = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get(name) { return normalized[String(name || "").toLowerCase()] || null; } },
    async json() { return body; },
  };
}

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader() {},
  };
}

function repo(index = 0) {
  return {
    id: 100 + index,
    name: `repo-${index}`,
    full_name: `alice/repo-${index}`,
    owner: { login: "alice", id: 123 },
    default_branch: "main",
    pushed_at: "2026-01-01T00:00:00Z",
    private: false,
    visibility: "public",
  };
}

let restoreMongo;
let restoreFetch;
let calls;

beforeEach(() => {
  fakeMongo.reset();
  restoreMongo = fakeMongo.install(mock);
  calls = [];
});

afterEach(async () => {
  await invalidateCacheByScope({});
  restoreFetch?.();
  restoreFetch = null;
  restoreMongo();
  mock.restoreAll();
});

function installFetch(handler) {
  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ pathname: parsed.pathname, options });
    return handler(parsed, options);
  };
  restoreFetch = () => { global.fetch = original; };
}

test("12. failed prefetch retries without replacing valid cached data, then recovers", async () => {
  let attempt = 0;
  installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice/repos") {
      attempt += 1;
      if (attempt === 1) return mockResponse(500, { message: "Upstream error" }, RATE_HEADERS);
      return mockResponse(200, [repo(0), repo(1)], { ...RATE_HEADERS, etag: '"r2"' });
    }
    if (parsed.pathname.endsWith("/commits")) return mockResponse(200, [{ sha: "a".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  });

  const now = new Date(Date.now() - PREFETCH_FRESH_MS - 1000);
  fakeMongo.store.users.push({
    githubUsername: "alice",
    githubId: 123,
    login: "alice",
    fetchedAt: now,
    repositories: [repo(0)],
    reposPrefetchedAt: now,
    reposPrefetchStatus: "updated",
  });

  const scheduled = await scheduleUserRepositoryPrefetch({ githubId: 123, username: "alice" });
  assert.equal(scheduled.queued, true);
  await processJobs();
  await new Promise((resolve) => setTimeout(resolve, 20));

  const [job] = fakeMongo.store.backgroundjobs;
  assert.equal(job.status, "queued");
  assert.equal(job.attempts, 1);
  assert.ok(computeRetryDelay(1, Object.assign(new Error("failed"), { message: job.error })) > 0);
  const [afterFailure] = fakeMongo.store.users;
  assert.equal(afterFailure.repositories.length, 1, "failed API response never replaces valid cache");
  assert.deepEqual(afterFailure.reposPrefetchedAt, now);
  assert.equal(afterFailure.reposPrefetchStatus, "failed");

  // Simulate the durable retry running later.
  const outcome = await runUserRepositoryPrefetch({ githubId: 123, username: "alice" });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.repositories, 2);
  const [afterRecovery] = fakeMongo.store.users;
  assert.equal(afterRecovery.repositories.length, 2);
  assert.equal(afterRecovery.reposPrefetchStatus, "updated");
  assert.ok(new Date(afterRecovery.reposPrefetchedAt).getTime() > now.getTime());
});

test("13. expired job lease after Render restart is reclaimed without duplicate jobs", async () => {
  installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice/repos") return mockResponse(200, [repo(0)], { ...RATE_HEADERS, etag: '"r1"' });
    if (parsed.pathname.endsWith("/commits")) return mockResponse(200, [{ sha: "b".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  });

  fakeMongo.store.backgroundjobs.push({
    key: "prefetch:user:123",
    type: "prefetch",
    status: "running",
    payload: { githubId: 123, username: "alice", reason: "profile-loaded" },
    attempts: 1,
    runAfter: new Date(Date.now() - 1000),
    lockedUntil: new Date(Date.now() - 1000),
    error: "",
    createdAt: new Date(Date.now() - 5000),
    updatedAt: new Date(Date.now() - 5000),
  });

  // A repeat profile search must not create a second job for the same user.
  const scheduled = await scheduleUserRepositoryPrefetch({ githubId: 123, username: "alice" });
  assert.equal(scheduled.queued, false);
  assert.equal(scheduled.reason, "already-scheduled");
  assert.equal(fakeMongo.store.backgroundjobs.length, 1);

  await processJobs();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fakeMongo.store.backgroundjobs[0].status, "complete");
  assert.equal(fakeMongo.store.backgroundjobs.length, 1);
  assert.equal(fakeMongo.store.users[0].repositories.length, 1);
  assert.equal(fakeMongo.store.users[0].reposPrefetchStatus, "updated");
});

test("MongoDB outage does not break profile search and never enqueues durable work", async () => {
  installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice") return mockResponse(200, { id: 123, login: "alice", public_repos: 1 }, RATE_HEADERS);
    if (parsed.pathname === "/users/alice/social_accounts") return mockResponse(200, [], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  });

  // Simulate MongoDB being temporarily unavailable.
  delete require("mongoose").connection.readyState;
  try {
    const scheduled = await scheduleUserRepositoryPrefetch({ githubId: 123, username: "alice" });
    assert.equal(scheduled.queued, false);
    assert.equal(scheduled.reason, "database-unavailable");

    const res = response();
    await getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.githubId, 123);
    assert.equal(fakeMongo.store.backgroundjobs.length, 0);
    assert.equal(calls.filter((c) => c.pathname === "/users/alice/repos").length, 0);
  } finally {
    Object.defineProperty(require("mongoose").connection, "readyState", { value: 1, configurable: true });
  }
});
