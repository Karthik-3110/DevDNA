function findCycles(edges) {
  const next = new Map();
  edges.forEach((edge) => {
    if (!next.has(edge.source)) next.set(edge.source, []);
    next.get(edge.source).push(edge.target);
  });
  const cycles = []; const visited = new Set(); const trail = [];
  function visit(node, active) {
    if (active.has(node)) {
      const start = trail.indexOf(node);
      cycles.push([...trail.slice(start), node]);
      return;
    }
    if (visited.has(node) || cycles.length >= 4) return;
    visited.add(node); active.add(node); trail.push(node);
    (next.get(node) || []).forEach((target) => visit(target, active));
    trail.pop(); active.delete(node);
  }
  [...next.keys()].forEach((node) => visit(node, new Set()));
  return cycles;
}

function calculateMetrics({ files, modules, dependencyEdges, components }) {
  const cycles = findCycles(dependencyEdges);
  const averageDependencies = files.length ? dependencyEdges.length / files.length : 0;
  const hasSeparatedApps = components.has("frontend") && components.has("backend");
  const modularity = Math.min(100, Math.round((modules.length / Math.max(files.length, 1)) * 180));
  const dependencyHealth = Math.max(0, Math.round(100 - averageDependencies * 8 - cycles.length * 18));
  const layerSeparation = hasSeparatedApps ? 100 : components.size > 1 ? 70 : 50;
  const score = Math.round((modularity * 0.3) + (dependencyHealth * 0.4) + (layerSeparation * 0.3));
  return {
    architectureScore: Number.isFinite(score) ? score : null,
    modules: modules.length,
    components: components.size,
    dependencies: dependencyEdges.length,
    filesAnalyzed: files.length,
    circularDependencies: cycles.length,
    modularity,
    dependencyHealth,
    layerSeparation,
    cycles,
  };
}

module.exports = { calculateMetrics };
