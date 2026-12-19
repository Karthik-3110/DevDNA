const assert = require("node:assert/strict");
const test = require("node:test");

// This test deliberately runs without MongoDB. It verifies the in-process
// request coalescing that protects a newly searched profile before its first
// persistent cache write. Production persistence is covered by the models and
// is required by githubService when NODE_ENV is production.
process.env.NODE_ENV = "test";

test("coalesces simultaneous profile searches and paginates over 100 repositories", async () => {
  const requests = [];
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed);
    let payload;
    if (parsed.pathname === "/users/octocat") {
      payload = { login: "octocat", public_repos: 100 };
    } else if (parsed.pathname === "/users/octocat/repos") {
      payload = parsed.searchParams.get("page") === "1"
        ? Array.from({ length: 100 }, (_, index) => ({ name: `repo-${index}`, language: "JavaScript", updated_at: "2026-01-01T00:00:00Z" }))
        : [];
    } else {
      throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        etag: "test-etag",
        "x-ratelimit-limit": "5000",
        "x-ratelimit-remaining": "4999",
        "x-ratelimit-reset": "9999999999",
      },
    });
  };

  try {
    const { getUserProfile } = require("../controllers/userController");
    const request = { params: { username: "octocat" }, query: {}, ip: "127.0.0.1" };
    const response = () => ({
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    });
    const [first, second] = await Promise.all([getUserProfile(request, response()), getUserProfile(request, response())]);
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.equal(requests.filter((item) => item.pathname === "/users/octocat").length, 1);
    assert.equal(requests.filter((item) => item.pathname === "/users/octocat/repos" && item.searchParams.get("page") === "1").length, 1);
    assert.equal(requests.filter((item) => item.pathname === "/users/octocat/repos" && item.searchParams.get("page") === "2").length, 1);

    const beforeRepeat = requests.length;
    await getUserProfile(request, response());
    assert.equal(requests.length, beforeRepeat, "the GitHub response cache should satisfy the repeat search");
  } finally {
    global.fetch = originalFetch;
  }
});
