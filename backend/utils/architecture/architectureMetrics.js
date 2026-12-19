function findCycles(edges) {
  const next = new Map(); edges.forEach(({ source, target }) => next.set(source, [...(next.get(source) || []), target]));
  const cycles = []; const visited = new Set(); const stack = []; const active = new Set(); const fingerprints = new Set();
  const visit = (node) => {
    if (active.has(node)) {
      const cycle = [...stack.slice(stack.indexOf(node)), node];
      const key = [...new Set(cycle)].sort().join("|");
      if (!fingerprints.has(key)) { fingerprints.add(key); cycles.push(cycle); }
      return;
    }
    if (visited.has(node)) return;
    visited.add(node); active.add(node); stack.push(node);
    (next.get(node) || []).forEach(visit);
    stack.pop(); active.delete(node);
  };
  [...next.keys()].forEach(visit);
  return cycles;
}

function calculateMetrics({ files, modules, dependencyEdges, components }) {
  const cycles = findCycles(dependencyEdges);
  return {
    modules: modules.length,
    components: components.size,
    dependencies: dependencyEdges.length,
    filesAnalyzed: files.length,
    circularDependencies: cycles.length,
    cycles,
  };
}
module.exports = { calculateMetrics, findCycles };
