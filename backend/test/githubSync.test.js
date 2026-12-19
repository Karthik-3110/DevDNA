const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  githubRequest,
  getCacheEntryMeta,
  getGitHubDiagnostics,
  invalidateCacheByScope,
} = require("../services/githubService");
const {
  handleGitHubWebhook,
  verifyWebhookSignature,
} = require("../controllers/webhookController");

function mockResponse(status, body = {}, headers = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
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

test("conditional ETag If-None-Match reuses stored data on 304 and updates on 200", async () => {
  const originalFetch = global.fetch;
  const calls = [];

  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {} });
    if (calls.length === 1) {
      return mockResponse(
        200,
        { login: "sync-tester", followers: 10 },
        { etag: 'W/"etag-v1"', "last-modified": "Mon, 01 Jan 2026 00:00:00 GMT" },
      );
    }
    if (calls.length === 2) {
      return mockResponse(304, null, { etag: 'W/"etag-v1"' });
    }
    return mockResponse(
      200,
      { login: "sync-tester", followers: 25 },
      { etag: 'W/"etag-v2"' },
    );
  };

  try {
    const first = await githubRequest("/users/sync-tester", {}, { noCache: false });
    assert.equal(first.followers, 10);

    const before304 = getGitHubDiagnostics().notModifiedHits;
    const second = await githubRequest("/users/sync-tester", {}, { revalidate: true });
    assert.equal(second.followers, 10);
    assert.equal(calls[1].headers["If-None-Match"], 'W/"etag-v1"');
    assert.equal(getGitHubDiagnostics().notModifiedHits, before304 + 1);

    const third = await githubRequest("/users/sync-tester", {}, { revalidate: true });
    assert.equal(third.followers, 25);

    const meta = await getCacheEntryMeta("/users/sync-tester");
    assert.equal(meta.etag, 'W/"etag-v2"');
    assert.equal(meta.syncStatus, "updated");
    assert.ok(meta.lastSyncedAt);
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "sync-tester" });
  }
});

test("failed revalidation preserves valid cached payload", async () => {
  const originalFetch = global.fetch;
  let step = 0;

  global.fetch = async () => {
    step += 1;
    if (step === 1) {
      return mockResponse(200, { id: 99, name: "keep-valid" }, { etag: '"keep-v1"' });
    }
    return mockResponse(500, { message: "Upstream error" }, {});
  };

  try {
    const initial = await githubRequest("/repos/keep-owner/keep-valid");
    assert.equal(initial.name, "keep-valid");

    await assert.rejects(
      () => githubRequest("/repos/keep-owner/keep-valid", {}, { revalidate: true }),
      (err) => err && err.status === 500,
    );

    // Fallback read with allowStaleOnFailure still serves valid cached data
    const fallback = await githubRequest("/repos/keep-owner/keep-valid", {}, { revalidate: true, allowStaleOnFailure: true });
    assert.equal(fallback.name, "keep-valid");
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "keep-owner", repository: "keep-valid" });
  }
});

test("GitHub webhook verifies HMAC-SHA256 signature and invalidates pushed repository cache", async () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.GITHUB_WEBHOOK_SECRET;
  process.env.GITHUB_WEBHOOK_SECRET = "test_webhook_secret";

  global.fetch = async () => mockResponse(200, [{ sha: "abc123" }], { etag: '"c1"' });

  try {
    await githubRequest("/repos/hook-owner/hook-repo/commits", { sha: "main" });
    assert.ok(await getCacheEntryMeta("/repos/hook-owner/hook-repo/commits", { sha: "main" }));

    const payload = {
      ref: "refs/heads/main",
      after: "def456",
      repository: { name: "hook-repo", owner: { login: "hook-owner" }, default_branch: "main" },
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const validSig = `sha256=${crypto.createHmac("sha256", "test_webhook_secret").update(rawBody).digest("hex")}`;

    assert.equal(verifyWebhookSignature(rawBody, validSig, "test_webhook_secret"), true);
    assert.equal(verifyWebhookSignature(rawBody, "sha256=bad", "test_webhook_secret"), false);

    let statusCode = 200;
    let jsonBody = null;
    await handleGitHubWebhook(
      {
        headers: {
          "x-github-event": "push",
          "x-github-delivery": "deliv-1",
          "x-hub-signature-256": validSig,
        },
        body: payload,
        rawBody,
      },
      {
        status(code) { statusCode = code; return this; },
        json(data) { jsonBody = data; return this; },
      },
    );

    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.branch, "main");
    assert.equal(await getCacheEntryMeta("/repos/hook-owner/hook-repo/commits", { sha: "main" }), null);
  } finally {
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.GITHUB_WEBHOOK_SECRET;
    else process.env.GITHUB_WEBHOOK_SECRET = originalSecret;
    await invalidateCacheByScope({ owner: "hook-owner", repository: "hook-repo" });
  }
});

test("webhook refuses events without a configured secret and rejects unknown event types", async () => {
  const originalSecret = process.env.GITHUB_WEBHOOK_SECRET;
  delete process.env.GITHUB_WEBHOOK_SECRET;
  const makeRes = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  try {
    const unsigned = makeRes();
    await handleGitHubWebhook(
      { headers: { "x-github-event": "push" }, body: {}, rawBody: Buffer.from("{}") },
      unsigned,
    );
    assert.equal(unsigned.statusCode, 503);

    process.env.GITHUB_WEBHOOK_SECRET = "event_test_secret";
    const rawBody = Buffer.from("{}");
    const signature = `sha256=${crypto.createHmac("sha256", "event_test_secret").update(rawBody).digest("hex")}`;
    const missingEvent = makeRes();
    await handleGitHubWebhook(
      { headers: { "x-hub-signature-256": signature }, body: {}, rawBody },
      missingEvent,
    );
    assert.equal(missingEvent.statusCode, 400);

    const ignored = makeRes();
    await handleGitHubWebhook(
      {
        headers: { "x-github-event": "meta", "x-hub-signature-256": signature },
        body: {},
        rawBody,
      },
      ignored,
    );
    assert.equal(ignored.statusCode, 200);
    assert.equal(ignored.body.ignored, true);
  } finally {
    if (originalSecret === undefined) delete process.env.GITHUB_WEBHOOK_SECRET;
    else process.env.GITHUB_WEBHOOK_SECRET = originalSecret;
  }
});

test("syncs updated followers (3 -> 4), following, bio, website, and LinkedIn social link without mixing users", async () => {
  const originalFetch = global.fetch;
  let aliceFollowers = 3;
  let aliceFollowing = 2;

  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/users/alice-sync/social_accounts")) {
      return mockResponse(200, [{ provider: "linkedin", url: "https://www.linkedin.com/in/alice-sync" }], { etag: '"soc-a1"' });
    }
    if (u.includes("/users/alice-sync/repos")) {
      return mockResponse(200, [{ name: "app", language: "JavaScript", stargazers_count: 5, forks_count: 1 }], { etag: '"rep-a1"' });
    }
    if (u.includes("/users/alice-sync")) {
      return mockResponse(
        200,
        {
          id: 1001,
          login: "alice-sync",
          name: "Alice Sync",
          bio: aliceFollowers === 4 ? "Updated bio" : "Initial bio",
          blog: "alice.dev",
          followers: aliceFollowers,
          following: aliceFollowing,
          public_repos: 1,
        },
        { etag: `"u-a-${aliceFollowers}"` },
      );
    }
    if (u.includes("/users/bob-sync/social_accounts")) {
      return mockResponse(200, [], { etag: '"soc-b1"' });
    }
    if (u.includes("/users/bob-sync/repos")) {
      return mockResponse(200, [], { etag: '"rep-b1"' });
    }
    if (u.includes("/users/bob-sync")) {
      return mockResponse(200, { id: 2002, login: "bob-sync", followers: 99, following: 10, public_repos: 0 }, { etag: '"u-b1"' });
    }
    return mockResponse(404, { message: "Not Found" });
  };

  try {
    const { getUserProfile } = require("../controllers/userController");
    const makeRes = () => ({ statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });

    const r1 = await getUserProfile({ params: { username: "alice-sync" }, query: {}, ip: "127.0.0.1" }, makeRes());
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.body.githubId, 1001);
    assert.equal(r1.body.followers, 3);
    assert.equal(r1.body.blog, "https://alice.dev");
    assert.equal(r1.body.socialAccounts[0].provider, "linkedin");
    assert.equal(r1.body.socialAccounts[0].url, "https://www.linkedin.com/in/alice-sync");

    const rBob = await getUserProfile({ params: { username: "bob-sync" }, query: {}, ip: "127.0.0.1" }, makeRes());
    assert.equal(rBob.body.followers, 99);
    assert.equal(rBob.body.socialAccounts.length, 0);

    aliceFollowers = 4;
    aliceFollowing = 5;
    const r2 = await getUserProfile({ params: { username: "alice-sync" }, query: { refresh: "true" }, ip: "127.0.0.1" }, makeRes());
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.body.followers, 4);
    assert.equal(r2.body.following, 5);
    assert.equal(r2.body.bio, "Updated bio");
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "alice-sync" });
    await invalidateCacheByScope({ owner: "bob-sync" });
  }
});
