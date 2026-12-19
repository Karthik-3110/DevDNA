const assert = require("node:assert/strict");
const test = require("node:test");

const {
  planSnapshotFiles,
  isCompareComplete,
  detectBranchChange,
} = require("../utils/snapshotPlanner");

test("snapshot planning reuses unchanged and renamed blobs while fetching only changed files", () => {
  const treeEntries = [
    { type: "blob", path: "src/a.js", sha: "a1", size: 10 },
    { type: "blob", path: "src/new.js", sha: "n1", size: 20 },
    { type: "blob", path: "src/moved.js", sha: "m1", size: 30 },
    { type: "blob", path: "src/mod.js", sha: "mod2", size: 12 },
    { type: "tree", path: "src", sha: "tree-sha" },
  ];
  const previousFiles = [
    { path: "src/a.js", sha: "a1", size: 10, storageId: "storage-a" },
    { path: "src/old.js", sha: "m1", size: 30, storageId: "storage-m" },
    { path: "src/mod.js", sha: "mod1", size: 12, storageId: "storage-mod-old" },
    { path: "src/deleted.js", sha: "d1", size: 5, storageId: "storage-d" },
  ];

  const plan = planSnapshotFiles({ treeEntries, previousFiles });

  assert.equal(plan.candidates.length, 4);
  assert.deepEqual(
    plan.reuse.map((item) => item.path).sort(),
    ["src/a.js", "src/moved.js"],
  );
  assert.equal(plan.reuse.find((item) => item.path === "src/moved.js").storageId, "storage-m");
  assert.deepEqual(plan.fetch.map((file) => file.path).sort(), ["src/mod.js", "src/new.js"]);
  assert.deepEqual(plan.renamed, [{ from: "src/old.js", to: "src/moved.js", sha: "m1" }]);
  assert.deepEqual(plan.deleted.sort(), ["src/deleted.js", "src/old.js"]);
  assert.equal(plan.counts.unchanged, 1);
  assert.equal(plan.counts.modified, 1);
  assert.equal(plan.counts.added, 2);
});

test("snapshot planning respects the candidate filter so excluded files never enter the active tree", () => {
  const plan = planSnapshotFiles({
    treeEntries: [
      { type: "blob", path: "src/app.js", sha: "a1", size: 10 },
      { type: "blob", path: "dist/app.min.js", sha: "b1", size: 10 },
    ],
    previousFiles: [],
    isCandidate: (file) => !file.path.startsWith("dist/"),
  });
  assert.deepEqual(plan.candidates.map((file) => file.path), ["src/app.js"]);
  assert.deepEqual(plan.fetch.map((file) => file.path), ["src/app.js"]);
});

test("compare responses are only trusted while complete, ahead, and below the 300 file cap", () => {
  assert.equal(isCompareComplete({ status: "ahead", files: [] }), true);
  assert.equal(isCompareComplete({ status: "identical", files: [] }), true);
  assert.equal(isCompareComplete({ status: "diverged", files: [] }), false);
  assert.equal(isCompareComplete({ status: "ahead" }), false);
  assert.equal(isCompareComplete({ status: "ahead", files: new Array(300).fill({}) }), false);
  assert.equal(isCompareComplete({ status: "ahead", files: [], truncated: true }), false);
});

test("branch change detection compares against the active commit and reports retry-pending targets", () => {
  const changed = detectBranchChange({ activeCommitSHA: "old", latestCommitSHA: "old" }, "new");
  assert.equal(changed.changed, true);
  assert.equal(changed.firstSync, false);

  const unchanged = detectBranchChange({ activeCommitSHA: "same", latestCommitSHA: "same" }, "same");
  assert.equal(unchanged.changed, false);

  const retry = detectBranchChange({ activeCommitSHA: "old", latestCommitSHA: "failed-target" }, "failed-target");
  assert.equal(retry.changed, true);
  assert.equal(retry.retryPending, true);

  const first = detectBranchChange(null, "first");
  assert.equal(first.firstSync, true);
  assert.equal(first.changed, true);
});
