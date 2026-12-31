
const path = require("path");
const { builtinModules } = require("module");

const {
  componentForPath,
  isManifest,
  languageFor,
  roleForPath,
} = require("./fileClassifier");

const {
  resolveImport,
} = require("./dependencyParser");

const { findEntryPoints } = require("./entryPointDetector");
const { calculateMetrics } = require("./architectureMetrics");
const { buildDependencyView } = require("./dependencyGraph");
const { buildApplicationFlow } = require("./flowAnalyzer");

// Increment this when changing architecture analysis logic.
// This prevents older cached architecture results from being reused.
const ANALYSIS_VERSION = 5;
const {analyzeSource,pythonTarget,connect}=require("./sourceEvidence")

const cleanId = (value) =>
  String(value).replace(/[^a-zA-Z0-9-]/gu,c=>"_"+c.codePointAt(0).toString(16)+"_");

const unique = (items) => [...new Set(items)];

const PACKAGE_TECHNOLOGIES = new Map([
  ["react", "React"],
  ["react-dom", "React"],
  ["next", "Next.js"],
  ["vue", "Vue"],
  ["@angular/core", "Angular"],

  ["express", "Express"],
  ["fastify", "Fastify"],
  ["koa", "Koa"],
  ["@nestjs/core", "NestJS"],

  ["mongoose", "MongoDB"],
  ["mongodb", "MongoDB"],
  ["pg", "PostgreSQL"],
  ["@prisma/client", "Prisma"],
  ["sequelize", "Sequelize"],

  ["axios", "Axios"],
  ["@octokit/rest", "GitHub API"],

  ["openai", "OpenAI"],
  ["@anthropic-ai/sdk", "Anthropic"],
  ["@google/generative-ai", "Gemini"],

  ["vite", "Vite"],
  ["tailwindcss", "Tailwind CSS"],
  ["react-router", "React Router"],
  ["react-router-dom", "React Router"],
  ["@tanstack/react-query", "TanStack Query"],
  ["zod", "Zod"],
  ["dotenv", "dotenv"],
  ["socket.io-client", "Socket.IO"],
  ["socket.io", "Socket.IO"],
]);

const BUILTIN_MODULES = new Set(
  builtinModules.flatMap((name) => [
    name,
    `node:${name}`,
  ])
);

function packageName(specifier) {
  if (!specifier) return "";

  if (specifier.startsWith("@")) {
    return specifier.split("/").slice(0, 2).join("/");
  }

  return specifier.split("/")[0];
}

function packageDependencies(file) {
  try {
    const pkg = JSON.parse(file.content);

    return Object.keys({
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
      ...(pkg.optionalDependencies || {}),
      ...(pkg.peerDependencies || {}),
    });
  } catch {
    return [];
  }
}

// Remove JSONC comments without accidentally deleting URLs
// or comment-like text inside quoted strings.
function stripJsonComments(value) {
  return String(value || "").replace(
    /\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm,
    (match, prefix = "") =>
      match.startsWith("/*") ? " " : prefix
  );
}

// Read configured path aliases from tsconfig/jsconfig.
function aliasesFromConfig(files) {
  const aliases = Object.create(null);

  files
    .filter((file) =>
      /(?:^|\/)(?:tsconfig|jsconfig)\.json$/i.test(file.path)
    )
    .forEach((file) => {
      try {
        const config = JSON.parse(
          stripJsonComments(file.content)
        );

        const configDirectory = path.posix.dirname(file.path);

        const baseUrl =
          config.compilerOptions?.baseUrl || ".";

        Object.entries(
          config.compilerOptions?.paths || {}
        ).forEach(([name, targets]) => {
          aliases[name] = (
            Array.isArray(targets) ? targets : [targets]
          ).map((target) =>
            path.posix.normalize(
              path.posix.join(
                configDirectory,
                baseUrl,
                target
              )
            )
          );
        });
      } catch {
        // Invalid configuration is ignored.
      }
    });

  return aliases;
}

function matchesAlias(specifier, aliases) {
  return Object.keys(aliases).some((alias) => {
    if (alias.endsWith("/*")) {
      return specifier.startsWith(alias.slice(0, -1));
    }

    return (
      specifier === alias ||
      specifier.startsWith(`${alias}/`)
    );
  });
}

// Detect languages, configurations and technologies.
// Only confirmed technologies enter the main technology list.
// Manifest-only dependencies remain declared evidence.
function detectTechnologyEvidence(
  files,
  externalImportRecords
) {
  const evidence = [];

  const add = (
    name,
    kind,
    file,
    detail,
    confidence = "confirmed"
  ) => {
    const alreadyExists = evidence.some(
      (item) =>
        item.name === name &&
        item.file === file &&
        item.kind === kind &&
        item.detail === detail
    );

    if (!alreadyExists) {
      evidence.push({
        name,
        kind,
        file,
        detail,
        confidence,
      });
    }
  };

  files.forEach((file) => {
    const extension = path.posix
      .extname(file.path)
      .toLowerCase();

    const language = {
      ".js": "JavaScript",
      ".jsx": "JavaScript",
      ".mjs": "JavaScript",
      ".cjs": "JavaScript",
      ".ts": "TypeScript",
      ".tsx": "TypeScript",
      ".py": "Python",
      ".java": "Java",
      ".go": "Go",
      ".rs": "Rust",
    }[extension];

    if (language) {
      add(
        language,
        "source-file",
        file.path,
        `Source file extension ${extension}`
      );
    }

    if (
      /(^|\/)dockerfile$/i.test(file.path) ||
      /(^|\/)docker-compose(?:\.ya?ml)?$/i.test(file.path)
    ) {
      add(
        "Docker",
        "configuration",
        file.path,
        "Docker configuration file"
      );
    }

    if (
      /(^|\/)\.github\/workflows\/.*\.ya?ml$/i.test(
        file.path
      )
    ) {
      add(
        "GitHub Actions",
        "configuration",
        file.path,
        "GitHub Actions workflow file"
      );
    }

    if (/(^|\/)(requirements\.txt|pyproject\.toml)$/.test(file.path)){
      for(const name of ["django","flask","fastapi","sqlalchemy","pydantic","pytest"]){
        const pattern=new RegExp("(?:^|[\\n,\\[])[ \\t]*[\\x22']?"+name+"(?=[\\s=~<>!\\x22'\\[]|$)","im")
        if(pattern.test(file.content))add(name,"declared-dependency",file.path,name,"declared")
      }
    }
    if (path.posix.basename(file.path) === "package.json") {
      packageDependencies(file).forEach((dependency) => {
        const technology =
          PACKAGE_TECHNOLOGIES.get(dependency);

        if (technology) {
          add(
            technology,
            "declared-dependency",
            file.path,
            dependency,
            "declared"
          );
        }
      });
    }
  });

  // Confirm technology usage only when a source file actually imports it.
  externalImportRecords.forEach(({ file, record }) => {
    const dependency = record.kind==="python"?record.specifier.split(".")[0]:packageName(record.specifier);

    const technology =
      PACKAGE_TECHNOLOGIES.get(dependency);

    if (technology) {
      add(
        technology,
        "source-import",
        file,
        record.specifier,
        "confirmed"
      );
    }
  });

  const technologies = unique(
    evidence
      .filter(
        (item) => item.confidence === "confirmed"
      )
      .map((item) => item.name)
  ).sort((a, b) => a.localeCompare(b));

  return {
    technologies,
    technologyEvidence: evidence,
  };
}

// Create a consistent representation of an analyzed source file.
function makeFile(file) {
  return {
    id: `file-${cleanId(file.path)}`,
    name: path.posix.basename(file.path),
    path: file.path,
    language: languageFor(file.path),
    role: roleForPath(file.path),
    layer: componentForPath(file.path),
    confidence: "high",
  };
}

// Group source files by their actual repository directories.
function collectModules(files) {
  const modules = new Map();

  files.forEach((file) => {
    const folder = path.posix.dirname(file.path);

    if (!folder || folder === ".") return;

    const item = modules.get(folder) || {
      id: `module-${cleanId(folder)}`,
      name: path.posix.basename(folder),
      path: folder,
      files: [],
    };

    item.files.push(file.path);
    modules.set(folder, item);
  });

  return [...modules.values()]
    .map((module) => ({
      ...module,
      responsibility:
        "Files grouped by their actual repository directory",
      technologies: unique(
        module.files
          .map((file) => languageFor(file))
          .filter(Boolean)
      ),
      confidence: "high",
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

// Assign every file to one primary architectural group.
// This avoids duplicate memberships and misleading connections.
function groupForFile(file) {
  const filePath = file.path.replace(/\\/g, "/");
  const lowerPath = filePath.toLowerCase();

  const role = roleForPath(filePath) || "";
  const layer = componentForPath(filePath) || "";

  if (/route/.test(role.toLowerCase())) {
    return {
      id: "system-api-routes",
      label: "API routes",
      type: "routes",
      role: "Files classified as routes",
    };
  }

  if (/controller/.test(role.toLowerCase())) {
    return {
      id: "system-controllers",
      label: "Controllers",
      type: "controller",
      role: "Files classified as controllers",
    };
  }

  if (/service/.test(role.toLowerCase())) {
    return {
      id: "system-services",
      label: "Services",
      type: "service",
      role: "Files classified as services",
    };
  }

  if (
    /data model|model|schema|entity/.test(
      role.toLowerCase()
    )
  ) {
    return {
      id: "system-models",
      label: "Data models",
      type: "model",
      role: "Files classified as data models",
    };
  }

  if (
    /configuration/.test(role.toLowerCase()) ||
    /(^|\/)(config|configs)\//i.test(lowerPath) ||
    /\.(config|conf)\.[^.]+$/i.test(filePath)
  ) {
    return {
      id: "system-configuration",
      label: "Configuration",
      type: "utility",
      role: "Configuration source files",
    };
  }

  if (
    /utility|helper|library/.test(role.toLowerCase()) ||
    /(^|\/)(utils?|helpers?|lib|hooks|context|store)\//i.test(lowerPath)
  ) {
    return {
      id: "system-utilities",
      label: "Utilities & Lib",
      type: "utility",
      role: "Shared utilities, hooks, and client/server helper modules",
    };
  }

  if (
    /page or view/.test(role.toLowerCase()) ||
    /(^|\/)(pages|views|screens)\//i.test(lowerPath)
  ) {
    return {
      id: "system-pages",
      label: "Pages & Views",
      type: "frontend",
      role: "Route pages and screen views",
    };
  }

  if (
    /ui component/.test(role.toLowerCase()) ||
    /(^|\/)components\//i.test(lowerPath)
  ) {
    return {
      id: "system-components",
      label: "UI Components",
      type: "frontend",
      role: "Reusable UI components",
    };
  }

  if (
    layer === "frontend" ||
    /(^|\/)(frontend|client)\//i.test(filePath)
  ) {
    return {
      id: "system-frontend",
      label: "Frontend",
      type: "frontend",
      role: "Frontend entry and application shell",
    };
  }

  if (
    layer === "backend" ||
    /(^|\/)(backend|server|api)\//i.test(filePath)
  ) {
    return {
      id: "system-backend",
      label: "Backend",
      type: "backend",
      role: "Backend source files",
    };
  }

  const firstDirectory = filePath.includes("/")
    ? filePath.split("/")[0]
    : "root";

  const safeDirectory = cleanId(
    firstDirectory || "root"
  );

  return {
    id: `system-area-${safeDirectory}`,
    label:
      firstDirectory === "root"
        ? "Root source files"
        : `${firstDirectory} area`,
    type: "module",
    role:
      "Source files grouped by their actual top-level directory",
  };
}

// Build groups using actual analyzed source files.
function componentGroups(files) {
  const groups = new Map();

  files.forEach((file) => {
    const metadata = groupForFile(file);

    const group = groups.get(metadata.id) || {
      ...metadata,
      files: [],
      confidence: "high",
    };

    group.files.push(file.path);
    groups.set(metadata.id, group);
  });

  return [...groups.values()]
    .map((group) => ({
      ...group,
      files: unique(group.files).sort((a, b) =>
        a.localeCompare(b)
      ),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

// Main architecture builder.
function buildArchitecture(loadedFiles = []) {
  // Only analyze files with readable source content.
  const allFiles = loadedFiles.filter(
    (file) =>
      file &&
      typeof file.path === "string" && !require("../aiSafety").sensitivePath(file.path) &&
      file.content !== undefined
  );

  // Keep manifests for technology evidence and alias resolution.
  // Exclude them from normal source-file dependency nodes.
  const source = allFiles.filter(
    (file) => !isManifest(file.path) && languageFor(file.path) && !/\.(?:json|html?|css|scss)$/i.test(file.path)
  );

  const filePaths = new Set(
    source.map((file) => file.path)
  );

  const configs=allFiles.filter(f=>/(^|\/)(tsconfig|jsconfig)\.json$/i.test(f.path)).sort((a,b)=>a.path.length-b.path.length)
  const byDirectory=new Map()
  function aliasesFor(file){
    const dir=path.posix.dirname(file)
    if(!byDirectory.has(dir))byDirectory.set(dir,aliasesFromConfig(configs.filter(c=>{
      const root=path.posix.dirname(c.path)
      return root==="."||file.startsWith(root+"/")
    })))
    return byDirectory.get(dir)
  }

  // Extract import statements from actual source files.
  const records=source.map(file=>({file:file.path,analysis:analyzeSource(file.content,file.path)}))
  const importRecords=records.flatMap(({file,analysis})=>analysis.imports.map(record=>({file,record})))
  const dependencies = [];
  const unresolvedImports = [];
  const externalPackages = [];
  const nodeBuiltins = [];
  const externalImportRecords = [];

  const seenEdges = new Set();
  const seenUnresolved = new Set();
  const seenExternal = new Set();
  const seenBuiltins = new Set();

  // Resolve every import against the analyzed repository file paths.
  importRecords.forEach(({ file, record }) => {
    const aliases=aliasesFor(file)
    const target = record.kind==="python"?pythonTarget(record,file,filePaths):resolveImport(
      record.specifier,
      file,
      filePaths,
      aliases
    );

    if (target) {
      const sourceId = `file-${cleanId(file)}`;
      const targetId = `file-${cleanId(target)}`;

      const edgeKey = `${sourceId}|${targetId}`;

      if (!seenEdges.has(edgeKey)) {
        seenEdges.add(edgeKey);

        dependencies.push({
          id: `imports-${cleanId(file)}-${cleanId(target)}`,
          source: sourceId,
          target: targetId,
          relationship: "imports",
          confidence: "high",
          importSource: file,
          importSpecifier: record.specifier,
          resolvedTarget: target,
          importKind: record.kind,line:record.line,
        });
      }

      return;
    }

    const aliasImport = matchesAlias(
      record.specifier,
      aliases
    );

    const conventionalAlias =
      record.specifier.startsWith("@/") ||
      record.specifier.startsWith("~/") ||
      record.specifier.startsWith("#/");

    const localImport =
      record.specifier.startsWith(".") ||
      record.specifier.startsWith("/") ||
      aliasImport ||
      conventionalAlias;

    if (localImport) {
      const key = `${file}|${record.specifier}|${record.kind}`;

      if (!seenUnresolved.has(key)) {
        seenUnresolved.add(key);

        unresolvedImports.push({
          source: file,
          specifier: record.specifier,
          kind: record.kind,line:record.line,
          reason:
            "Import appears to reference a repository file, but no matching analyzed file was found.",
        });
      }

      return;
    }

    const dependency = record.kind==="python"?record.specifier.split(".")[0]:packageName(record.specifier);

    // Built-in Node.js modules are not external npm packages.
    if (
      record.kind!=="python" && (BUILTIN_MODULES.has(record.specifier) ||
      BUILTIN_MODULES.has(dependency) ||
      BUILTIN_MODULES.has(`node:${dependency}`))
    ) {
      const key = `${file}|${record.specifier}`;

      if (!seenBuiltins.has(key)) {
        seenBuiltins.add(key);

        nodeBuiltins.push({
          source: file,
          module: record.specifier,
          kind: record.kind,line:record.line,
        });
      }

      return;
    }

    // External packages are recorded separately.
    externalImportRecords.push({
      file,
      record,
    });

    const key =
      `${file}|${dependency}|${record.specifier}`;

    if (!seenExternal.has(key)) {
      seenExternal.add(key);

      externalPackages.push({
        source: file,
        package: dependency,
        specifier: record.specifier,
        kind: record.kind,
      });
    }
  });

  const files = source.map(makeFile);

  const fileById = new Map(
    files.map((file) => [file.id, file])
  );

  const modules = collectModules(source);

  const {
    technologies,
    technologyEvidence,
  } = detectTechnologyEvidence(
    allFiles,
    externalImportRecords
  );

  // Every group is backed by actual scanned source files.
  const groups = componentGroups(source);

  const components = new Set(
    groups.map((group) => group.type)
  );

  const metrics = calculateMetrics({
    files,
    modules,
    dependencyEdges: dependencies,
    components,
  });

  // System View relationships come exclusively from resolved imports.
  const system = buildApplicationFlow({
    groups,
    dependencies,
    fileById,
  });

  connect(system,records,dependencies)
  const views = {
    system,
    dependency: {
      nodes: files,
      edges: dependencies,
      emptyState:
        "No resolved internal imports were detected between the analyzed source files.",
    },
  };

  // Direct dependents are calculated from verified dependency edges.
  const impact = Object.fromEntries(
    files.map((file) => [
      file.id,
      {
        directDependents: dependencies
          .filter((edge) => edge.target === file.id)
          .map((edge) => edge.source),
        indirectDependents: [],
      },
    ])
  );

  const dependencyView = buildDependencyView({
    files,
    dependencies,
    modules,
    cycles: metrics.cycles || [],
    source,
    unresolvedImports,
    externalPackages,
  });

  // Calculate indirect dependents using the real dependency graph.
  dependencyView.files.forEach((file) => {
    impact[file.id].indirectDependents =
      file.changeImpact.filter(
        (id) =>
          !impact[file.id].directDependents.includes(id)
      );
  });

  const sourceImportCount = dependencies.length;

  const summary = files.length
    ? `${files.length} source files analyzed. ${sourceImportCount} resolved internal import relationships were used to build the dependency graph. Groups are inferred from file roles. Imports are resolved statically. Client calls indicate possible runtime connections.`
    : "No source files with readable content were available for architecture analysis.";

  return {
    analysisVersion: ANALYSIS_VERSION,
    parseFailures:records.filter(r=>r.analysis.failed).map(r=>r.file),
    environmentNames:records.flatMap(r=>[...r.analysis.environment].map(name=>({name,file:r.file}))),

    technologies,
    technologyEvidence,

    files,
    modules,

    dependencies,
    unresolvedImports,
    externalPackages,
    nodeBuiltins,

    entryPoints: findEntryPoints(source),

    metrics,
    impact,

    dependencyView,
    views,

    components: [...components],

    summary,
  };
}

module.exports = {
  ANALYSIS_VERSION,
  buildArchitecture,
};
