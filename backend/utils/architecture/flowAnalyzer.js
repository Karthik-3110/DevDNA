
const cleanId = (value) =>
  String(value || "").replace(/[^a-zA-Z0-9_-]/g, "-");

/**
 * Build System View from verified repository import relationships.
 *
 * groups:
 *   [{ id, label, type, role, files: ["src/App.jsx"] }]
 *
 * dependencies:
 *   [{ source, target, importSpecifier, importKind }]
 *
 * fileById:
 *   Map of file IDs to analyzed file objects.
 *
 * Edge direction:
 *   Importing group -> Imported group
 */
function buildApplicationFlow({
  groups = [],
  dependencies = [],
  fileById = new Map(),
} = {}) {
  const safeGroups = Array.isArray(groups) ? groups : [];
  const safeDependencies = Array.isArray(dependencies)
    ? dependencies
    : [];

  const safeFileById =
    fileById instanceof Map ? fileById : new Map();

  // Map every repository file to its architecture group.
  const groupByFilePath = new Map();

  safeGroups.forEach((group) => {
    if (!group?.id || !Array.isArray(group.files)) return;

    group.files.forEach((filePath) => {
      if (
        typeof filePath === "string" &&
        filePath.length > 0 &&
        !groupByFilePath.has(filePath)
      ) {
        groupByFilePath.set(filePath, group.id);
      }
    });
  });

  // Aggregate verified imports between architecture groups.
  const groupedEdges = new Map();

  const internalImportCounts = new Map(
    safeGroups.map((group) => [group.id, 0])
  );

  safeDependencies.forEach((dependency) => {
    const importer = safeFileById.get(dependency?.source);
    const imported = safeFileById.get(dependency?.target);

    // Both endpoints must exist in the analyzed repository.
    if (!importer?.path || !imported?.path) return;

    const sourceGroup = groupByFilePath.get(importer.path);
    const targetGroup = groupByFilePath.get(imported.path);

    if (!sourceGroup || !targetGroup) return;

    // Same-group imports are real, but don't create a cross-group edge.
    if (sourceGroup === targetGroup) {
      internalImportCounts.set(
        sourceGroup,
        (internalImportCounts.get(sourceGroup) || 0) + 1
      );
      return;
    }

    const edgeKey = `${sourceGroup}|${targetGroup}`;

    const edge = groupedEdges.get(edgeKey) || {
      id: `system-import-${cleanId(sourceGroup)}-${cleanId(targetGroup)}`,
      source: sourceGroup,
      target: targetGroup,
      relationship: "imports",
      confidence: "high", verified:true,
      importCount: 0,
      evidence: [],
    };

    edge.importCount += 1;

    edge.evidence.push({
      importer: importer.path,line:dependency.line,
      imported: imported.path,
      specifier: dependency.importSpecifier || "",
      importKind: dependency.importKind || "import",
    });

    groupedEdges.set(edgeKey, edge);
  });

  // Calculate real connections between groups.
  const outgoingCounts = new Map(
    safeGroups.map((group) => [group.id, 0])
  );

  const incomingCounts = new Map(
    safeGroups.map((group) => [group.id, 0])
  );

  const edges = [...groupedEdges.values()].map((edge) => {
    outgoingCounts.set(
      edge.source,
      (outgoingCounts.get(edge.source) || 0) + 1
    );

    incomingCounts.set(
      edge.target,
      (incomingCounts.get(edge.target) || 0) + 1
    );

    return {
      ...edge,
      evidenceCount: edge.evidence.length,
    };
  });

  // Create nodes only from groups containing analyzed repository files.
  const nodes = safeGroups
    .filter(
      (group) =>
        group?.id &&
        Array.isArray(group.files) &&
        group.files.length > 0
    )
    .map((group) => {
      const files = [...new Set(group.files)].sort(
        (a, b) => a.localeCompare(b)
      );

      return {
        id: group.id,
        label: group.label || group.id,
        type: group.type || "module",
        role: group.role || "Repository source files",

        files,
        fileCount: files.length,

        internalImports:
          internalImportCounts.get(group.id) || 0,

        incomingConnections:
          incomingCounts.get(group.id) || 0,

        outgoingConnections:
          outgoingCounts.get(group.id) || 0,

        confidence: "inferred",

        evidence:
          "Grouped from analyzed repository files; connections come from resolved source imports.",
      };
    });

  // Honest empty states: never add fabricated connections to fill the graph.
  const emptyState =
    nodes.length === 0
      ? "No architecture groups could be created from the analyzed repository files."
      : edges.length === 0
        ? "Repository areas were detected, but no verified imports connect different areas. Select an area to inspect its files."
        : "Connections show resolved imports between repository areas. Select a node to inspect the source files behind it.";

  return {
    nodes,
    edges,
    emptyState,

    evidenceSummary: {
      groups: nodes.length,

      crossGroupImportRelationships: edges.length,

      resolvedImportsAcrossGroups: edges.reduce(
        (total, edge) => total + edge.importCount,
        0
      ),
    },
  };
}

module.exports = {
  buildApplicationFlow,
};
