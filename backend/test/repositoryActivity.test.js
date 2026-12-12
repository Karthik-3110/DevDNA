const assert = require("node:assert/strict");
const test = require("node:test");

process.env.NODE_ENV = "test";

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("returns GitHub-backed activity totals, heatmap dates, and commit details", async () => {
  const originalFetch = global.fetch;
  const requests = [];
  const firstSha = "a".repeat(40);
  const secondSha = "b".repeat(40);
  global.fetch = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed);
    let payload;
    if (parsed.pathname === "/repos/devdna-activity-test/dashboard") {
      payload = {
        id: 1,
        name: "dashboard",
        full_name: "devdna-activity-test/dashboard",
        owner: { login: "devdna-activity-test" },
        default_branch: "main",
        private: false,
        html_url: "https://github.com/devdna-activity-test/dashboard",
      };
    } else if (parsed.pathname === "/repos/devdna-activity-test/dashboard/commits") {
      payload = [
        { sha: firstSha, html_url: `https://github.com/devdna-activity-test/dashboard/commit/${firstSha}`, author: { login: "octocat", avatar_url: "https://example.test/octocat.png" }, commit: { message: "Ship activity dashboard", author: { name: "The Octocat", email: "octocat@example.test", date: "2026-11-27T11:00:00Z" } } },
        { sha: secondSha, html_url: `https://github.com/devdna-activity-test/dashboard/commit/${secondSha}`, author: { login: "hubot" }, commit: { message: "Set up repository", author: { name: "Hubot", email: "hubot@example.test", date: "2026-11-26T09:00:00Z" } } },
      ];
    } else if (parsed.pathname === `/repos/devdna-activity-test/dashboard/commits/${firstSha}`) {
      payload = { sha: firstSha, html_url: `https://github.com/devdna-activity-test/dashboard/commit/${firstSha}`, author: { login: "octocat", avatar_url: "https://example.test/octocat.png" }, commit: { message: "Ship activity dashboard", author: { name: "The Octocat", email: "octocat@example.test", date: "2026-11-27T11:00:00Z" } }, stats: { additions: 12, deletions: 3 }, files: [{ filename: "frontend/src/pages/RepositoryPage.jsx", status: "modified", additions: 12, deletions: 3 }] };
    } else if (parsed.pathname === `/repos/devdna-activity-test/dashboard/commits/${secondSha}`) {
      payload = { sha: secondSha, html_url: `https://github.com/devdna-activity-test/dashboard/commit/${secondSha}`, author: { login: "hubot" }, commit: { message: "Set up repository", author: { name: "Hubot", email: "hubot@example.test", date: "2026-11-26T09:00:00Z" } }, stats: { additions: 4, deletions: 0 }, files: [{ filename: "README.md", status: "added", additions: 4, deletions: 0 }] };
    } else {
      throw new Error(`Unexpected GitHub path: ${parsed.pathname}`);
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { etag: "activity-test", "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999", "x-ratelimit-reset": "9999999999" } });
  };

  try {
    const { getRepositoryActivity } = require("../controllers/repositoryController");
    const result = response();
    await getRepositoryActivity({ params: { owner: "devdna-activity-test", repo: "dashboard" }, query: { branch: "main", since: "2026-11-01", until: "2026-11-28", page: "1" } }, result);

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body.summary, { totalCommits: 2, activeDays: 2, contributors: 2, lastCommit: "2026-11-27T11:00:00Z" });
    assert.deepEqual(result.body.days, [{ date: "2026-11-27", count: 1 }, { date: "2026-11-26", count: 1 }]);
    assert.equal(result.body.commits[0].shortSha, "aaaaaaa");
    assert.equal(result.body.commits[0].changedFiles, 1);
    assert.equal(result.body.commits[0].additions, 12);
    assert.equal(result.body.commits[0].files[0].filename, "frontend/src/pages/RepositoryPage.jsx");
    const commitRequest = requests.find((item) => item.pathname === "/repos/devdna-activity-test/dashboard/commits");
    assert.ok(commitRequest);
    assert.equal(commitRequest.searchParams.get("sha"), "main");
    assert.equal(commitRequest.searchParams.get("since"), "2026-11-01T00:00:00.000Z");
  } finally {
    global.fetch = originalFetch;
  }
});
