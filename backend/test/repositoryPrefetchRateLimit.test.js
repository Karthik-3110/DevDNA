// Kept in its own test file because githubService records a process-wide
// rate-limit block that would otherwise affect unrelated tests in the same
// Node process.

const assert = require("node:assert/strict");
const { test, mock, beforeEach, afterEach } = require("node:test");

process.env.NODE_ENV = "test";
process.env.MONGO_WRITE_LOGGING = "false";

const fakeMongo = require("./helpers/fakeMongo");
const { invalidateCacheByScope } = require("../services/githubService");
const { getUserProfile } = require("../controllers/userController");
const { processJobs } = require("../services/backgroundJobService");
const { PREFETCH_FRESH_MS } = require("../config/sync");

const RATE_HEADERS = {
  "x-ratelimit-limit": "5000",
  "x-ratelimit-remaining": "4999",
  "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 3600),
};

let restoreMongo;
let restoreFetch;

beforeEach(() => {
  fakeMongo.reset();
  restoreMongo = fakeMongo.install(mock);
});

afterEach(async () => {
  await invalidateCacheByScope({});
  restoreFetch?.();
  restoreFetch = null;
  restoreMongo();
  mock.restoreAll();
});

test("11. GitHub rate limit stops prefetch with Retry-After backoff while profile search succeeds", async () => {
  const resetSeconds = Math.floor(Date.now() / 1000) + 3600;
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(String(url));
    const make = (status, body, headers = {}) => {
      const normalized = { ...RATE_HEADERS, ...headers };
      return {
        status,
        ok: status >= 200 && status < 300,
        headers: { get(name) { return normalized[String(name || "").toLowerCase()] || null; } },
        async json() { return body; },
      };
    };
    if (parsed.pathname === "/users/alice") return make(200, { id: 123, login: "alice", public_repos: 1 });
    if (parsed.pathname === "/users/alice/social_accounts") return make(200, []);
    if (parsed.pathname === "/users/alice/repos") {
      return make(403, { message: "API rate limit exceeded for user ID 123." }, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(resetSeconds),
        "retry-after": "120",
      });
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };
  restoreFetch = () => { global.fetch = originalFetch; };

  const now = new Date(Date.now() - PREFETCH_FRESH_MS - 1000);
  fakeMongo.store.users.push({
    githubUsername: "alice",
    githubId: 123,
    login: "alice",
    fetchedAt: now,
    repositories: [{ id: 100, name: "repo-0", owner: { login: "alice" } }],
    reposPrefetchedAt: now,
    reposPrefetchStatus: "updated",
  });

  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader() {},
  };
  await getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, res);
  assert.equal(res.statusCode, 200, "rate-limited prefetch must never break profile search");
  await processJobs();
  await new Promise((resolve) => setTimeout(resolve, 20));

  const job = fakeMongo.store.backgroundjobs.find((item) => item.type === "prefetch");
  assert.ok(job);
  assert.equal(job.status, "queued", "rate-limited job is deferred, not lost");
  assert.ok(new Date(job.runAfter).getTime() > Date.now() + 100_000, "Retry-After / rate reset is respected");
  assert.equal(job.error, "GitHub rate limit reached");
  const [user] = fakeMongo.store.users;
  assert.equal(user.repositories.length, 1, "existing valid cached data is preserved");
  assert.deepEqual(user.reposPrefetchedAt, now, "failed fetch does not advance successful content timestamp");
  assert.equal(user.reposPrefetchStatus, "failed");
  assert.ok(!/token|Bearer|ghp_/i.test(user.reposPrefetchError), "no secrets stored in error state");
});
