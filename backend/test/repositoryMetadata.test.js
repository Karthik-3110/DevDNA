const assert = require("node:assert/strict");
const test = require("node:test");

process.env.NODE_ENV = "test";

const { invalidateCacheByScope } = require("../services/githubService");
const { getRepository, getUserRepositories } = require("../controllers/repositoryController");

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
};

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function repoPayload(overrides = {}) {
  return {
    id: 42,
    name: "meta-repo",
    full_name: "meta-owner/meta-repo",
    owner: { login: "meta-owner" },
    description: "Metadata accuracy fixture",
    html_url: "https://github.com/meta-owner/meta-repo",
    language: "JavaScript",
    stargazers_count: 4067,
    forks_count: 10,
    subscribers_count: 0,
    watchers_count: 4067,
    open_issues_count: 100,
    size: 2048,
    pushed_at: "2024-08-20T23:54:42Z",
    updated_at: "2026-12-12T12:18:04Z",
    created_at: "2011-01-26T19:01:12Z",
    default_branch: "main",
    private: false,
    visibility: "public",
    archived: false,
    topics: [],
    ...overrides,
  };
}

test("repository detail exposes pushed_at separately from updated_at and true issue count", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/repos/meta-owner/meta-detail") {
      return mockResponse(200, repoPayload({ name: "meta-detail", full_name: "meta-owner/meta-detail" }), { ...RATE_HEADERS, etag: '"meta-detail"' });
    }
    if (parsed.pathname === "/search/issues") {
      // 100 open_issues_count includes PRs; only 42 are real issues.
      return mockResponse(200, { total_count: 42, incomplete_results: false }, RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };

  try {
    const result = response();
    await getRepository({ params: { owner: "meta-owner", repo: "meta-detail" }, query: {} }, result);

    assert.equal(result.statusCode, 200);
    const repository = result.body.repository;
    // The bug this guards: UPDATED must be the last code push, not the last
    // metadata activity (2026-12-12 above) and not a cache timestamp.
    assert.equal(repository.pushedAt, "2024-08-20T23:54:42Z");
    assert.equal(repository.updatedAt, "2026-12-12T12:18:04Z");
    assert.equal(repository.createdAt, "2011-01-26T19:01:12Z");
    assert.equal(repository.stars, 4067);
    assert.equal(repository.forks, 10);
    // subscribers_count is 0: the old `|| watchers_count` fallback reported
    // the star count (4067) as watchers.
    assert.equal(repository.watchers, 0);
    assert.equal(repository.openIssues, 42);
    assert.equal(repository.size, 2048);
    assert.equal(repository.defaultBranch, "main");
    assert.equal(repository.visibility, "public");
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "meta-owner", repository: "meta-detail" });
  }
});

test("issue-count search failure falls back to open_issues_count", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/repos/meta-owner/meta-fallback") {
      return mockResponse(200, repoPayload({ name: "meta-fallback", full_name: "meta-owner/meta-fallback" }), { ...RATE_HEADERS, etag: '"meta-fallback"' });
    }
    if (parsed.pathname === "/search/issues") {
      return mockResponse(500, { message: "Upstream error" }, RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };

  try {
    const result = response();
    await getRepository({ params: { owner: "meta-owner", repo: "meta-fallback" }, query: {} }, result);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.repository.openIssues, 100);
    assert.equal(result.body.repository.pushedAt, "2024-08-20T23:54:42Z");
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "meta-owner", repository: "meta-fallback" });
  }
});

test("repository list never substitutes the star count for a missing watcher count", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/users/meta-owner/repos") {
      // The real list endpoint omits subscribers_count entirely.
      const item = repoPayload({ name: "listed", full_name: "meta-owner/listed" });
      delete item.subscribers_count;
      return mockResponse(200, [item], RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };

  try {
    const result = response();
    await getUserRepositories({ params: { username: "meta-owner" }, query: {} }, result);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.repositories.length, 1);
    const repository = result.body.repositories[0];
    assert.equal(repository.watchers, null);
    assert.equal(repository.pushedAt, "2024-08-20T23:54:42Z");
    assert.equal(repository.stars, 4067);
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "meta-owner" });
  }
});

test("a repository that was never pushed reports an empty pushedAt, not a fabricated date", async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/repos/meta-owner/meta-empty") {
      return mockResponse(
        200,
        repoPayload({ name: "meta-empty", full_name: "meta-owner/meta-empty", pushed_at: null, subscribers_count: 3 }),
        { ...RATE_HEADERS, etag: '"meta-empty"' },
      );
    }
    if (parsed.pathname === "/search/issues") {
      return mockResponse(200, { total_count: 0, incomplete_results: false }, RATE_HEADERS);
    }
    throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
  };

  try {
    const result = response();
    await getRepository({ params: { owner: "meta-owner", repo: "meta-empty" }, query: {} }, result);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.repository.pushedAt, "");
    assert.equal(result.body.repository.watchers, 3);
    assert.equal(result.body.repository.openIssues, 0);
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "meta-owner", repository: "meta-empty" });
  }
});
