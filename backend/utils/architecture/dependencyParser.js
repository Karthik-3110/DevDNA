const path = require("path");

function parseImports(content, filePath) {
  const matches = [];
  const add = (specifier) => {
    if (!specifier || matches.includes(specifier)) return;
    matches.push(specifier);
  };
  const extension = path.posix.extname(filePath).slice(1).toLowerCase();
  const patterns = [
    /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+(?:[\s\S]*?\s+from\s+)?|require\s*\()\s*["']([^"']+)["']/g,
    /from\s+([\w.]+)/g,
  ];
  if (["java", "kt", "kts", "cs", "go", "rs"].includes(extension)) patterns.push(/(?:import|using|use)\s+(?:crate::)?([\w.:/]+)/g);
  for (const pattern of patterns) {
    let result;
    while ((result = pattern.exec(content))) add(result[1]);
  }
  return matches;
}

function resolveRelativeImport(specifier, sourcePath, filePaths) {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) return "";
  const sourceDirectory = path.posix.dirname(sourcePath);
  const base = path.posix.normalize(path.posix.join(sourceDirectory, specifier)).replace(/^\.\//, "");
  const candidates = [base, ...[".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".py", ".java", ".go", ".rs"].map((suffix) => `${base}${suffix}`), ...["index.js", "index.jsx", "index.ts", "index.tsx"].map((name) => `${base}/${name}`)];
  return candidates.find((candidate) => filePaths.has(candidate)) || "";
}

// Best-effort extraction of the top-level / exported symbols a file declares.
// Kept intentionally conservative (named declarations only) so we never present
// weak guesses as facts. Symbol-to-symbol call graphs are NOT inferred here.
const MAX_SYMBOLS = 40;
function parseSymbols(content, filePath) {
  if (!content) return [];
  const extension = path.posix.extname(filePath).slice(1).toLowerCase();
  const found = new Map();
  const add = (name, kind) => {
    if (!name || found.has(name) || /^(if|for|while|switch|return|function|class|const|let|var)$/.test(name)) return;
    if (found.size < MAX_SYMBOLS) found.set(name, { name, kind });
  };
  const scan = (pattern, kind, group = 1) => {
    let result;
    while ((result = pattern.exec(content))) add(result[group], typeof kind === "function" ? kind(result) : kind);
  };
  if (["py"].includes(extension)) {
    scan(/^\s*class\s+([A-Za-z_]\w*)/gm, "class");
    scan(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/gm, "function");
  } else if (["java", "kt", "kts", "cs", "scala"].includes(extension)) {
    scan(/\b(?:class|interface|enum|record)\s+([A-Z]\w*)/g, (m) => (/interface/.test(m[0]) ? "interface" : "class"));
  } else if (["go"].includes(extension)) {
    scan(/\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/g, "function");
    scan(/\btype\s+([A-Za-z_]\w*)\s+(?:struct|interface)\b/g, "type");
  } else if (["rs"].includes(extension)) {
    scan(/\b(?:pub\s+)?fn\s+([A-Za-z_]\w*)/g, "function");
    scan(/\b(?:pub\s+)?(?:struct|enum|trait)\s+([A-Za-z_]\w*)/g, "type");
  } else {
    // JavaScript / TypeScript family.
    scan(/\bclass\s+([A-Za-z_$][\w$]*)/g, "class");
    scan(/(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g, "function");
    scan(/\bexport\s+default\s+function\s+([A-Za-z_$][\w$]*)/g, "function");
    // Exported constants and capitalised arrow components only (skips import aliases / locals).
    scan(/^\s*export\s+(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?!require\b|import\b)/gm, (m) => (/^[A-Z]/.test(m[1]) && /=>|function/.test(m[0]) ? "component" : "const"));
    scan(/^\s*(?:export\s+)?(?:const|let)\s+([A-Z][\w$]*)\s*=\s*(?:async\s*)?\([^=]*\)\s*=>/gm, "component");
  }
  return [...found.values()];
}

// Detects class inheritance so an import edge can be labelled extends / implements
// when the reference clearly resolves to an imported class. High confidence only.
function parseInheritance(content) {
  if (!content) return { extends: [], implements: [] };
  const extendsNames = new Set();
  const implementsNames = new Set();
  for (const match of content.matchAll(/\bclass\s+[A-Za-z_$][\w$]*\s+extends\s+([A-Za-z_$][\w$.]*)/g)) extendsNames.add(match[1].split(".").pop());
  for (const match of content.matchAll(/\bimplements\s+([A-Za-z_$][\w$.,\s]*)/g)) match[1].split(",").forEach((name) => implementsNames.add(name.trim().split(".").pop()));
  // Python: class Foo(Bar):  Java/Kotlin handled by the same extends/implements keywords above.
  for (const match of content.matchAll(/^\s*class\s+[A-Za-z_]\w*\s*\(([^)]+)\)/gm)) match[1].split(",").forEach((name) => extendsNames.add(name.trim().split(".").pop()));
  return { extends: [...extendsNames].filter(Boolean), implements: [...implementsNames].filter(Boolean) };
}

module.exports = { parseImports, resolveRelativeImport, parseSymbols, parseInheritance };
