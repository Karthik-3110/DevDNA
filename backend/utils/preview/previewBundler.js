const { githubRequest, encodePath, getCachedDerived, cacheDerived } = require("../../services/githubService");
const {
  ASSET_EXTENSIONS,
  BUILD_TIMEOUT_MS,
  FAILURE,
  FETCH_CONCURRENCY,
  LOADERS,
  MAX_ASSET_BYTES,
  MAX_DEPTH,
  MAX_FILE_BYTES,
  MAX_MODULES,
  MAX_TOTAL_BYTES,
  STAGES,
} = require("./previewConfig");
const resolver = require("./moduleResolver");
const { buildImportMap, STYLE_FRAMEWORKS } = require("./importMap");
const {
  ENTRY_PATH,
  REPO_NAMESPACE,
  RUNTIME_PATH,
  TARGET_SPECIFIER,
  VIRTUAL_NAMESPACE,
  buildEntrySource,
  buildRuntimeSource,
  detectProviders,
} = require("./previewEntry");

/*
 * previewBundler.js
 * -----------------
 * Builds a runnable ES module for one repository component using esbuild.
 *
 * The dependency graph is discovered by esbuild itself: it parses each module
 * and calls back into this plugin for every import it finds. We answer those
 * callbacks by resolving paths against a virtual filesystem of GitHub blobs.
 * Nothing here scans imports with regular expressions, transforms JSX by hand,
 * or evaluates repository source — esbuild does the compiling, the browser does
 * the executing, and React decides what is renderable.
 */

const ENTRY_STUB = "devdna-preview-entry";
const CONFIG_NAMES = {
  packageJson: ["package.json"],
  vite: ["vite.config.js", "vite.config.ts", "vite.config.mjs", "vite.config.cjs"],
  tsconfig: ["tsconfig.json", "tsconfig.app.json"],
  jsconfig: ["jsconfig.json"],
};
const GLOBAL_STYLE_BASENAMES = new Set([
  "index.css", "main.css", "global.css", "globals.css", "styles.css", "app.css", "application.css",
  "tailwind.css", "theme.css", "variables.css", "tokens.css", "reset.css", "base.css",
]);
const EMPTY_STYLE = "devdna-preview/empty.css";

function previewFailure(category, title, message, extra = {}) {
  return { category, title, message, ...extra };
}

function failureError(category, title, message, extra = {}) {
  const error = new Error(message);
  error.preview = previewFailure(category, title, message, extra);
  return error;
}

function escapeSvgText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function oversizedAssetPlaceholder(path, sizeBytes, limitBytes = MAX_ASSET_BYTES) {
  const size = `${Math.round(Number(sizeBytes || 0) / 1024)} KB`;
  const limit = `${Math.round(Number(limitBytes || 0) / 1024)} KB`;
  const label = escapeSvgText(String(path || "").split("/").pop() || "image asset");
  const detail = escapeSvgText(`Asset ${path} is ${size}, above the ${limit} preview limit.`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="360" viewBox="0 0 960 360" role="img" aria-label="${detail}"><rect width="960" height="360" fill="#f8fafc"/><rect x="1" y="1" width="958" height="358" rx="18" fill="none" stroke="#cbd5e1" stroke-width="2"/><path d="M480 86v92m0 34v2" stroke="#2563eb" stroke-width="14" stroke-linecap="round"/><circle cx="480" cy="244" r="7" fill="#2563eb"/><text x="480" y="286" text-anchor="middle" fill="#0f172a" font-family="system-ui,sans-serif" font-size="22" font-weight="700">Image not loaded</text><text x="480" y="318" text-anchor="middle" fill="#64748b" font-family="system-ui,sans-serif" font-size="14">${label} · ${detail}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

// ---------------------------------------------------------------------------
// Stage tracking for the diagnostics panel
// ---------------------------------------------------------------------------
function createStages() {
  const started = new Map();
  const state = new Map(STAGES.map((id) => [id, { id, status: "pending", detail: "", durationMs: 0 }]));
  return {
    begin(id) {
      started.set(id, Date.now());
      const entry = state.get(id);
      if (entry) entry.status = "running";
    },
    finish(id, detail = "") {
      const entry = state.get(id);
      if (!entry) return;
      entry.status = "ok";
      entry.detail = detail;
      entry.durationMs = Date.now() - (started.get(id) || Date.now());
    },
    fail(id, detail = "") {
      const entry = state.get(id);
      if (!entry) return;
      entry.status = "failed";
      entry.detail = detail;
      entry.durationMs = Date.now() - (started.get(id) || Date.now());
    },
    skip(id, detail = "") {
      const entry = state.get(id);
      if (!entry) return;
      entry.status = "skipped";
      entry.detail = detail;
    },
    list() {
      return STAGES.map((id) => ({ ...state.get(id) }));
    },
  };
}

// Bounded parallelism so one preview build cannot flood the GitHub API.
function createLimiter(limit) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= limit || !queue.length) return;
    active += 1;
    const { task, resolve, reject } = queue.shift();
    task().then(resolve, reject).finally(() => {
      active -= 1;
      next();
    });
  };
  return (task) =>
    new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject });
      next();
    });
}

// ---------------------------------------------------------------------------
// Virtual filesystem backed by the repository tree
// ---------------------------------------------------------------------------
class RepositoryFiles {
  constructor(owner, repo, ref) {
    this.owner = owner;
    this.repo = repo;
    this.ref = ref;
    this.tree = new Map();
    this.treeSha = "";
    this.truncated = false;
    this.contents = new Map();
    this.oversizedAssets = new Map();
    this.probes = new Map();
    this.probeBudget = 40;
    this.limit = createLimiter(FETCH_CONCURRENCY);
  }

  get base() {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
  }

  async load() {
    const tree = await githubRequest(`${this.base}/git/trees/${encodePath(this.ref)}`, { recursive: "1" }, { priority: "interactive" });
    this.treeSha = tree.sha || "";
    for (const item of tree.tree || []) {
      if (item.type === "blob") this.tree.set(item.path, { sha: item.sha, size: Number(item.size || 0) });
    }
    this.truncated = Boolean(tree.truncated);
    return this;
  }

  has(path) {
    return this.tree.has(path) || this.probes.get(path) === true;
  }

  sizeOf(path) {
    return this.tree.get(path)?.size || 0;
  }

  isOversizedAsset(path) {
    return this.oversizedAssets.has(path);
  }

  oversizedAssetDataUrl(path) {
    const entry = this.oversizedAssets.get(path);
    return entry ? oversizedAssetPlaceholder(path, entry.size, MAX_ASSET_BYTES) : "";
  }

  /*
   * Very large repositories return a truncated tree. Rather than silently
   * failing to resolve a real file, probe the candidate paths directly.
   */
  async probe(path) {
    if (this.tree.has(path)) return true;
    if (this.probes.has(path)) return this.probes.get(path);
    if (this.probeBudget <= 0) return false;
    this.probeBudget -= 1;
    try {
      const result = await this.limit(() => githubRequest(`${this.base}/contents/${encodePath(path)}`, { ref: this.ref }, { priority: "interactive" }));
      const exists = !Array.isArray(result) && result?.type === "file";
      if (exists) this.tree.set(path, { sha: result.sha, size: Number(result.size || 0) });
      this.probes.set(path, exists);
      return exists;
    } catch {
      this.probes.set(path, false);
      return false;
    }
  }

  async read(path) {
    if (this.contents.has(path)) return this.contents.get(path);
    const entry = this.tree.get(path);
    if (!entry) throw failureError(FAILURE.SOURCE_LOAD, "Preview source unavailable", `Unable to read ${path} from the repository.`, { specifier: path });
    // Assets are inlined as data URLs, so they get their own limit and their own
    // failure category — "this image is too big" is a different problem for the
    // reader than "this component pulls in too much code".
    const isAsset = resolver.isAssetSpecifier(path);
    const limit = isAsset ? MAX_ASSET_BYTES : MAX_FILE_BYTES;
    if (entry.size > limit) {
      if (isAsset) {
        // Keep the application graph renderable. The oversized image is
        // replaced at its original import site with an explanatory SVG.
        this.oversizedAssets.set(path, { size: entry.size });
        const placeholder = Buffer.from(oversizedAssetPlaceholder(path, entry.size, MAX_ASSET_BYTES));
        this.contents.set(path, placeholder);
        return placeholder;
      }
      throw failureError(
            FAILURE.GRAPH_TOO_LARGE,
            "Preview unavailable",
            `${path} is ${Math.round(entry.size / 1024)} KB, above the ${Math.round(MAX_FILE_BYTES / 1024)} KB limit for a single preview module.`,
            { specifier: path },
          );
    }
    const blob = await this.limit(() => githubRequest(`${this.base}/git/blobs/${entry.sha}`, {}, { priority: "interactive" }));
    const buffer = Buffer.from(String(blob.content || "").replace(/\n/g, ""), "base64");
    this.contents.set(path, buffer);
    return buffer;
  }

  // Nearest config walking up from the previewed file, so monorepos resolve
  // against frontend/vite.config.js rather than the repository root.
  findNearest(names, fromPath) {
    const segments = fromPath.split("/").slice(0, -1);
    for (let depth = segments.length; depth >= 0; depth -= 1) {
      const directory = segments.slice(0, depth).join("/");
      for (const name of names) {
        const candidate = directory ? `${directory}/${name}` : name;
        if (this.tree.has(candidate)) return { path: candidate, dir: directory };
      }
    }
    return null;
  }

  async readNearest(names, fromPath) {
    const found = this.findNearest(names, fromPath);
    if (!found) return { text: "", dir: "", path: "" };
    try {
      return { text: (await this.read(found.path)).toString("utf8"), dir: found.dir, path: found.path };
    } catch {
      return { text: "", dir: found.dir, path: found.path };
    }
  }
}

// A component rarely imports the reset/token stylesheet itself. Locate the
// application-level entries relative to its nearest package so a monorepo does
// not accidentally inherit a sibling application's theme.
function findGlobalStylePaths(files, filePath, packageDir = "") {
  const root = packageDir ? `${packageDir}/` : "";
  const conventional = [
    "src/index.css", "src/main.css", "src/global.css", "src/globals.css", "src/styles.css", "src/app.css", "src/tailwind.css", "src/theme.css", "src/variables.css", "src/tokens.css", "src/reset.css", "src/base.css",
    "app/globals.css", "styles/global.css", "styles/globals.css", "styles/index.css", "styles/tailwind.css", "styles/theme.css", "styles/variables.css",
  ].map((suffix) => `${root}${suffix}`);
  const discovered = [...files.tree.keys()]
    .filter((candidate) => candidate.startsWith(root) && GLOBAL_STYLE_BASENAMES.has(candidate.split("/").pop().toLowerCase()))
    .filter((candidate) => !candidate.includes("/node_modules/") && !candidate.includes("/components/"));
  // Conventions first: index.css should precede app.css just as it would from a
  // normal application entry. A stable order makes preview caching dependable.
  return [...new Set([...conventional.filter((candidate) => files.has(candidate)), ...discovered])]
    .filter((candidate) => candidate !== filePath)
    .slice(0, 12);
}

function summarizeStyleEnvironment({ files, modules, globalStyles, packageJson, configPaths }) {
  const styles = modules.filter((item) => resolver.isStyleSpecifier(item.path)).map((item) => item.path);
  const assets = modules.filter((item) => resolver.isAssetSpecifier(item.path)).map((item) => item.path);
  const source = styles
    .map((filePath) => files.contents.get(filePath)?.toString("utf8") || "")
    .join("\n");
  const packageText = packageJson?.text || "";
  const tailwind = /tailwindcss|@tailwind|@import\s+["']tailwindcss/i.test(`${source}\n${packageText}`);
  const supportsDark = /(^|[\s,{])\.dark\b|\[data-theme\s*=\s*["']?dark|prefers-color-scheme\s*:\s*dark|next-themes/i.test(`${source}\n${packageText}`);
  const defaultTheme = /color-scheme\s*:\s*dark|defaultTheme\s*[:=]\s*["']dark/i.test(source) ? "dark" : "light";
  return {
    global: globalStyles,
    imported: styles.filter((path) => !globalStyles.includes(path)),
    assets,
    tailwind: {
      detected: tailwind,
      config: configPaths.tailwind || "",
      postcss: configPaths.postcss || "",
      // The sandbox's isolated runtime is intentionally used when the virtual
      // repository cannot run a PostCSS config. This is exposed to diagnostics
      // instead of implying that a custom Tailwind build was silently applied.
      strategy: tailwind ? "sandbox-runtime" : "none",
    },
    theme: { supportsDark, default: defaultTheme },
  };
}

// ---------------------------------------------------------------------------
// Loaders
// ---------------------------------------------------------------------------
function loaderFor(path) {
  const extension = resolver.extensionOf(path);
  if (ASSET_EXTENSIONS.includes(extension)) return "dataurl";
  if (resolver.isCssModule(path)) return "local-css";
  return LOADERS[extension] || "jsx";
}

function assetLoaderMap() {
  return ASSET_EXTENSIONS.reduce((map, extension) => ({ ...map, [extension]: "dataurl" }), {});
}

// ---------------------------------------------------------------------------
// esbuild plugin: resolution + loading against the virtual filesystem
// ---------------------------------------------------------------------------
function createPreviewPlugin(context) {
  const { files, aliases, targetPath, externals, warnings, failures, depths, loaded } = context;

  const recordExternal = (specifier) => {
    externals.add(specifier);
    return { path: specifier, external: true };
  };

  return {
    name: "devdna-preview",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.kind === "entry-point") return { path: ENTRY_PATH, namespace: VIRTUAL_NAMESPACE };

        const specifier = args.path;

        // The generated entry's own imports.
        if (args.namespace === VIRTUAL_NAMESPACE) {
          if (specifier === TARGET_SPECIFIER) {
            depths.set(targetPath, 0);
            return { path: targetPath, namespace: REPO_NAMESPACE };
          }
          if (specifier.endsWith("runtime.jsx")) return { path: RUNTIME_PATH, namespace: VIRTUAL_NAMESPACE };
          const globalIndex = /^devdna-preview-global-style-(\d+)$/.exec(specifier)?.[1];
          if (globalIndex !== undefined && context.globalStyles[Number(globalIndex)]) {
            return { path: context.globalStyles[Number(globalIndex)], namespace: REPO_NAMESPACE };
          }
          return recordExternal(specifier);
        }

        const importer = args.importer || "";
        const parentDepth = depths.get(importer) ?? 0;

        // Bare CSS framework entries (@import "tailwindcss") are directives, not
        // modules. Swap in an empty stylesheet and say so in the warnings.
        if (args.kind === "import-rule" && resolver.isBareSpecifier(specifier) && !resolver.applyAlias(specifier, aliases)) {
          if (STYLE_FRAMEWORKS.has(specifier)) {
            warnings.push(`"${specifier}" is a CSS framework entry point; the preview supplies its utility classes at runtime instead of compiling them.`);
          } else {
            warnings.push(`Skipped CSS import "${specifier}" because it comes from a package rather than the repository.`);
          }
          return { path: EMPTY_STYLE, namespace: VIRTUAL_NAMESPACE };
        }

        const resolved = resolver.resolveImport(specifier, importer, (candidate) => files.has(candidate), aliases);

        if (resolved.kind === "bare") return recordExternal(specifier);

        let target = resolved.path;
        if (!target && files.truncated) {
          for (const candidate of resolved.candidates) {
            if (await files.probe(candidate)) {
              target = candidate;
              break;
            }
          }
        }

        if (!target) {
          // A url() inside CSS should not fail the whole build.
          if (args.kind === "url-token") {
            warnings.push(`Asset "${specifier}" referenced from ${importer} could not be found in the repository.`);
            return { path: specifier, external: true };
          }
          const failure = previewFailure(FAILURE.DEPENDENCY, "Preview build failed", `Unable to resolve: ${specifier}`, {
            specifier,
            importer,
            detail: `Looked for ${resolved.candidates.slice(0, 6).join(", ")}`,
          });
          failures.push(failure);
          return { errors: [{ text: `Unable to resolve "${specifier}" from ${importer}`, detail: failure }] };
        }

        if (parentDepth + 1 > MAX_DEPTH) {
          const failure = previewFailure(FAILURE.GRAPH_TOO_LARGE, "Preview unavailable", "This component requires a large application dependency graph that cannot safely be reconstructed in the preview environment.", {
            specifier,
            importer,
            detail: `Import depth exceeded ${MAX_DEPTH} levels.`,
          });
          failures.push(failure);
          return { errors: [{ text: `Import depth limit reached at ${specifier}`, detail: failure }] };
        }

        const existing = depths.get(target);
        depths.set(target, existing === undefined ? parentDepth + 1 : Math.min(existing, parentDepth + 1));
        return { path: target, namespace: REPO_NAMESPACE };
      });

      build.onLoad({ filter: /.*/, namespace: VIRTUAL_NAMESPACE }, (args) => {
        if (args.path === ENTRY_PATH) return { contents: context.entrySource, loader: "jsx", resolveDir: "devdna-preview" };
        if (args.path === RUNTIME_PATH) return { contents: context.runtimeSource, loader: "jsx", resolveDir: "devdna-preview" };
        if (args.path === EMPTY_STYLE) return { contents: "", loader: "css" };
        return { contents: "export default undefined;", loader: "js" };
      });

      build.onLoad({ filter: /.*/, namespace: REPO_NAMESPACE }, async (args) => {
        if (loaded.size >= MAX_MODULES && !loaded.has(args.path)) {
          const failure = previewFailure(FAILURE.GRAPH_TOO_LARGE, "Preview unavailable", "This component requires a large application dependency graph that cannot safely be reconstructed in the preview environment.", {
            detail: `The preview stops after ${MAX_MODULES} repository modules.`,
          });
          failures.push(failure);
          return { errors: [{ text: `Module limit of ${MAX_MODULES} reached at ${args.path}`, detail: failure }] };
        }

        let buffer;
        try {
          buffer = await files.read(args.path);
        } catch (error) {
          const failure = error.preview || previewFailure(FAILURE.SOURCE_LOAD, "Preview source unavailable", `Unable to read ${args.path} from the repository.`);
          failures.push(failure);
          return { errors: [{ text: failure.message, detail: failure }] };
        }

        const loader = loaderFor(args.path);
        if (loader === "dataurl" && files.isOversizedAsset(args.path)) {
          return {
            contents: `export default ${JSON.stringify(files.oversizedAssetDataUrl(args.path))};`,
            loader: "js",
          };
        }
        if (loader === "dataurl" && buffer.length > MAX_ASSET_BYTES) {
          const failure = previewFailure(FAILURE.ASSET, "Preview build failed", `Asset ${args.path} is ${Math.round(buffer.length / 1024)} KB, above the ${Math.round(MAX_ASSET_BYTES / 1024)} KB preview limit.`, {
            specifier: args.path,
          });
          failures.push(failure);
          return { errors: [{ text: failure.message, detail: failure }] };
        }

        loaded.set(args.path, buffer.length);
        const total = [...loaded.values()].reduce((sum, value) => sum + value, 0);
        if (total > MAX_TOTAL_BYTES) {
          const failure = previewFailure(FAILURE.GRAPH_TOO_LARGE, "Preview unavailable", "This component requires a large application dependency graph that cannot safely be reconstructed in the preview environment.", {
            detail: `Combined source exceeded ${Math.round(MAX_TOTAL_BYTES / 1024)} KB.`,
          });
          failures.push(failure);
          return { errors: [{ text: failure.message, detail: failure }] };
        }

        return loader === "dataurl"
          ? { contents: new Uint8Array(buffer), loader }
          : { contents: buffer.toString("utf8"), loader };
      });
    },
  };
}

// ---------------------------------------------------------------------------
// esbuild invocation
// ---------------------------------------------------------------------------
function loadEsbuild() {
  try {
    // eslint-disable-next-line global-require
    return require("esbuild");
  } catch {
    throw failureError(
      FAILURE.BUNDLER_MISSING,
      "Preview bundler unavailable",
      "The preview bundler is not installed on the server. Run `npm install` in the backend directory to enable component previews.",
    );
  }
}

// Only safe, non-secret values are ever substituted into repository code.
const SAFE_DEFINE = {
  "process.env.NODE_ENV": '"development"',
  "process.env": "{}",
  "import.meta.env": '{"MODE":"development","DEV":true,"PROD":false,"SSR":false,"BASE_URL":"/"}',
  "import.meta.hot": "undefined",
  global: "globalThis",
};

async function runEsbuild(esbuild, context) {
  const result = await esbuild.build({
    entryPoints: [{ in: ENTRY_STUB, out: "preview" }],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2020",
    platform: "browser",
    outdir: "/devdna-preview",
    jsx: "automatic",
    jsxImportSource: "react",
    sourcemap: false,
    minify: false,
    metafile: true,
    treeShaking: true,
    legalComments: "none",
    logLevel: "silent",
    logLimit: 25,
    charset: "utf8",
    define: SAFE_DEFINE,
    loader: assetLoaderMap(),
    conditions: ["browser", "import", "module", "default"],
    plugins: [createPreviewPlugin(context)],
  });

  const output = result.outputFiles || [];
  return {
    code: output.find((file) => file.path.endsWith(".js"))?.text || "",
    css: output.find((file) => file.path.endsWith(".css"))?.text || "",
    warnings: (result.warnings || []).map((warning) => warning.text),
    metafile: result.metafile,
  };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(failureError(FAILURE.TIMEOUT, "Preview build timed out", `The preview build exceeded ${Math.round(ms / 1000)} seconds. The component's dependency graph is likely too large to reconstruct.`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Maps an esbuild failure onto the most specific category we recorded.
function categorizeBuildError(error, failures) {
  if (error.preview) return error.preview;
  const tagged = (error.errors || []).map((item) => item.detail).find((detail) => detail?.category);
  if (tagged) return tagged;
  if (failures.length) return failures[0];

  const first = (error.errors || [])[0];
  if (!first) {
    return previewFailure(FAILURE.INTERNAL, "Preview build failed", error.message || "The preview bundler failed unexpectedly.");
  }
  const location = first.location
    ? { file: first.location.file, line: first.location.line, column: first.location.column, lineText: first.location.lineText }
    : null;
  const isStyle = /\.(css|scss|sass|less|styl)$/i.test(location?.file || "");
  return previewFailure(
    isStyle ? FAILURE.STYLE : FAILURE.COMPILE,
    isStyle ? "Preview stylesheet error" : "Preview compilation failed",
    first.text,
    { location, detail: location?.lineText?.trim() || "" },
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
/*
 * Builds a preview bundle for one repository file.
 *   { owner, repo, ref, path, exportName, componentName, props }
 * Resolves to { ok: true, code, css, importMap, ... } or
 *             { ok: false, failure, stages, warnings }.
 */
async function buildPreview({ owner, repo, ref, path: filePath, exportName = "", componentName = "", props = {}, mode = "mount" }) {
  const stages = createStages();
  const warnings = [];
  const failures = [];
  const started = Date.now();

  try {
    const esbuild = loadEsbuild();

    stages.begin("source");
    const files = await new RepositoryFiles(owner, repo, ref).load();
    if (!files.has(filePath) && !(await files.probe(filePath))) {
      throw failureError(FAILURE.SOURCE_LOAD, "Preview source unavailable", `${filePath} was not found on branch ${ref}.`, { specifier: filePath });
    }
    const previewCacheKey = `preview:v2:${owner}/${repo}@${ref}:${filePath}:${files.tree.get(filePath)?.sha || ""}:${files.treeSha}:${exportName}:${mode}`;
    const cachedPreview = await getCachedDerived(previewCacheKey);
    if (cachedPreview) return { ...cachedPreview, cached: true };
    stages.finish("source", `${files.tree.size} repository files indexed${files.truncated ? " (tree truncated)" : ""}`);

    stages.begin("exports");
    const configPaths = {
      tailwind: files.findNearest(["tailwind.config.js", "tailwind.config.ts", "tailwind.config.mjs", "tailwind.config.cjs"], filePath)?.path || "",
      postcss: files.findNearest(["postcss.config.js", "postcss.config.mjs", "postcss.config.cjs", "postcss.config.ts"], filePath)?.path || "",
    };
    const packageLocation = files.findNearest(CONFIG_NAMES.packageJson, filePath);
    const globalStyles = findGlobalStylePaths(files, filePath, packageLocation?.dir || "");
    const entrySource = buildEntrySource({
      exportName,
      componentName: componentName || exportName || "Component",
      initialProps: props,
      mode,
      globalStyles,
    });
    stages.finish(
      "exports",
      mode === "entry" ? "Running the module as an application entry point" : exportName ? `Rendering export "${exportName}"` : "Rendering the module's default export",
    );

    stages.begin("graph");
    const [packageJson, viteConfig, tsconfig, jsconfig] = await Promise.all([
      files.readNearest(CONFIG_NAMES.packageJson, filePath),
      files.readNearest(CONFIG_NAMES.vite, filePath),
      files.readNearest(CONFIG_NAMES.tsconfig, filePath),
      files.readNearest(CONFIG_NAMES.jsconfig, filePath),
    ]);
    const aliases = resolver.buildAliases([
      { type: "vite", text: viteConfig.text, dir: viteConfig.dir },
      { type: "tsconfig", text: tsconfig.text, dir: tsconfig.dir },
      { type: "jsconfig", text: jsconfig.text, dir: jsconfig.dir },
    ]);

    const context = {
      files,
      aliases,
      targetPath: filePath,
      globalStyles,
      entrySource,
      runtimeSource: buildRuntimeSource({ providers: [] }),
      externals: new Set(),
      warnings,
      failures,
      depths: new Map(),
      loaded: new Map(),
    };

    let build = await withTimeout(runEsbuild(esbuild, context), BUILD_TIMEOUT_MS);

    // Second pass only when the repository actually depends on a context library
    // we can mock. Sources are already cached, so this costs no extra requests.
    const providers = detectProviders([...context.externals]);
    if (providers.length) {
      context.runtimeSource = buildRuntimeSource({ providers });
      failures.length = 0;
      context.loaded = new Map();
      context.depths = new Map();
      build = await withTimeout(runEsbuild(esbuild, context), BUILD_TIMEOUT_MS);
    }
    stages.finish("graph", `${context.loaded.size} repository modules, ${Math.round([...context.loaded.values()].reduce((sum, value) => sum + value, 0) / 1024)} KB`);

    stages.begin("dependencies");
    const importMap = buildImportMap([...context.externals], packageJson.text);
    warnings.push(...importMap.warnings);
    for (const item of importMap.unresolved) {
      warnings.push(`${item.name} is ${item.reason}; the preview loads its latest published build.`);
    }
    stages.finish("dependencies", importMap.packages.length ? importMap.packages.map((item) => `${item.name}@${item.version}`).join(", ") : "React only");

    stages.begin("bundle");
    warnings.push(...build.warnings);
    stages.finish("bundle", `${Math.round(build.code.length / 1024)} KB JavaScript${build.css ? `, ${Math.round(build.css.length / 1024)} KB CSS` : ""}`);

    const modules = [...context.loaded.entries()]
      .map(([path, bytes]) => ({ path, bytes, depth: context.depths.get(path) ?? 0 }))
      .sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
    const styleEnvironment = summarizeStyleEnvironment({ files, modules, globalStyles, packageJson, configPaths });

    const result = {
      ok: true,
      path: filePath,
      ref,
      mode,
      exportName,
      component: componentName || exportName || "Component",
      code: build.code,
      css: build.css,
      importMap: importMap.imports,
      react: importMap.react,
      packages: importMap.packages,
      providers: providers.map((provider) => ({ id: provider.id, label: provider.label, package: provider.package })),
      styles: styleEnvironment,
      assets: styleEnvironment.assets,
      theme: styleEnvironment.theme,
      modules,
      moduleCount: modules.length,
      totalBytes: [...context.loaded.values()].reduce((sum, value) => sum + value, 0),
      truncatedTree: files.truncated,
      warnings: [...new Set(warnings)].slice(0, 25),
      stages: stages.list(),
      buildMs: Date.now() - started,
    };
    await cacheDerived(previewCacheKey, result, { resourceType: "preview", owner, repository: repo, branch: ref, path: filePath, sha: files.tree.get(filePath)?.sha || "" });
    return result;
  } catch (error) {
    const failure = categorizeBuildError(error, failures);
    const currentStage = stages.list().find((stage) => stage.status === "running")?.id || "bundle";
    stages.fail(currentStage, failure.message);
    if (error.isGitHubError) {
      return {
        ok: false,
        path: filePath,
        failure: previewFailure(FAILURE.SOURCE_LOAD, "Preview source unavailable", error.githubMessage || "GitHub could not return this file."),
        stages: stages.list(),
        warnings,
        buildMs: Date.now() - started,
      };
    }
    return { ok: false, path: filePath, failure, stages: stages.list(), warnings: [...new Set(warnings)].slice(0, 25), buildMs: Date.now() - started };
  }
}

module.exports = { buildPreview, loaderFor, createStages, RepositoryFiles, oversizedAssetPlaceholder };
