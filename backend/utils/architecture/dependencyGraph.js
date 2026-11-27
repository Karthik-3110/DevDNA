const path = require("path");
const { parseSymbols, parseInheritance } = require("./dependencyParser");

/*
 * dependencyGraph.js
 * -------------------
 * Turns the raw architecture model (files, resolved import edges, per-file impact
 * and detected cycles) into a self-contained "dependency view" that the frontend
 * can slice by focus / depth / filter without re-deriving anything.
 *
 * Everything here is computed ONLY from detected repository evidence:
 *   - fan-in / fan-out come from resolved internal import edges
 *   - semantic edge labels come from the source/target file roles
 *   - extends / implements come from source inheritance matching a symbol the
 *     target file actually declares (high confidence only)
 *   - impact radius is a documented, deterministic score (see SCORING below)
 * No relationship type is invented; when we cannot classify an edge we fall back
 * to the literal "imports" relationship that was actually detected.
 */

// ---- Documented scoring rules (also surfaced to the UI as `scoring`) ----------
const SCORING = {
  impactRadius: {
    description:
      "Impact radius estimates how much of the repository could be touched by a change. " +
      "score = directDependents*3 + indirectDependents + fanOut*0.5.",
    levels: [
      { level: "Critical", rule: "score ≥ 25 or ≥ 12 direct dependents" },
      { level: "High", rule: "score ≥ 12 or ≥ 6 direct dependents" },
      { level: "Medium", rule: "score ≥ 5 or ≥ 2 direct dependents" },
      { level: "Low", rule: "few or no dependents" },
    ],
  },
  coupling: {
    description: "Coupling = fan-in + fan-out (total resolved import relationships touching the file).",
    levels: [
      { level: "High", rule: "≥ 12 total relationships" },
      { level: "Medium", rule: "≥ 6 total relationships" },
      { level: "Low", rule: "< 6 total relationships" },
    ],
  },
  complexity: {
    description: "Heuristic from lines of code and fan-out; a rough guide, not a strict metric.",
    levels: [
      { level: "High", rule: "> 300 LOC or fan-out ≥ 8" },
      { level: "Medium", rule: "> 120 LOC or fan-out ≥ 4" },
      { level: "Low", rule: "small, low fan-out file" },
    ],
  },
};

function impactRadiusFor(score, directDependents) {
  if (score >= 25 || directDependents >= 12) return "Critical";
  if (score >= 12 || directDependents >= 6) return "High";
  if (score >= 5 || directDependents >= 2) return "Medium";
  return "Low";
}
function couplingFor(total) {
  if (total >= 12) return "High";
  if (total >= 6) return "Medium";
  return "Low";
}
function complexityFor(loc, fanOut) {
  if (loc > 300 || fanOut >= 8) return "High";
  if (loc > 120 || fanOut >= 4) return "Medium";
  return "Low";
}

// Semantic label for an edge, derived from the two files' detected roles.
// Returns { relationship, confidence, kind } or null when no confident label applies.
function semanticRelationship(sourceRole, targetRole) {
  const pairs = [
    [/route/i, /controller/i, "route → controller", "route"],
    [/controller/i, /service/i, "controller → service", "service"],
    [/service/i, /(data model|model)/i, "service → model", "model"],
    [/controller/i, /(data model|model)/i, "controller → model", "model"],
    [/(service|controller|route)/i, /utility/i, "uses", "uses"],
  ];
  for (const [from, to, relationship, kind] of pairs) {
    if (from.test(sourceRole || "") && to.test(targetRole || "")) return { relationship, confidence: "medium", kind };
  }
  return null;
}

function buildDependencyView({ files, dependencies, modules, impact, cycles, source, routes = [] }) {
  const fileById = new Map(files.map((file) => [file.id, file]));
  const fileByPath = new Map(files.map((file) => [file.path, file]));
  const contentByPath = new Map((source || []).map((file) => [file.path, file.content || ""]));

  // Per-file symbol + inheritance analysis (best-effort, capped inside the parser).
  const symbolsById = new Map();
  const inheritanceById = new Map();
  const declaredSymbolNames = new Map(); // fileId -> Set(symbol names)
  files.forEach((file) => {
    const content = contentByPath.get(file.path) || "";
    const symbols = parseSymbols(content, file.path);
    symbolsById.set(file.id, symbols);
    declaredSymbolNames.set(file.id, new Set(symbols.map((symbol) => symbol.name)));
    inheritanceById.set(file.id, parseInheritance(content));
  });

  // Fan-in / fan-out from resolved internal import edges.
  const dependsOn = new Map(files.map((file) => [file.id, []]));
  const usedBy = new Map(files.map((file) => [file.id, []]));
  dependencies.forEach((edge) => {
    if (dependsOn.has(edge.source)) dependsOn.get(edge.source).push(edge.target);
    if (usedBy.has(edge.target)) usedBy.get(edge.target).push(edge.source);
  });

  // Enriched edges with a semantic relationship label + confidence.
  const enrichedEdges = dependencies.map((edge) => {
    const sourceFile = fileById.get(edge.source);
    const targetFile = fileById.get(edge.target);
    let relationship = "imports";
    let confidence = "high";
    let kind = "imports";
    // extends / implements wins when the target actually declares the referenced class.
    const inheritance = inheritanceById.get(edge.source) || { extends: [], implements: [] };
    const targetSymbols = declaredSymbolNames.get(edge.target) || new Set();
    if (inheritance.extends.some((name) => targetSymbols.has(name))) {
      relationship = "extends"; kind = "extends"; confidence = "high";
    } else if (inheritance.implements.some((name) => targetSymbols.has(name))) {
      relationship = "implements"; kind = "implements"; confidence = "high";
    } else {
      const semantic = semanticRelationship(sourceFile?.role, targetFile?.role);
      if (semantic) { relationship = semantic.relationship; confidence = semantic.confidence; kind = semantic.kind; }
    }
    return { id: edge.id, source: edge.source, target: edge.target, relationship, confidence, kind };
  });

  // Per-file enriched node.
  const enrichedFiles = files.map((file) => {
    const dep = dependsOn.get(file.id) || [];
    const used = usedBy.get(file.id) || [];
    const fanOut = dep.length;
    const fanIn = used.length;
    const info = impact[file.id] || { directDependents: [], indirectDependents: [] };
    const directDependents = info.directDependents.length;
    const indirectDependents = info.indirectDependents.length;
    const impactScore = Math.round((directDependents * 3 + indirectDependents + fanOut * 0.5) * 10) / 10;
    const loc = (contentByPath.get(file.path) || "").split("\n").length;
    return {
      id: file.id,
      name: file.name,
      path: file.path,
      language: file.language,
      role: file.role,
      layer: file.layer,
      dependsOn: dep,
      usedBy: used,
      fanIn,
      fanOut,
      loc,
      directDependents,
      indirectDependents,
      impactScore,
      impactRadius: impactRadiusFor(impactScore, directDependents),
      coupling: couplingFor(fanIn + fanOut),
      complexity: complexityFor(loc, fanOut),
      symbols: symbolsById.get(file.id) || [],
    };
  });
  const enrichedFileById = new Map(enrichedFiles.map((file) => [file.id, file]));

  // Module-level graph derived from file edges.
  const moduleOfFile = new Map();
  modules.forEach((module) => module.files.forEach((filePath) => moduleOfFile.set(filePath, module.id)));
  const moduleDependsOn = new Map(modules.map((module) => [module.id, new Set()]));
  const moduleUsedBy = new Map(modules.map((module) => [module.id, new Set()]));
  dependencies.forEach((edge) => {
    const sourcePath = fileById.get(edge.source)?.path;
    const targetPath = fileById.get(edge.target)?.path;
    const sourceModule = moduleOfFile.get(sourcePath);
    const targetModule = moduleOfFile.get(targetPath);
    if (sourceModule && targetModule && sourceModule !== targetModule) {
      moduleDependsOn.get(sourceModule)?.add(targetModule);
      moduleUsedBy.get(targetModule)?.add(sourceModule);
    }
  });
  const enrichedModules = modules.map((module) => {
    const dep = [...(moduleDependsOn.get(module.id) || [])];
    const used = [...(moduleUsedBy.get(module.id) || [])];
    return {
      id: module.id,
      name: module.name,
      path: module.path,
      role: module.responsibility,
      technologies: module.technologies,
      files: module.files,
      dependsOn: dep,
      usedBy: used,
      fanOut: dep.length,
      fanIn: used.length,
      dependents: used.length,
    };
  });
  const moduleEdges = [];
  const seenModuleEdge = new Set();
  moduleDependsOn.forEach((targets, sourceModule) => {
    targets.forEach((targetModule) => {
      const key = `${sourceModule}|${targetModule}`;
      if (seenModuleEdge.has(key)) return;
      seenModuleEdge.add(key);
      moduleEdges.push({ id: `moddep-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`, source: sourceModule, target: targetModule, relationship: "depends on", confidence: "high" });
    });
  });

  // High-impact ranking (central modules): by direct dependents, then impact score.
  const highImpactFiles = [...enrichedFiles]
    .filter((file) => file.directDependents > 0 || file.fanIn > 0)
    .sort((a, b) => b.directDependents - a.directDependents || b.impactScore - a.impactScore || b.fanIn - a.fanIn)
    .slice(0, 8)
    .map((file) => ({ id: file.id, name: file.name, path: file.path, dependents: file.directDependents || file.fanIn, impactRadius: file.impactRadius }));
  const highImpactModules = [...enrichedModules]
    .filter((module) => module.dependents > 0)
    .sort((a, b) => b.dependents - a.dependents || b.files.length - a.files.length)
    .slice(0, 8)
    .map((module) => ({ id: module.id, name: module.name, path: module.path, dependents: module.dependents }));

  // Enriched cycles (metrics.cycles are arrays of file ids, start node repeated at end).
  const enrichedCycles = (cycles || []).map((cycle, index) => {
    const uniqueIds = cycle.filter((id, position) => cycle.indexOf(id) === position);
    const size = uniqueIds.length;
    return {
      id: `cycle-${index}`,
      size,
      severity: size >= 4 ? "High" : size === 3 ? "Medium" : "Low",
      nodeIds: uniqueIds,
      files: uniqueIds.map((id) => fileById.get(id)?.name || id.replace(/^file-/, "")),
    };
  });

  const highImpactCount = enrichedFiles.filter((file) => file.impactRadius === "High" || file.impactRadius === "Critical").length;

  return {
    scoring: SCORING,
    health: {
      filesAnalyzed: files.length,
      dependencies: dependencies.length,
      modules: modules.length,
      circularCycles: enrichedCycles.length,
      highImpactModules: highImpactCount,
      routes: routes.length,
    },
    files: enrichedFiles,
    edges: enrichedEdges,
    modules: enrichedModules,
    moduleEdges,
    highImpactFiles,
    highImpactModules,
    cycles: enrichedCycles,
  };
}

module.exports = { buildDependencyView, SCORING };
