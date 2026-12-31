const FLOW_NODE_WIDTH=210,FLOW_NODE_HEIGHT=82;
function semanticLayerFor(node) {
  const type = String(node?.nodeType || node?.type || "").toLowerCase();
  const label = String(node?.label || "").toLowerCase();
  if (["user", "frontend", "application"].includes(type) || /\b(frontend|client|ui|pages?)\b/.test(label)) return 0;
  if (["api", "routes"].includes(type) || /\b(api|route|router|endpoint|express)\b/.test(label)) return 1;
  if (["backend", "controller", "service", "logic", "module", "feature"].includes(type) || /\b(controller|service|logic|backend|server)\b/.test(label)) return 2;
  if (["database", "external", "ai", "security", "infrastructure"].includes(type) || /\b(mongo|database|github|gemini|ai|external)\b/.test(label)) return 3;
  if (["model", "utility", "file", "folder"].includes(type) || /\b(config|util|helper|model|schema|root)\b/.test(label)) return 4;
  return null;
}

// A deterministic, graph-aware layout shared by the canvas and PDF export.
// It first ranks the directed graph, then reorders each rank by the median of
// adjacent ranks. That keeps related nodes together without relying on random
// positions and remains stable when filters or folder expansion change.
export function graphLayout(nodes, edges, { direction = "TB", semanticLayers = false } = {}) {
  const byId = new Map(nodes.filter((node) => node?.id).map((node) => [node.id, node]));
  const outgoing = new Map([...byId.keys()].map((id) => [id, []]));
  const incoming = new Map([...byId.keys()].map((id) => [id, []]));
  for (const edge of edges) {
    if (!byId.has(edge?.source) || !byId.has(edge?.target) || edge.source === edge.target) continue;
    outgoing.get(edge.source).push(edge.target);
    incoming.get(edge.target).push(edge.source);
  }

  const rank = new Map();
  if (semanticLayers) {
    for (const node of byId.values()) rank.set(node.id, semanticLayerFor(node) ?? 0);
  } else {
    const indegree = new Map([...byId.keys()].map((id) => [id, incoming.get(id).length]));
    const queue = [...byId.keys()].filter((id) => indegree.get(id) === 0).sort();
    while (queue.length) {
      const id = queue.shift();
      const current = rank.get(id) || 0;
      for (const target of outgoing.get(id)) {
        rank.set(target, Math.max(rank.get(target) || 0, current + 1));
        indegree.set(target, indegree.get(target) - 1);
        if (indegree.get(target) === 0) queue.push(target);
      }
      queue.sort();
    }
    // A cyclic import cannot be topologically ordered. Keep its members in a
    // stable lane instead of letting their positions collapse to NaN.
    let fallbackRank = Math.max(0, ...rank.values());
    for (const id of byId.keys()) {
      if (!rank.has(id)) rank.set(id, indegree.get(id)===0?0:fallbackRank);
      fallbackRank = Math.max(fallbackRank, rank.get(id));
    }
  }

  const lanes = new Map();
  for (const node of byId.values()) {
    const lane = rank.get(node.id) || 0;
    lanes.set(lane, [...(lanes.get(lane) || []), node.id]);
  }
  const laneKeys = [...lanes.keys()].sort((a, b) => a - b);
  laneKeys.forEach((lane) => lanes.get(lane).sort((a, b) => String(byId.get(a).label || a).localeCompare(String(byId.get(b).label || b))));

  // Two inexpensive barycentric passes substantially reduce crossings for
  // ordinary repository graphs while preserving deterministic ordering.
  for (let pass = 0; pass < 2; pass += 1) {
    const order = new Map();
    laneKeys.forEach((lane) => lanes.get(lane).forEach((id, index) => order.set(id, index)));
    for (const lane of laneKeys) {
      lanes.get(lane).sort((a, b) => {
        const median = (id) => {
          const neighbours = [...incoming.get(id), ...outgoing.get(id)].filter((other) => rank.get(other) !== lane);
          if (!neighbours.length) return order.get(id) || 0;
          return neighbours.reduce((sum, other) => sum + (order.get(other) || 0), 0) / neighbours.length;
        };
        return median(a) - median(b) || String(byId.get(a).label || a).localeCompare(String(byId.get(b).label || b));
      });
    }
  }

  const positions = new Map();
  let primaryOffset = 0;
  const maxPerLane = direction === "LR" ? 4 : 5;
  for (const lane of laneKeys) {
    const ids = lanes.get(lane);
    const rows = Math.ceil(ids.length / maxPerLane);
    for (let index = 0; index < ids.length; index += 1) {
      const cross = index % maxPerLane;
      const row = Math.floor(index / maxPerLane);
      const inRow = Math.min(maxPerLane, ids.length - row * maxPerLane);
      const crossOffset = (cross - (inRow - 1) / 2) * (direction === "LR" ? 132 : 254);
      positions.set(ids[index], direction === "LR"
        ? { x: primaryOffset + row * (FLOW_NODE_WIDTH + 96), y: crossOffset }
        : { x: crossOffset, y: primaryOffset + row * 142 });
    }
    primaryOffset += rows * (direction === "LR" ? FLOW_NODE_WIDTH + 96 : FLOW_NODE_HEIGHT + 92);
  }

  return [...byId.values()].map((node) => ({
    ...node,
    position: positions.get(node.id) || { x: 0, y: 0 },
    direction,
  }));
}

