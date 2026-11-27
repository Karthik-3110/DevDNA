/*
 * previewConfig.js
 * ----------------
 * Shared limits and constants for the preview build pipeline.
 *
 * The preview intentionally bundles only the selected component plus the local
 * dependency graph it actually needs. These caps keep a single preview build
 * bounded in time, memory and network cost even on very large repositories.
 */

// Local module graph limits (requirement: do not bundle the entire repository).
const MAX_MODULES = 60; // distinct local files pulled into one preview build
const MAX_DEPTH = 10; // how far we follow local imports from the selected file
const MAX_TOTAL_BYTES = 2 * 1024 * 1024; // combined source budget for the graph
const MAX_FILE_BYTES = 512 * 1024; // single source file cap
const MAX_ASSET_BYTES = 512 * 1024; // single inlined asset cap (data URL)
const BUILD_TIMEOUT_MS = 20_000; // wall clock budget for graph fetch + bundle
const FETCH_CONCURRENCY = 8;

// Only this origin may serve runtime package code to the sandbox.
const CDN_ORIGIN = "https://esm.sh";

// Extensions the resolver will try when an import omits one.
const SOURCE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".json"];
const INDEX_FILES = ["index.tsx", "index.ts", "index.jsx", "index.js", "index.mjs"];

const STYLE_EXTENSIONS = [".css", ".scss", ".sass", ".less", ".styl"];
const ASSET_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".eot", ".mp4", ".webm", ".mp3", ".wav"];

// esbuild loader per extension. CSS modules are handled separately (local-css).
const LOADERS = {
  ".js": "jsx", // many React repos put JSX in .js files
  ".jsx": "jsx",
  ".mjs": "js",
  ".cjs": "js",
  ".ts": "ts",
  ".tsx": "tsx",
  ".json": "json",
  ".css": "css",
  ".scss": "css", // preprocessors are not run; see limitations
  ".sass": "css",
  ".less": "css",
  ".styl": "css",
};

// Error categories surfaced to the UI. Each maps to its own message/panel so a
// dependency problem is never reported as "not a React component".
const FAILURE = {
  SOURCE_LOAD: "source-load",
  UNSUPPORTED: "unsupported",
  GRAPH_TOO_LARGE: "graph-too-large",
  DEPENDENCY: "dependency-resolution",
  COMPILE: "compile",
  STYLE: "style",
  ASSET: "asset",
  BUNDLER_MISSING: "bundler-missing",
  TIMEOUT: "timeout",
  INTERNAL: "internal",
};

// Pipeline stages reported to the dev-only diagnostics panel.
const STAGES = ["source", "exports", "graph", "dependencies", "bundle"];

module.exports = {
  MAX_MODULES,
  MAX_DEPTH,
  MAX_TOTAL_BYTES,
  MAX_FILE_BYTES,
  MAX_ASSET_BYTES,
  BUILD_TIMEOUT_MS,
  FETCH_CONCURRENCY,
  CDN_ORIGIN,
  SOURCE_EXTENSIONS,
  INDEX_FILES,
  STYLE_EXTENSIONS,
  ASSET_EXTENSIONS,
  LOADERS,
  FAILURE,
  STAGES,
};
