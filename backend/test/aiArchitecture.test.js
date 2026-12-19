const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateAiArchitecture,
  buildCompactContext,
  isSensitivePath,
} = require("../utils/architecture/aiArchitectureService");

test("validateAiArchitecture rejects hallucinated node IDs and file paths while marking AI data inferred", () => {
  const analysis = {
    views: {
      system: {
        nodes: [
          { id: "system-api-routes", label: "API routes", type: "routes", role: "Routes", files: ["backend/routes/userRoutes.js"] },
          { id: "system-controllers", label: "Controllers", type: "controller", role: "Controllers", files: ["backend/controllers/userController.js"] },
        ],
        edges: [],
      },
    },
  };

  const validFiles = new Set([
    "backend/routes/userRoutes.js",
    "backend/controllers/userController.js",
  ]);

  const rawAi = {
    summary: "Handles user API routing and controller dispatch.",
    componentDescriptions: {
      "system-api-routes": "Routes HTTP requests.",
      "invented-node-id": "Should be discarded.",
    },
    workflows: [
      {
        id: "user-search",
        name: "User Search",
        description: "Fetches user profile",
        steps: [
          { nodeId: "system-api-routes", action: "Receives GET /api/users/:username", files: ["backend/routes/userRoutes.js", "fake/invented.js"] },
          { nodeId: "invented-node", action: "Should be dropped" },
          { nodeId: "system-controllers", action: "Validates and responds", files: ["backend/controllers/userController.js"] },
        ],
      },
    ],
    dataFlows: [
      { from: "system-api-routes", to: "system-controllers", label: "dispatches" },
      { from: "system-api-routes", to: "fake-db", label: "should be dropped" },
    ],
  };

  const validated = validateAiArchitecture(rawAi, analysis, validFiles);
  assert.equal(validated.confidence, "inferred");
  assert.equal(validated.source, "ai");
  assert.equal(validated.componentDescriptions["invented-node-id"], undefined);
  assert.equal(validated.componentDescriptions["system-api-routes"], "Routes HTTP requests.");

  assert.equal(validated.workflows.length, 1);
  assert.equal(validated.workflows[0].steps.length, 2);
  assert.deepEqual(validated.workflows[0].steps[0].files, ["backend/routes/userRoutes.js"]);

  assert.equal(validated.dataFlows.length, 1);
  assert.equal(validated.dataFlows[0].to, "system-controllers");
});

test("buildCompactContext excludes sensitive .env and credential files", () => {
  assert.equal(isSensitivePath("backend/.env"), true);
  assert.equal(isSensitivePath("config/private_key.pem"), true);
  assert.equal(isSensitivePath("backend/server.js"), false);

  const ctx = buildCompactContext({
    owner: "octocat",
    repo: "app",
    branch: "main",
    analysis: {
      technologies: ["Express"],
      views: {
        system: {
          nodes: [
            { id: "n1", label: "Config", type: "utility", files: ["backend/.env", "backend/config/db.js"] },
          ],
          edges: [],
        },
      },
    },
    files: [
      { path: "backend/.env", content: "GEMINI_API_KEY=secret" },
      { path: "README.md", content: "# App" },
    ],
  });

  assert.deepEqual(ctx.nodes[0].files, ["backend/config/db.js"]);
});
