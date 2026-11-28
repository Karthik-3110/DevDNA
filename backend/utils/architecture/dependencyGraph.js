const { parseSymbols } = require("./dependencyParser");

const IMPACT_THRESHOLDS = {
  critical: 20,
  high: 10,
  medium: 3,
};

function unique(values) {
  return [...new Set(values)];
}

function reachableFrom(startId, adjacency) {
  const visited = new Set();
  const queue = [...(adjacency.get(startId) || [])];

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (!current || current === startId || visited.has(current)) continue;

    visited.add(current);
    for (const next of adjacency.get(current) || []) {
      if (next !== startId && !visited.has(next)) queue.push(next);
    }
  }

  return [...visited];
}

function impactRadius(score) {
  if (score >= IMPACT_THRESHOLDS.critical) return "Critical";
  if (score >= IMPACT_THRESHOLDS.high) return "High";
  if (score >= IMPACT_THRESHOLDS.medium) return "Medium";
  return "Low";
}

// Tarjan's strongly-connected-components algorithm. A component is circular
// only if it contains more than one node or a real self-import edge.
function findStronglyConnectedComponents(nodeIds, adjacency) {
  let nextIndex = 0;
  const indexById = new Map();
  const lowLinkById = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];

  function visit(nodeId) {
    indexById.set(nodeId, nextIndex);
    lowLinkById.set(nodeId, nextIndex);
    nextIndex += 1;

    stack.push(nodeId);
    onStack.add(nodeId);

    for (const target of adjacency.get(nodeId) || []) {
      if (!indexById.has(target)) {
        visit(target);
        lowLinkById.set(
          nodeId,
          Math.min(lowLinkById.get(nodeId), lowLinkById.get(target))
        );
      } else if (onStack.has(target)) {
        lowLinkById.set(
          nodeId,
          Math.min(lowLinkById.get(nodeId), indexById.get(target))
        );
      }
    }

    if (lowLinkById.get(nodeId) === indexById.get(nodeId)) {
      const component = [];
      let current;

      do {
        current = stack.pop();
        onStack.delete(current);
        component.push(current);
      } while (current !== nodeId);

      components.push(component);
    }
  }

  nodeIds.forEach((nodeId) => {
    if (!indexById.has(nodeId)) visit(nodeId);
  });

  return components;
}

// Produce one actual directed cycle path for each cyclic SCC. The last ID
// repeats the first so the sequence is a verifiable closed path.
function findCyclePath(component, adjacency) {
  const members = new Set(component);
  const visited = new Set();
  const activeIndex = new Map();
  const stack = [];

  function visit(nodeId) {
    visited.add(nodeId);
    activeIndex.set(nodeId, stack.length);
    stack.push(nodeId);

    for (const target of adjacency.get(nodeId) || []) {
      if (!members.has(target)) continue;

      if (activeIndex.has(target)) {
        return [...stack.slice(activeIndex.get(target)), target];
      }

      if (!visited.has(target)) {
        const found = visit(target);
        if (found) return found;
      }
    }

    stack.pop();
    activeIndex.delete(nodeId);
    return null;
  }

  for (const nodeId of component) {
    if (!visited.has(nodeId)) {
      const found = visit(nodeId);
      if (found) return found;
    }
  }

  return [];
}

function findCycles(files, adjacency) {
  const nodeIds = files.map((file) => file.id);
  const components = findStronglyConnectedComponents(nodeIds, adjacency);
  const fileById = new Map(files.map((file) => [file.id, file]));

  return components
    .filter((component) => {
      if (component.length > 1) return true;
      const onlyNode = component[0];
      return (adjacency.get(onlyNode) || new Set()).has(onlyNode);
    })
    .map((component, index) => {
      const cyclePath = findCyclePath(component, adjacency);
      const pathWithoutClose = cyclePath.length > 1
        ? cyclePath.slice(0, -1)
        : component;

      return {
        id: `cycle-${index}`,
        size: pathWithoutClose.length,
        nodeIds: pathWithoutClose,
        closedNodeIds: cyclePath,
        componentNodeIds: component,
        files: pathWithoutClose.map(
          (id) => fileById.get(id)?.name || id
        ),
      };
    });
}

function buildAdjacency(files, validDependencies) {
  const dependsOn = new Map(files.map((file) => [file.id, new Set()]));
  const usedBy = new Map(files.map((file) => [file.id, new Set()]));

  validDependencies.forEach((edge) => {
    dependsOn.get(edge.source).add(edge.target);
    usedBy.get(edge.target).add(edge.source);
  });

  return { dependsOn, usedBy };
}

function buildModuleGraph(modules, files, validDependencies) {
  const moduleByFilePath = new Map();
  modules.forEach((module) => {
    (module.files || []).forEach((filePath) => {
      moduleByFilePath.set(filePath, module.id);
    });
  });

  const fileById = new Map(files.map((file) => [file.id, file]));
  const pairEvidence = new Map();

  validDependencies.forEach((edge) => {
    const sourceFile = fileById.get(edge.source);
    const targetFile = fileById.get(edge.target);
    if (!sourceFile || !targetFile) return;

    const sourceModule = moduleByFilePath.get(sourceFile.path);
    const targetModule = moduleByFilePath.get(targetFile.path);

    // Dependencies within one folder remain represented at file level.
    if (!sourceModule || !targetModule || sourceModule === targetModule) return;

    const key = `${sourceModule}\u0000${targetModule}`;
    const record = pairEvidence.get(key) || {
      source: sourceModule,
      target: targetModule,
      fileImports: [],
    };

    record.fileImports.push({
      source: sourceFile.path,
      target: targetFile.path,
      specifier: edge.importSpecifier || "",
      kind: edge.importKind || "import",
    });

    pairEvidence.set(key, record);
  });

  const moduleEdges = [...pairEvidence.values()].map((record) => ({
    id: `module-${record.source}-${record.target}`,
    source: record.source,
    target: record.target,
    relationship: "imports",
    confidence: "high",
    importCount: record.fileImports.length,
    evidence: record.fileImports.slice(0, 20),
  }));

  const moduleDependsOn = new Map(modules.map((module) => [module.id, new Set()]));
  const moduleUsedBy = new Map(modules.map((module) => [module.id, new Set()]));

  moduleEdges.forEach((edge) => {
    moduleDependsOn.get(edge.source)?.add(edge.target);
    moduleUsedBy.get(edge.target)?.add(edge.source);
  });

  const enrichedModules = modules.map((module) => {
    const directDependencies = [...(moduleDependsOn.get(module.id) || [])];
    const directDependents = [...(moduleUsedBy.get(module.id) || [])];
    const allDependents = reachableFrom(module.id, moduleUsedBy);
    const allDependencies = reachableFrom(module.id, moduleDependsOn);
    const score = allDependents.length;

    return {
      ...module,
      dependsOn: directDependencies,
      usedBy: directDependents,
      fanIn: directDependents.length,
      fanOut: directDependencies.length,
      directDependencies,
      indirectDependencies: allDependencies.filter(
        (id) => !directDependencies.includes(id)
      ),
      directDependents: directDependents.length,
      indirectDependents: allDependents.filter(
        (id) => !directDependents.includes(id)
      ).length,
      changeImpact: allDependents,
      impactScore: score,
      impactRadius: impactRadius(score),
      impactBasis: "Count of transitive dependent modules in the resolved import graph",
      coupling: directDependencies.length + directDependents.length,
    };
  });

  return { moduleEdges, modules: enrichedModules };
}

function buildDependencyView({
  files = [],
  dependencies = [],
  modules = [],
  cycles: _providedCycles = [],
  source = [],
  unresolvedImports = [],
  externalPackages = [],
} = {}) {
  const safeFiles = Array.isArray(files) ? files : [];
  const safeModules = Array.isArray(modules) ? modules : [];
  const safeSource = Array.isArray(source) ? source : [];
  const safeDependencies = Array.isArray(dependencies) ? dependencies : [];

  const fileIds = new Set(safeFiles.map((file) => file.id));
  const contentByPath = new Map(
    safeSource.map((file) => [file.path, file.content || ""])
  );

  // Only edges whose source and target are real analyzed files are accepted.
  // Self-imports are retained because they are real relationships and cycles.
  const seenEdges = new Set();
  const validDependencies = safeDependencies.filter((edge) => {
    if (!fileIds.has(edge?.source) || !fileIds.has(edge?.target)) return false;

    const key = `${edge.source}\u0000${edge.target}`;
    if (seenEdges.has(key)) return false;
    seenEdges.add(key);
    return true;
  });

  const { dependsOn, usedBy } = buildAdjacency(
    safeFiles,
    validDependencies
  );

  const enrichedFiles = safeFiles.map((file) => {
    const directDependencies = [...(dependsOn.get(file.id) || [])];
    const directDependents = [...(usedBy.get(file.id) || [])];
    const allDependencies = reachableFrom(file.id, dependsOn);
    const allDependents = reachableFrom(file.id, usedBy);
    const score = allDependents.length;
    const coupling = directDependencies.length + directDependents.length;

    return {
      ...file,
      dependsOn: directDependencies,
      usedBy: directDependents,
      fanIn: directDependents.length,
      fanOut: directDependencies.length,
      directDependencies,
      indirectDependencies: allDependencies.filter(
        (id) => !directDependencies.includes(id)
      ),
      directDependents: directDependents.length,
      indirectDependents: allDependents.filter(
        (id) => !directDependents.includes(id)
      ).length,
      changeImpact: allDependents,
      impactScore: score,
      impactRadius: impactRadius(score),
      impactBasis: "Count of transitive dependent files in the resolved import graph",
      coupling,
      // Import relationships alone cannot establish cyclomatic complexity.
      complexity: null,
      symbols: parseSymbols(contentByPath.get(file.path) || "", file.path),
    };
  });

  const { moduleEdges, modules: enrichedModules } = buildModuleGraph(
    safeModules,
    safeFiles,
    validDependencies
  );

  const cycles = findCycles(safeFiles, dependsOn);
  const fileById = new Map(safeFiles.map((file) => [file.id, file]));

  const highImpactFiles = enrichedFiles
    .filter((file) => file.impactScore > 0)
    .sort((a, b) =>
      b.impactScore - a.impactScore ||
      b.fanIn - a.fanIn ||
      a.path.localeCompare(b.path)
    )
    .slice(0, 10)
    .map((file) => ({
      id: file.id,
      name: file.name,
      path: file.path,
      role: file.role,
      fanIn: file.fanIn,
      fanOut: file.fanOut,
      impactScore: file.impactScore,
      impactRadius: file.impactRadius,
    }));

  const highImpactModules = enrichedModules
    .filter((module) => module.impactScore > 0)
    .sort((a, b) =>
      b.impactScore - a.impactScore ||
      b.fanIn - a.fanIn ||
      a.path.localeCompare(b.path)
    )
    .slice(0, 10)
    .map((module) => ({
      id: module.id,
      name: module.name,
      path: module.path,
      files: module.files,
      fanIn: module.fanIn,
      fanOut: module.fanOut,
      impactScore: module.impactScore,
      impactRadius: module.impactRadius,
    }));

  return {
    health: {
      filesAnalyzed: safeFiles.length,
      dependencies: validDependencies.length,
      modules: safeModules.length,
      circularCycles: cycles.length,
      unresolvedImports: Array.isArray(unresolvedImports)
        ? unresolvedImports.length
        : 0,
      externalPackages: Array.isArray(externalPackages)
        ? externalPackages.length
        : 0,
    },
    files: enrichedFiles,
    edges: validDependencies.map((edge) => ({
      ...edge,
      relationship: "imports",
      confidence: edge.confidence || "high",
    })),
    modules: enrichedModules,
    moduleEdges,
    cycles,
    highImpactFiles,
    highImpactModules,
    unresolvedImports: Array.isArray(unresolvedImports)
      ? unresolvedImports
      : [],
    externalPackages: Array.isArray(externalPackages)
      ? externalPackages
      : [],
    impactModel: {
      score: "Number of unique transitive dependents",
      radius: IMPACT_THRESHOLDS,
      note: "Impact estimates are based on the static resolved-import graph, not runtime execution or guaranteed change failures.",
    },
  };
}

module.exports = {
  buildDependencyView,
  findCycles,
  reachableFrom,
};
