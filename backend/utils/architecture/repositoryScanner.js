const { getCachedDerived, cacheDerived } = require("../../services/githubService");
const { isManifest, roleForPath } = require("./fileClassifier");
const { buildArchitecture, ANALYSIS_VERSION } = require("./architectureBuilder");
const { generateAiArchitecture } = require("./aiArchitectureService");
const { readSnapshotFiles } = require("../../services/repositorySnapshotService");

const MAX_FILES = 150;
const MAX_FILE_SIZE = 180 * 1024;

function architectureCacheKey(owner, repo, branch, commitSha) {
  return `architecture:v${ANALYSIS_VERSION}:${owner}/${repo}@${branch}:${commitSha}`;
}

function fileSize(file) {
  const declared = Number(file.size);
  const contentBytes = Buffer.byteLength(
    String(file.content || ""),
    "utf8"
  );

  return Math.max(
    Number.isFinite(declared) && declared > 0 ? declared : 0,
    contentBytes
  );
}

function priority(file) {
  const role = roleForPath(file.path);
  const size = fileSize(file);

  return (
    (isManifest(file.path) ? 100 : 0) +
    (role !== "Source file" ? 30 : 0) +
    (/^(src|app|server|backend|frontend|client)\//.test(file.path) ? 10 : 0) -
    Math.min(size, MAX_FILE_SIZE) / MAX_FILE_SIZE
  );
}

async function getLatestCachedArchitecture(owner, repo, branch) {
  const cleanOwner = String(owner || "").toLowerCase();
  const cleanRepo = String(repo || "").toLowerCase();
  const GitHubCache = require("../../models/GitHubCache");
  const { isDatabaseConnected } = require("../../config/db");
  if (!isDatabaseConnected()) return null;
  const entry = await GitHubCache.findOne({
    resourceType: "architecture",
    owner: { $regex: new RegExp(`^${cleanOwner}$`, "i") },
    repository: { $regex: new RegExp(`^${cleanRepo}$`, "i") },
    branch,
  }).sort({ updatedAt: -1, createdAt: -1 }).lean();
  return entry?.payload || null;
}

function generateMetadataArchitecture(treeItems = []) {
  const nodes = [];
  const edges = [];
  const technologies = new Set();
  const layers = new Map();

  const paths = treeItems.map((item) => item.path);
  const hasFrontend = paths.some((p) => /^(frontend|client|src|web|app)/i.test(p));
  const hasBackend = paths.some((p) => /^(backend|server|api)/i.test(p));
  const hasPackageJson = paths.some((p) => /package\.json$/i.test(p));
  const hasDocker = paths.some((p) => /dockerfile|docker-compose/i.test(p));

  if (hasFrontend) {
    technologies.add("Frontend");
    nodes.push({
      id: "node-frontend-root",
      label: "Frontend Client",
      type: "frontend",
      role: "Client UI / Components",
      confidence: "medium",
    });
  }

  if (hasBackend) {
    technologies.add("Backend");
    nodes.push({
      id: "node-backend-root",
      label: "Backend Service",
      type: "backend",
      role: "API / Server",
      confidence: "medium",
    });
  }

  if (hasFrontend && hasBackend) {
    edges.push({
      id: "edge-frontend-backend",
      source: "node-frontend-root",
      target: "node-backend-root",
      relationship: "HTTP / API Calls",
    });
  }

  if (paths.some((p) => /mongo|db|prisma|postgres|sql|database/i.test(p))) {
    technologies.add("Database");
    nodes.push({
      id: "node-db-root",
      label: "Database Layer",
      type: "database",
      role: "Data Persistence",
      confidence: "medium",
    });
    if (hasBackend) {
      edges.push({
        id: "edge-backend-db",
        source: "node-backend-root",
        target: "node-db-root",
        relationship: "Queries & Transactions",
      });
    }
  }

  if (!nodes.length) {
    nodes.push({
      id: "node-app-root",
      label: "Application Core",
      type: "module",
      role: "Repository Source",
      confidence: "medium",
    });
  }

  return {
    summary: "Preliminary architecture inferred from repository tree structure. Deep component analysis is syncing...",
    technologies: Array.from(technologies),
    views: {
      system: { nodes, edges },
      requestFlow: { nodes, edges },
      dependency: { nodes, edges },
      changeImpact: { nodes, edges },
    },
    modules: nodes.map((n) => ({ name: n.label, path: n.label, responsibility: n.role })),
    routes: [],
  };
}

async function scanRepository(owner, repo, branch, knownSnapshot = null) {
  const start = Date.now();
  const commitSha = knownSnapshot?.commitSha || "";

  // 1. FAST PATH: If commitSha is known, check persistent/memory cache FIRST before touching GridFS!
  if (commitSha) {
    const cacheKey = architectureCacheKey(owner, repo, branch, commitSha);
    const cached = await getCachedDerived(cacheKey);
    if (cached) {
      console.log(`[Architecture] Cache HIT in ${Date.now() - start}ms for ${owner}/${repo}@${branch}:${commitSha.slice(0, 7)}`);
      return { ...cached, commitSha };
    }
  }

  // 2. Read snapshot metadata and files
  const tRead = Date.now();
  const {
    snapshot,
    files: storedFiles = [],
  } = await readSnapshotFiles(
    owner,
    repo,
    branch,
    commitSha
  );
  console.log(`[Architecture] Snapshot read took ${Date.now() - tRead}ms (files: ${storedFiles.length})`);

  // 3. If exact commit snapshot is not ready yet, return previous cached architecture or metadata preview
  if (!snapshot) {
    const previous = await getLatestCachedArchitecture(owner, repo, branch);
    if (previous) {
      console.log(`[Architecture] Serving stale cached architecture in ${Date.now() - start}ms while syncing latest commit`);
      return {
        ...previous,
        syncing: true,
        stale: true,
        summary: "Displaying cached architecture. Refreshing with latest commit in the background...",
      };
    }

    // If no previous architecture was ever cached, quickly generate evidence-based structural overview from Git tree
    try {
      const { githubRequest } = require("../../services/githubService");
      const tree = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}`, {}, { priority: "interactive" });
      if (tree?.tree?.length) {
        const metadataArch = generateMetadataArchitecture(tree.tree);
        return {
          ...metadataArch,
          repository: { owner, repo },
          branch,
          analyzedAt: new Date().toISOString(),
          syncing: true,
          initial: true,
          limits: { maxFiles: MAX_FILES, analyzed: tree.tree.length },
        };
      }
    } catch {
      // Fallback to empty buildArchitecture if tree fetch fails
    }

    const analysis = buildArchitecture([]);

    return {
      ...analysis,
      repository: { owner, repo },
      branch,
      analyzedAt: new Date().toISOString(),
      syncing: true,
      summary:
        "Source snapshot is syncing. Architecture will appear when the local snapshot is ready.",
      truncated: false,
      limits: {
        maxFiles: MAX_FILES,
        analyzed: 0,
      },
    };
  }

  // 4. Double check cache with resolved snapshot commitSha
  const resolvedCacheKey = architectureCacheKey(
    owner,
    repo,
    branch,
    snapshot.commitSha
  );

  const cached = await getCachedDerived(resolvedCacheKey);
  if (cached) {
    console.log(`[Architecture] Cache HIT (after snapshot resolution) in ${Date.now() - start}ms`);
    return { ...cached, commitSha: snapshot.commitSha };
  }

  // 5. Select the most useful files for architecture analysis
  const tBuild = Date.now();
  const loaded = storedFiles
    .filter(
      (file) =>
        file &&
        file.content !== undefined &&
        fileSize(file) <= MAX_FILE_SIZE
    )
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, MAX_FILES);

  // Build architecture from the selected repository files
  const analysis = buildArchitecture(loaded);
  const aiInsights = await generateAiArchitecture({
    owner,
    repo,
    branch,
    analysis,
    files: loaded,
  }).catch(() => null);
  console.log(`[Architecture] Analysis computed in ${Date.now() - tBuild}ms for ${loaded.length} files (AI: ${aiInsights ? "yes" : "no"})`);

  const result = {
    ...analysis,
    aiInsights,
    repository: { owner, repo },
    branch,
    // Every analysis is tied to the exact revision it was generated from.
    commitSha: snapshot.commitSha,
    analyzedAt: new Date().toISOString(),

    // Indicates whether some repository files were not analyzed
    truncated: Boolean(
      snapshot.truncated || storedFiles.length > loaded.length
    ),

    limits: {
      maxFiles: MAX_FILES,
      analyzed: loaded.length,
    },
  };

  // Store the derived architecture result
  await cacheDerived(resolvedCacheKey, result, {
    resourceType: "architecture",
    owner,
    repository: repo,
    branch,
    sha: snapshot.commitSha,
  });

  console.log(`[Architecture] Full pipeline completed and cached in ${Date.now() - start}ms`);
  return result;
}

module.exports = {
  scanRepository,
  architectureCacheKey,
};