const assert = require("node:assert/strict");
const { test, mock, beforeEach, afterEach } = require("node:test");

process.env.NODE_ENV = "test";
process.env.MONGO_WRITE_LOGGING = "false";

const fakeMongo = require("./helpers/fakeMongo");
const { invalidateCacheByScope } = require("../services/githubService");
const { getUserProfile } = require("../controllers/userController");
const { getUserRepositories, getRepository } = require("../controllers/repositoryController");
const { processJobs } = require("../services/backgroundJobService");
const { syncRepository } = require("../services/githubSyncService");
const { prefetchJobKey, isFreshPrefetch, scheduleUserRepositoryPrefetch, runUserRepositoryPrefetch } = require("../services/repositoryPrefetchService");
const { PREFETCH_HEAD_CHECKS, PREFETCH_FRESH_MS } = require("../config/sync");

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

function repoFixture(index, overrides = {}) {
  return {
    id: 1000 + index,
    name: `repo-${index}`,
    full_name: `alice/repo-${index}`,
    owner: { login: "alice", id: 123 },
    description: `Description ${index}`,
    html_url: `https://github.com/alice/repo-${index}`,
    language: index % 2 ? "JavaScript" : "TypeScript",
    stargazers_count: index + 1,
    forks_count: index,
    size: 128,
    open_issues_count: 2,
    created_at: "2020-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    pushed_at: `2026-01-${String((index % 28) + 1).padStart(2, "0")}T00:00:00Z`,
    default_branch: "main",
    private: false,
    visibility: "public",
    archived: false,
    topics: ["demo"],
    ...overrides,
  };
}

function installFetch(handler, calls) {
  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ pathname: parsed.pathname, search: parsed.search, options });
    return handler(parsed, options, calls.length);
  };
  return () => { global.fetch = original; };
}

let restoreMongo;
let restoreFetch;
let calls;

async function drainJobs() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await processJobs();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const jobs = fakeMongo.store.backgroundjobs;
    if (jobs.length > 0 && jobs.every((job) => job.status !== "queued" && job.status !== "running")) break;
  }
  // Allow the fire-and-forget processJobs() from enqueueJob to release its worker.
  await new Promise((resolve) => setTimeout(resolve, 20));
}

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

test("1. first-time profile search returns before repository prefetch and warms MongoDB", async () => {
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice") {
      return mockResponse(200, { id: 123, login: "alice", name: "Alice", public_repos: 2, followers: 10 }, { ...RATE_HEADERS, etag: '"u1"' });
    }
    if (parsed.pathname === "/users/alice/social_accounts") return mockResponse(200, [], RATE_HEADERS);
    if (parsed.pathname === "/users/alice/repos") {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return mockResponse(200, [repoFixture(0), repoFixture(1), repoFixture(2, { private: true, visibility: "private" })], { ...RATE_HEADERS, etag: '"r1"' });
    }
    if (parsed.pathname === "/repos/alice/repo-0/commits" || parsed.pathname === "/repos/alice/repo-1/commits") {
      return mockResponse(200, [{ sha: "a".repeat(40) }], RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const startedAt = Date.now();
  const res = response();
  await getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, res);
  const profileElapsed = Date.now() - startedAt;
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.githubId, 123);
  assert.equal(res.body.repoCount, 2);
  assert.equal(calls.filter((c) => c.pathname === "/users/alice/repos").length, 0, "profile must not wait for repo pagination");
  assert.ok(profileElapsed < 200, `profile took ${profileElapsed}ms; expected to return before slow repo pagination`);

  await drainJobs();

  const [user] = fakeMongo.store.users;
  assert.equal(user.githubId, 123);
  assert.equal(user.repositories.length, 2, "private repos must never be cached");
  assert.equal(user.reposPrefetchStatus, "updated");
  assert.ok(user.reposPrefetchedAt);
  assert.ok(user.reposPrefetchCheckedAt);
  assert.ok(isFreshPrefetch(user));
  assert.equal(prefetchJobKey(123, "alice"), "prefetch:user:123");
  assert.equal(fakeMongo.store.backgroundjobs.length, 1);
  assert.equal(fakeMongo.store.backgroundjobs[0].type, "prefetch");
  assert.equal(fakeMongo.store.backgroundjobs[0].key, "prefetch:user:123");
  assert.equal(fakeMongo.store.backgroundjobs[0].status, "complete");
  assert.equal(calls.filter((c) => c.pathname === "/users/alice/repos").length, 1);

  // Stage A must never download source files or trees.
  assert.equal(calls.filter((c) => /\/git\/trees|\/git\/blobs|\/contents/.test(c.pathname)).length, 0);
  assert.ok(calls.some((c) => c.pathname.endsWith("/commits")), "bounded default-branch HEAD SHA check");
  assert.ok(calls.filter((c) => c.pathname.endsWith("/commits")).length <= PREFETCH_HEAD_CHECKS);

  const beforeList = calls.length;
  const listRes = response();
  await getUserRepositories({ params: { username: "alice" }, query: {} }, listRes);
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.repositories.length, 2);
  assert.equal(calls.length, beforeList, "cached repository list must not touch GitHub");
  assert.equal(listRes.body.repositories[0].defaultBranch, "main");
  assert.equal(listRes.body.repositories[0].stars, 1);
  assert.equal(listRes.body.repositories[0].visibility, "public");
});

test("2 & 3. cached profile and repeated searches skip prefetch without GitHub requests or duplicate jobs", async () => {
  restoreFetch = installFetch(async () => mockResponse(500, { message: "GitHub should not be called" }), calls);
  const now = new Date();
  fakeMongo.store.users.push({
    githubUsername: "alice",
    githubId: 123,
    login: "Alice",
    name: "Alice",
    fetchedAt: now,
    updatedAt: now,
    lastSyncedAt: now,
    repositories: [repoFixture(0)],
    reposPrefetchedAt: now,
    reposPrefetchCheckedAt: now,
    reposPrefetchStatus: "updated",
  });

  for (let i = 0; i < 3; i += 1) {
    const res = response();
    await getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.githubId, 123);
    assert.equal(res.body.cache.status, "cached");
  }
  assert.equal(calls.length, 0);
  assert.equal(fakeMongo.store.backgroundjobs.length, 0, "fresh cached data must not enqueue duplicate prefetch jobs");

  const schedule = await scheduleUserRepositoryPrefetch({ githubId: 123, username: "alice" });
  assert.equal(schedule.queued, false);
  assert.equal(schedule.reason, "fresh");
});

test("4. multi-page pagination caches all public repositories with essential metadata", async () => {
  const firstPage = Array.from({ length: 100 }, (_, i) => repoFixture(i));
  const secondPage = Array.from({ length: 50 }, (_, i) => repoFixture(100 + i));
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice") return mockResponse(200, { id: 123, login: "alice", public_repos: 150 }, RATE_HEADERS);
    if (parsed.pathname === "/users/alice/social_accounts") return mockResponse(200, [], RATE_HEADERS);
    if (parsed.pathname === "/users/alice/repos") {
      const page = Number(parsed.searchParams.get("page") || 1);
      return mockResponse(200, page === 1 ? firstPage : secondPage, { ...RATE_HEADERS, etag: `"page-${page}"` });
    }
    if (parsed.pathname.endsWith("/commits")) return mockResponse(200, [{ sha: "b".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const res = response();
  await getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, res);
  await drainJobs();

  const [user] = fakeMongo.store.users;
  assert.ok(user, "prefetch must persist the repository list");
  assert.equal(user.repositories.length, 150);
  assert.equal(calls.filter((c) => c.pathname === "/users/alice/repos").length, 2);
  assert.equal(user.repositories[149].fullName || user.repositories[149].full_name, "alice/repo-149");
  assert.equal(user.repositories[149].stargazers_count, 150);
  assert.equal(user.repositories[149].default_branch, "main");
  assert.equal(user.repositories[149].pushed_at, "2026-01-10T00:00:00Z");
  assert.equal(user.repositories[149].created_at, "2020-01-01T00:00:00Z");
  assert.equal(user.repositories[149].owner.login, "alice");
  assert.equal(user.repositories[149].visibility, "public");
  assert.equal(user.topSkill, "TypeScript");
});

test("5. cached repository list answers instantly from MongoDB", async () => {
  restoreFetch = installFetch(async () => { throw new Error("GitHub should not be called"); }, calls);
  const now = new Date();
  fakeMongo.store.users.push({
    githubUsername: "alice",
    githubId: 123,
    fetchedAt: now,
    repositories: [repoFixture(0), repoFixture(1)],
    reposPrefetchedAt: now,
    reposPrefetchStatus: "updated",
  });

  const startedAt = Date.now();
  const res = response();
  await getUserRepositories({ params: { username: "alice" }, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.repositories.length, 2);
  assert.equal(res.body.cache.status, "cached");
  assert.equal(calls.length, 0);
  assert.ok(Date.now() - startedAt < 50);
});

test("6. opening a repository with fresh cache returns immediately without GitHub metadata requests", async () => {
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/search/issues") return mockResponse(200, { total_count: 7 }, { ...RATE_HEADERS, etag: '"issues"' });
    if (parsed.pathname === "/repos/alice/repo-0" || parsed.pathname === "/repos/alice/repo-0/commits") {
      return mockResponse(200, repoFixture(0), RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const now = Date.now();
  const { githubRequest } = require("../services/githubService");
  await githubRequest("/repos/alice/repo-0", {}, { includeTopics: true });
  await githubRequest("/search/issues", { q: "repo:alice/repo-0 is:issue is:open", per_page: 1 }, { timeout: 4000 });
  const beforeFresh = calls.length;

  fakeMongo.store.repositorysyncstates.push({
    key: "alice/repo-0@main",
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    defaultBranch: true,
    latestCommitSHA: "c".repeat(40),
    activeCommitSHA: "c".repeat(40),
    lastCheckedAt: new Date(now),
    lastSyncedAt: new Date(now),
    nextSyncAt: new Date(now + 24 * 60 * 60 * 1000),
    syncStatus: "ready",
  });
  fakeMongo.store.repositorysnapshots.push({
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    commitSha: "c".repeat(40),
    status: "ready",
    fileCount: 3,
    files: [],
    syncedAt: new Date(now),
  });

  const startedAt = Date.now();
  const res = response();
  await getRepository({ params: { owner: "alice", repo: "repo-0" }, query: {} }, res);
  const elapsed = Date.now() - startedAt;
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.repository.name, "repo-0");
  assert.equal(res.body.cache.isStale, false);
  assert.equal(calls.length, beforeFresh, "fresh metadata must be served entirely from MongoDB");
  assert.ok(elapsed < 100, `repository open took ${elapsed}ms`);
});

test("7. stale repository metadata is served first and refreshed silently in the background", async () => {
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/repos/alice/repo-0") {
      return mockResponse(200, repoFixture(0, { stargazers_count: 99 }), { ...RATE_HEADERS, etag: '"new"' });
    }
    if (parsed.pathname === "/repos/alice/repo-0/commits") return mockResponse(200, [{ sha: "d".repeat(40) }], RATE_HEADERS);
    if (parsed.pathname === "/search/issues") return mockResponse(200, { total_count: 3 }, RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const now = Date.now();
  // Seed a stale-but-usable metadata entry directly in MongoDB (no in-memory copy).
  await invalidateCacheByScope({});
  fakeMongo.store.githubcaches.push({
    key: "/repos/alice/repo-0?",
    resourceType: "repository",
    owner: "alice",
    repository: "repo-0",
    branch: "",
    path: "",
    sha: "",
    payload: repoFixture(0, { stargazers_count: 1 }),
    etag: '"old"',
    lastModified: "",
    payloadHash: "",
    fetchedAt: new Date(now - 13 * 60 * 60 * 1000),
    lastSyncedAt: new Date(now - 13 * 60 * 60 * 1000),
    syncStatus: "updated",
    lastError: "",
    freshUntil: new Date(now - 1000),
    staleUntil: new Date(now + 60 * 60 * 1000),
  });
  fakeMongo.store.githubcaches.push({
    key: "/search/issues?q=repo%3Aalice%2Frepo-0+is%3Aissue+is%3Aopen&per_page=1",
    resourceType: "github-response",
    owner: "",
    repository: "",
    branch: "",
    path: "",
    sha: "",
    payload: { total_count: 3 },
    etag: '"issues"',
    lastModified: "",
    payloadHash: "",
    fetchedAt: new Date(now),
    lastSyncedAt: new Date(now),
    syncStatus: "updated",
    lastError: "",
    freshUntil: new Date(now + 60 * 60 * 1000),
    staleUntil: new Date(now + 4 * 60 * 60 * 1000),
  });
  fakeMongo.store.repositorysyncstates.push({
    key: "alice/repo-0@main",
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    defaultBranch: true,
    latestCommitSHA: "d".repeat(40),
    activeCommitSHA: "d".repeat(40),
    lastCheckedAt: new Date(now - 13 * 60 * 60 * 1000),
    lastSyncedAt: new Date(now - 13 * 60 * 60 * 1000),
    nextSyncAt: new Date(now - 60 * 1000),
    syncStatus: "ready",
  });
  fakeMongo.store.repositorysnapshots.push({
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    commitSha: "d".repeat(40),
    status: "ready",
    fileCount: 3,
    files: [],
    syncedAt: new Date(now - 13 * 60 * 60 * 1000),
  });

  const res = response();
  await getRepository({ params: { owner: "alice", repo: "repo-0" }, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.repository.stars, 1, "stale cached data is returned immediately");
  assert.equal(res.body.cache.isStale, true);
  assert.ok(
    fakeMongo.store.backgroundjobs.some((job) => job.type === "sync" && job.key.includes("alice/repo-0")),
    "background freshness check must be queued",
  );
  assert.ok(calls.some((c) => c.pathname === "/repos/alice/repo-0"), "background revalidation started");
  await drainJobs();
  assert.equal(
    fakeMongo.store.githubcaches.find((item) => item.key === "/repos/alice/repo-0?").payload.stargazers_count,
    99,
    "background refresh updates the cached metadata",
  );
});

test("8. unchanged default-branch SHA reuses the existing cached source snapshot", async () => {
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/repos/alice/repo-0") return mockResponse(200, repoFixture(0), RATE_HEADERS);
    if (parsed.pathname === "/repos/alice/repo-0/commits") return mockResponse(200, [{ sha: "e".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const now = new Date();
  fakeMongo.store.repositorysyncstates.push({
    key: "alice/repo-0@main",
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    defaultBranch: true,
    latestCommitSHA: "e".repeat(40),
    activeCommitSHA: "e".repeat(40),
    lastCheckedAt: now,
    lastSyncedAt: now,
    activeSnapshotId: null,
    syncStatus: "ready",
  });
  fakeMongo.store.repositorysnapshots.push({
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    commitSha: "e".repeat(40),
    status: "ready",
    fileCount: 3,
    files: [],
    syncedAt: now,
  });

  const result = await syncRepository("alice", "repo-0", "main", { reason: "open" });
  assert.equal(result.commitsChanged, false);
  assert.equal(fakeMongo.store.backgroundjobs.filter((job) => job.type === "snapshot").length, 0);
  assert.equal(calls.filter((c) => /\/git\/trees|\/git\/blobs/.test(c.pathname)).length, 0);
});

test("9. changed default-branch SHA schedules an incremental snapshot with base SHA", async () => {
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/repos/alice/repo-0") return mockResponse(200, repoFixture(0), RATE_HEADERS);
    if (parsed.pathname === "/repos/alice/repo-0/commits") return mockResponse(200, [{ sha: "f".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const now = new Date();
  fakeMongo.store.repositorysyncstates.push({
    key: "alice/repo-0@main",
    owner: "alice",
    repository: "repo-0",
    branch: "main",
    defaultBranch: true,
    latestCommitSHA: "e".repeat(40),
    activeCommitSHA: "e".repeat(40),
    lastCheckedAt: now,
    lastSyncedAt: now,
    syncStatus: "ready",
  });

  const result = await syncRepository("alice", "repo-0", "main", { reason: "open" });
  assert.equal(result.commitsChanged, true);
  const snapshotJob = fakeMongo.store.backgroundjobs.find((job) => job.type === "snapshot");
  assert.ok(snapshotJob, "new commit schedules a snapshot job");
  assert.equal(snapshotJob.payload.baseCommitSha, "e".repeat(40), "incremental sync reuses previous snapshot blobs");
  assert.equal(calls.filter((c) => /\/git\/trees|\/git\/blobs/.test(c.pathname)).length, 0, "prefetch/open never downloads source files");
});

test("10. two simultaneous searches for the same profile collapse onto one prefetch job", async () => {
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice") return mockResponse(200, { id: 123, login: "alice", public_repos: 1 }, RATE_HEADERS);
    if (parsed.pathname === "/users/alice/social_accounts") return mockResponse(200, [], RATE_HEADERS);
    if (parsed.pathname === "/users/alice/repos") return mockResponse(200, [repoFixture(0)], { ...RATE_HEADERS, etag: '"r"' });
    if (parsed.pathname.endsWith("/commits")) return mockResponse(200, [{ sha: "1".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const [first, second] = await Promise.all([
    getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, response()),
    getUserProfile({ params: { username: "alice" }, query: {}, ip: "127.0.0.1" }, response()),
  ]);
  assert.equal(first.body.githubId, 123);
  assert.equal(second.body.githubId, 123);
  assert.equal(calls.filter((c) => c.pathname === "/users/alice").length, 1);
  await drainJobs();
  assert.equal(fakeMongo.store.backgroundjobs.length, 1);
  assert.equal(calls.filter((c) => c.pathname === "/users/alice/repos").length, 1);
});

test("prefetch freshness is configurable and expires after the configured window", () => {
  const recent = { reposPrefetchedAt: new Date(), reposPrefetchStatus: "updated", repositories: [] };
  const expired = { reposPrefetchedAt: new Date(Date.now() - PREFETCH_FRESH_MS - 1000), reposPrefetchStatus: "updated", repositories: [] };
  assert.equal(isFreshPrefetch(recent), true);
  assert.equal(isFreshPrefetch(expired), false);
  assert.equal(isFreshPrefetch({ ...recent, reposPrefetchStatus: "failed" }), false);
});

test("one failed HEAD SHA check does not stop other repositories from being cached", async () => {
  process.env.PREFETCH_HEAD_CHECKS = "3";
  restoreFetch = installFetch(async (parsed) => {
    if (parsed.pathname === "/users/alice/repos") return mockResponse(200, [repoFixture(0), repoFixture(1), repoFixture(2)], RATE_HEADERS);
    if (parsed.pathname === "/repos/alice/repo-0/commits") return mockResponse(500, { message: "Upstream error" }, RATE_HEADERS);
    if (parsed.pathname.endsWith("/commits")) return mockResponse(200, [{ sha: "2".repeat(40) }], RATE_HEADERS);
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  }, calls);

  const result = await runUserRepositoryPrefetch({ githubId: 123, username: "alice" });
  assert.equal(result.ok, true);
  assert.equal(result.repositories, 3);
  assert.equal(result.headChecks, 2, "remaining HEAD checks still succeed");
  assert.equal(fakeMongo.store.users[0].repositories.length, 3);
});
