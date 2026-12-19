const test = require("node:test");
const assert = require("node:assert/strict");

const {
  githubRequest,
  classifySyncError,
  getGitHubErrorPayload,
  invalidateCacheByScope,
  isStaleGitHubData,
} = require("../services/githubService");
const { syncRepository } = require("../services/githubSyncService");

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

// Run a test without a configured token so a mocked 401 cannot poison the
// in-process rejected-token guard for later tests in this file.
async function withoutToken(fn) {
  const original = process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_TOKEN;
  try {
    return await fn();
  } finally {
    if (original === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = original;
  }
}

test("classifySyncError maps every failure kind to an accurate status and message", () => {
  const cases = [
    [{ status: 401 }, "unauthorized", "authentication_failed", "GitHub authentication failed", true],
    [{ status: 403, rateLimited: false }, "unauthorized", "access_denied", "Access to this repository was denied", true],
    [{ status: 403, rateLimited: true }, "rate_limited", "rate_limited", "GitHub rate limit reached", false],
    [{ status: 429, rateLimited: true }, "rate_limited", "rate_limited", "GitHub rate limit reached", false],
    [{ status: 404 }, "not_found", "not_found", "Repository not found on GitHub", true],
    [{ networkError: true }, "network_error", "network_error", "Network connection to GitHub failed", false],
    [{ networkError: true, timedOut: true }, "network_error", "timeout", "GitHub request timed out", false],
    [{ status: 503, isGitHubError: true }, "temporarily_unavailable", "temporarily_unavailable", "GitHub is temporarily unavailable", false],
    [null, "internal_error", "internal_error", "Repository update failed due to an internal error", false],
  ];
  for (const [error, status, code, message, permanent] of cases) {
    const info = classifySyncError(error);
    assert.equal(info.status, status);
    assert.equal(info.code, code);
    assert.equal(info.message, message);
    assert.equal(info.permanent, permanent);
  }

  // Internal error text (e.g. database driver messages) must never be exposed.
  const internal = classifySyncError(new Error("Updating the path 'defaultBranch' would create a conflict at 'defaultBranch'"));
  assert.equal(internal.status, "internal_error");
  assert.ok(!internal.message.includes("defaultBranch"));
});

test("network failure preserves cached data and a later refresh recovers", async () => {
  const originalFetch = global.fetch;
  let step = 0;
  global.fetch = async () => {
    step += 1;
    if (step === 1) return mockResponse(200, { name: "v1" }, { ...RATE_HEADERS, etag: '"recover-v1"' });
    if (step === 2 || step === 3) throw new TypeError("fetch failed");
    return mockResponse(200, { name: "v2" }, { ...RATE_HEADERS, etag: '"recover-v2"' });
  };

  try {
    const first = await githubRequest("/repos/refresh-owner/recoverable");
    assert.equal(first.name, "v1");

    // Network is down: the valid cached payload is served (marked stale),
    // never replaced or deleted.
    const duringOutage = await githubRequest("/repos/refresh-owner/recoverable", {}, { revalidate: true, allowStaleOnFailure: true });
    assert.equal(duringOutage.name, "v1");
    assert.equal(isStaleGitHubData(duringOutage), true);

    // Network recovers: refresh succeeds and returns the new payload.
    const afterRecovery = await githubRequest("/repos/refresh-owner/recoverable", {}, { revalidate: true });
    assert.equal(afterRecovery.name, "v2");
    assert.equal(isStaleGitHubData(afterRecovery), false);
  } finally {
    global.fetch = originalFetch;
    await invalidateCacheByScope({ owner: "refresh-owner", repository: "recoverable" });
  }
});

test("network failure without cache is classified as a network error, not generic unavailability", async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  try {
    await assert.rejects(
      () => githubRequest("/repos/refresh-owner/no-cache-netfail"),
      (error) => {
        assert.equal(error.status, 503);
        assert.equal(error.networkError, true);
        assert.equal(classifySyncError(error).status, "network_error");
        assert.equal(classifySyncError(error).message, "Network connection to GitHub failed");
        assert.equal(getGitHubErrorPayload(error, "repository").message, "Network connection to GitHub failed. Please try again.");
        return true;
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("repository not found is classified distinctly and reported as 404", async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => mockResponse(404, { message: "Not Found" }, RATE_HEADERS);
  try {
    await assert.rejects(
      () => githubRequest("/repos/refresh-owner/missing-repo"),
      (error) => {
        assert.equal(error.status, 404);
        assert.equal(classifySyncError(error).status, "not_found");
        assert.equal(classifySyncError(error).code, "not_found");
        const payload = getGitHubErrorPayload(error, "repository");
        assert.equal(payload.status, 404);
        assert.equal(payload.message, "repository not found");
        return true;
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("403 without rate limiting is access denied, not a rate limit", async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => mockResponse(403, { message: "Resource not accessible by integration" }, RATE_HEADERS);
  try {
    await assert.rejects(
      () => githubRequest("/repos/refresh-owner/forbidden-repo"),
      (error) => {
        assert.equal(error.status, 403);
        assert.equal(error.rateLimited, false);
        assert.equal(classifySyncError(error).status, "unauthorized");
        assert.equal(classifySyncError(error).code, "access_denied");
        const payload = getGitHubErrorPayload(error, "repository");
        assert.equal(payload.status, 403);
        assert.equal(payload.message, "Access to this repository was denied.");
        return true;
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("GitHub authentication failure surfaces an accurate message and sync fails permanently", async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => mockResponse(401, { message: "Bad credentials" }, RATE_HEADERS);
  try {
    await withoutToken(async () => {
      await assert.rejects(
        () => githubRequest("/repos/refresh-owner/auth-fail"),
        (error) => {
          assert.equal(error.status, 401);
          assert.equal(error.message, "GitHub authentication failed");
          // Raw upstream detail stays server-side only.
          assert.equal(error.githubMessage, "Bad credentials");
          assert.equal(classifySyncError(error).code, "authentication_failed");
          assert.equal(classifySyncError(error).permanent, true);
          return true;
        },
      );

      // The full refresh path (identity resolution inside syncRepository)
      // fails the same way instead of reporting generic unavailability.
      await assert.rejects(
        () => syncRepository("refresh-owner", "auth-fail", "main"),
        (error) => {
          assert.equal(error.status, 401);
          assert.equal(error.permanent, true);
          assert.equal(classifySyncError(error).message, "GitHub authentication failed");
          return true;
        },
      );
    });
  } finally {
    global.fetch = originalFetch;
  }
});

// Runs last in this file: a real rate-limit response blocks the in-process
// limiter window, which would affect any later mocked request.
test("GitHub rate limiting is classified with its reset time", async () => {
  const originalFetch = global.fetch;
  const reset = Math.floor(Date.now() / 1000) + 1800;
  global.fetch = async () => mockResponse(
    403,
    { message: "API rate limit exceeded" },
    {
      "x-ratelimit-limit": "5000",
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": String(reset),
    },
  );
  try {
    await assert.rejects(
      () => githubRequest("/repos/refresh-owner/rate-limited"),
      (error) => {
        assert.equal(error.rateLimited, true);
        const info = classifySyncError(error);
        assert.equal(info.status, "rate_limited");
        assert.equal(info.code, "rate_limited");
        assert.equal(info.permanent, false);
        const payload = getGitHubErrorPayload(error, "repository");
        assert.equal(payload.status, 429);
        assert.equal(payload.rateLimited, true);
        assert.equal(payload.retryAt, new Date(reset * 1000).toISOString());
        return true;
      },
    );
  } finally {
    global.fetch = originalFetch;
  }
});
