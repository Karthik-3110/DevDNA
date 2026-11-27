const path = require("path");
const { SOURCE_EXTENSIONS, INDEX_FILES, STYLE_EXTENSIONS, ASSET_EXTENSIONS } = require("./previewConfig");

/*
 * moduleResolver.js
 * -----------------
 * Repository-accurate module resolution for the preview build.
 *
 * Preview files live in a virtual filesystem (fetched from GitHub), not on disk,
 * so esbuild cannot use its own filesystem resolver. This module reproduces the
 * path rules a bundler actually applies — relative paths, omitted extensions,
 * directory index files and repository path aliases — against that virtual FS.
 *
 * This is *path* resolution only. Parsing, transforming and linking modules is
 * done by esbuild itself; nothing here rewrites module source.
 */

const RELATIVE = /^\.\.?\//;

function isBareSpecifier(specifier = "") {
  return Boolean(specifier) && !RELATIVE.test(specifier) && !specifier.startsWith("/");
}

function extensionOf(filePath = "") {
  const match = filePath.toLowerCase().match(/\.[a-z0-9]+$/);
  return match ? match[0] : "";
}

function stripQuery(specifier = "") {
  return String(specifier).split(/[?#]/)[0];
}

function isStyleSpecifier(specifier = "") {
  return STYLE_EXTENSIONS.includes(extensionOf(stripQuery(specifier)));
}

function isAssetSpecifier(specifier = "") {
  return ASSET_EXTENSIONS.includes(extensionOf(stripQuery(specifier)));
}

function isCssModule(specifier = "") {
  return /\.module\.(css|scss|sass|less|styl)$/i.test(stripQuery(specifier));
}

function normalizeRepoPath(value = "") {
  const normalized = path.posix.normalize(String(value).replace(/\\/g, "/"));
  if (normalized === "." || normalized === "./") return "";
  return normalized.replace(/^\.\//, "").replace(/^\/+/, "");
}

// tsconfig/jsconfig are JSONC: strip comments and trailing commas before parsing.
function parseJsonc(text = "") {
  if (!String(text).trim()) return null;
  const placeholder = "\u0000SLASH\u0000";
  const withoutComments = String(text)
    // protect "//" sequences that live inside string literals (e.g. URLs)
    .replace(/"(?:[^"\\]|\\.)*"/g, (match) => match.split("//").join(placeholder))
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1")
    .split(placeholder)
    .join("//")
    .replace(/,(\s*[}\]])/g, "$1");
  try {
    return JSON.parse(withoutComments);
  } catch {
    return null;
  }
}

// Unwraps the expressions repositories commonly use for alias targets so the
// value becomes a repository-relative directory. Targets are routinely wrapped in
// path/URL helpers — path.resolve(__dirname, "./src"),
// fileURLToPath(new URL("./src", import.meta.url)) — and in every one of those the
// directory we want is the first string literal inside the call.
function unwrapAliasTarget(value = "") {
  const text = String(value).trim().replace(/\/\*$/, "");
  const inner = text.includes("(") ? text.match(/["'`]([^"'`]+)["'`]/)?.[1] : null;
  return (inner ?? text)
    .replace(/^["'`]|["'`]$/g, "")
    .replace(/\/\*$/, "")
    .trim();
}

// An alias value can contain commas and braces inside a call, so it is matched as
// "a parenthesised group, or anything but a separator". The parenthesised branch
// must come first: alternation is ordered, and letting the character class eat the
// opening "(" would truncate path.resolve(__dirname, "./src") at the comma.
const ALIAS_VALUE = "((?:\\([^()]*\\)|[^,{}\\n])+)";

/*
 * Pulls out a balanced `alias: { ... }` / `alias: [ ... ]` block. A non-greedy
 * match would stop at the first closing brace, which truncates any alias table
 * that contains a nested object.
 */
function extractBlock(text, keyword) {
  const start = text.search(new RegExp(`${keyword}\\s*:\\s*[{[]`));
  if (start < 0) return "";
  const open = start + text.slice(start).search(/[{[]/);
  const closer = text[open] === "{" ? "}" : "]";
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === text[open]) depth += 1;
    else if (text[index] === closer) {
      depth -= 1;
      if (depth === 0) return text.slice(open, index + 1);
    }
  }
  return text.slice(open);
}

/*
 * Builds the alias table from whatever config the repository actually ships.
 *
 * sources: [{ type: "vite" | "tsconfig" | "jsconfig", text, dir }]
 *   dir is the repository-relative directory of the config file, because alias
 *   targets are relative to the config, not to the repository root (monorepos
 *   such as `frontend/vite.config.js` depend on this).
 *
 * Returns [{ prefix, replacement }] sorted longest-prefix-first.
 */
function buildAliases(sources = []) {
  const aliases = [];
  const seen = new Set();

  const add = (rawPrefix, rawTarget, dir) => {
    const prefix = String(rawPrefix || "").trim().replace(/\/\*$/, "").replace(/\/$/, "");
    const target = unwrapAliasTarget(rawTarget);
    if (!prefix || !target || seen.has(prefix)) return;
    if (/^[.]{0,2}$/.test(prefix) || RELATIVE.test(prefix)) return;
    seen.add(prefix);
    aliases.push({ prefix, replacement: normalizeRepoPath(path.posix.join(dir || "", target)) });
  };

  for (const source of sources) {
    const text = source?.text || "";
    const dir = source?.dir || "";
    if (!text) continue;

    if (source.type === "vite") {
      const block = extractBlock(text, "alias");
      if (!block) continue;
      // [{ find: "@", replacement: path.resolve(__dirname, "src") }]
      for (const match of block.matchAll(new RegExp(`find\\s*:\\s*["'\`]([^"'\`]+)["'\`][\\s\\S]{0,160}?replacement\\s*:\\s*${ALIAS_VALUE}`, "g"))) {
        add(match[1], match[2], dir);
      }
      // { "@": path.resolve(__dirname, "./src") } | { "@": "/src" }
      for (const match of block.matchAll(new RegExp(`["'\`]([^"'\`]+)["'\`]\\s*:\\s*${ALIAS_VALUE}`, "g"))) {
        add(match[1], match[2], dir);
      }
      continue;
    }

    const options = parseJsonc(text)?.compilerOptions;
    if (!options?.paths) continue;
    const baseUrl = normalizeRepoPath(path.posix.join(dir, options.baseUrl || "."));
    for (const [key, targets] of Object.entries(options.paths)) {
      const target = Array.isArray(targets) ? targets[0] : targets;
      if (target) add(key, path.posix.join(baseUrl, unwrapAliasTarget(target)), "");
    }
  }

  return aliases.sort((a, b) => b.prefix.length - a.prefix.length);
}

// Rewrites an aliased specifier to a repository-relative base path, or "".
function applyAlias(specifier, aliases = []) {
  for (const alias of aliases) {
    if (specifier === alias.prefix) return alias.replacement;
    if (specifier.startsWith(`${alias.prefix}/`)) {
      return normalizeRepoPath(path.posix.join(alias.replacement, specifier.slice(alias.prefix.length + 1)));
    }
  }
  return "";
}

/*
 * Every path a bundler would try for one specifier, in priority order.
 * Returns { kind: "bare" } for package imports (left to the import map) or
 * { kind: "local", base, candidates } for anything inside the repository.
 */
function candidatePaths(specifier, importer = "", aliases = []) {
  const clean = stripQuery(specifier);
  if (!clean) return { kind: "bare", base: "", candidates: [] };

  let base = "";
  if (RELATIVE.test(clean)) {
    base = normalizeRepoPath(path.posix.join(path.posix.dirname(importer), clean));
  } else if (clean.startsWith("/")) {
    base = normalizeRepoPath(clean);
  } else {
    base = applyAlias(clean, aliases);
    if (!base) return { kind: "bare", base: clean, candidates: [] };
  }

  const candidates = [base];
  if (!extensionOf(base)) {
    for (const extension of SOURCE_EXTENSIONS) candidates.push(`${base}${extension}`);
    for (const extension of STYLE_EXTENSIONS) candidates.push(`${base}${extension}`);
    for (const name of INDEX_FILES) candidates.push(path.posix.join(base, name));
  } else if (/\.(js|mjs|cjs)$/i.test(base)) {
    // TypeScript sources import "./x.js" while the file on disk is "./x.ts(x)".
    const stem = base.replace(/\.[a-z0-9]+$/i, "");
    for (const extension of [".tsx", ".ts", ".jsx", ".js"]) candidates.push(`${stem}${extension}`);
  }

  return { kind: "local", base, candidates: [...new Set(candidates)].filter(Boolean) };
}

function classifyResolved(filePath) {
  if (isStyleSpecifier(filePath)) return "style";
  if (isAssetSpecifier(filePath)) return "asset";
  return "local";
}

/*
 * Synchronous resolution against a virtual filesystem.
 *   hasFile: (repoPath) => boolean
 * Returns { path, kind } with kind "local" | "style" | "asset",
 *   { path: "", kind: "bare" } for packages, or
 *   { path: "", kind: "unresolved", base, candidates } when a local file misses.
 */
function resolveImport(specifier, importer, hasFile, aliases = []) {
  const { kind, base, candidates } = candidatePaths(specifier, importer, aliases);
  if (kind === "bare") return { path: "", kind: "bare", base, candidates: [] };
  const found = candidates.find((candidate) => hasFile(candidate));
  if (!found) return { path: "", kind: "unresolved", base, candidates };
  return { path: found, kind: classifyResolved(found), base, candidates };
}

// "@scope/name/sub" -> "@scope/name";  "react-dom/client" -> "react-dom"
function packageNameOf(specifier = "") {
  const parts = stripQuery(specifier).split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

module.exports = {
  isBareSpecifier,
  isStyleSpecifier,
  isAssetSpecifier,
  isCssModule,
  extensionOf,
  stripQuery,
  normalizeRepoPath,
  parseJsonc,
  buildAliases,
  applyAlias,
  candidatePaths,
  classifyResolved,
  resolveImport,
  packageNameOf,
};
