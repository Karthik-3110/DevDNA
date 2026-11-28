const assert = require("node:assert/strict");
const test = require("node:test");
const { buildArchitecture } = require("../utils/architecture/architectureBuilder");
const { architectureCacheKey } = require("../utils/architecture/repositoryScanner");

function analyse(files) { return buildArchitecture(files.map(([path, content]) => ({ path, content, size: content.length }))); }

test("architecture uses confirmed imports, resolves aliases, and preserves import direction", () => {
  const result = analyse([
    ["package.json", JSON.stringify({ dependencies: { react: "1", vue: "1" } })],
    ["tsconfig.json", JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } })],
    ["src/App.jsx", "import React from 'react'; import Dashboard from '@/Dashboard'; export default Dashboard;"],
    ["src/Dashboard.jsx", "export default function Dashboard() {}"],
  ]);
  assert.deepEqual(result.technologies.sort(), ["JavaScript", "React"]);
  assert.equal(result.technologyEvidence.some((item) => item.name === "Vue" && item.confidence === "declared"), true);
  assert.equal(result.dependencies.length, 1);
  assert.equal(result.dependencies[0].importSource, "src/App.jsx");
  assert.equal(result.dependencies[0].resolvedTarget, "src/Dashboard.jsx");
  assert.equal(result.dependencyView.files.find((file) => file.path === "src/Dashboard.jsx").fanIn, 1);
  assert.equal(result.dependencyView.files.find((file) => file.path === "src/App.jsx").fanOut, 1);
});

test("records missing local imports, CommonJS and dynamic imports without inventing files", () => {
  const result = analyse([
    ["src/a.js", "const b = require('./b'); import('./c'); import './missing';"],
    ["src/b.js", "module.exports = {};"],
    ["src/c.js", "export default 1;"],
  ]);
  assert.equal(result.dependencies.length, 2);
  assert.equal(result.dependencies.some((edge) => edge.resolvedTarget === "src/b.js"), true);
  assert.equal(result.dependencies.some((edge) => edge.resolvedTarget === "src/c.js"), true);
  assert.deepEqual(result.unresolvedImports.map((item) => item.specifier), ["./missing"]);
  assert.equal(result.files.some((file) => /missing/.test(file.path)), false);
});

test("only actual cycles and evidence-backed system nodes are emitted", () => {
  const result = analyse([
    ["backend/routes/repositoryRoutes.js", "const controller = require('../controllers/repositoryController');"],
    ["backend/controllers/repositoryController.js", "const route = require('../routes/repositoryRoutes');"],
    ["README.md", "Vue Django Gemini MongoDB OpenAI"],
  ]);
  assert.equal(result.technologies.includes("Vue"), false);
  assert.equal(result.technologies.includes("Django"), false);
  assert.equal(result.metrics.circularDependencies, 1);
  assert.equal(result.views.system.nodes.some((node) => node.label === "User"), false);
  assert.equal(result.views.system.edges.every((edge) => edge.relationship === "imports"), true);
});

test("architecture cache keys are versioned and branch specific", () => {
  const main = architectureCacheKey("octo", "repo", "main", "abc1234");
  const feature = architectureCacheKey("octo", "repo", "feature", "abc1234");
  assert.match(main, /^architecture:v\d+:/);
  assert.notEqual(main, feature);
});
