const { CDN_ORIGIN } = require("./previewConfig");
const { packageNameOf, stripQuery } = require("./moduleResolver");

/*
 * importMap.js
 * ------------
 * Turns the bare specifiers esbuild actually left external into a browser
 * import map pinned to the versions declared by the repository itself.
 *
 * Two rules matter here:
 *  1. Versions come from the repository's package.json, never from a hardcoded
 *     list of "supported" libraries.
 *  2. Every third-party entry is loaded with ?external=react,react-dom so the
 *     package shares the single React instance the preview mounts with.
 *     Without this, two React copies load and every hook call throws.
 */

// Used only when the repository does not declare React (or declares one that
// predates createRoot, which the preview requires).
const FALLBACK_REACT_VERSION = "18.3.1";
const MIN_REACT_MAJOR = 18;

// Packages the preview runtime provides. They are pinned together so that
// react-dom always matches react.
const RUNTIME_ROOTS = new Set(["react", "react-dom"]);

// Bare CSS specifiers that are framework directives rather than real modules.
const STYLE_FRAMEWORKS = new Set(["tailwindcss", "tailwindcss/base", "tailwindcss/components", "tailwindcss/utilities", "tw-animate-css"]);

const FIREBASE_SHARED_INTERNALS = ["@firebase/app", "@firebase/component", "@firebase/util"];

function isFirebaseSpecifier(name = "") {
  return name === "firebase" || name.startsWith("@firebase/");
}

function readDependencies(packageJsonText = "") {
  try {
    const parsed = JSON.parse(packageJsonText);
    return {
      ...(parsed.peerDependencies || {}),
      ...(parsed.devDependencies || {}),
      ...(parsed.dependencies || {}),
    };
  } catch {
    return {};
  }
}

/*
 * Extracts an exact version from a semver range.
 * "^1.2.3" -> "1.2.3", "~0.4" -> "0.4", ">=2.0.0 <3" -> "2.0.0", "*" -> "".
 * Ranges the CDN cannot serve (workspace:, file:, link:, git, http) yield "".
 */
function pinnedVersion(range = "") {
  const value = String(range).trim();
  if (!value || /^(workspace:|file:|link:|portal:|git|https?:|github:)/i.test(value)) return "";
  const npmAlias = value.match(/^npm:.*@(\d[^\s]*)$/i);
  const source = npmAlias ? npmAlias[1] : value;
  return source.match(/\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?/)?.[0] || "";
}

function majorOf(version = "") {
  return Number(String(version).split(".")[0] || 0);
}

function resolveReactVersion(dependencies) {
  const declared = pinnedVersion(dependencies.react);
  if (!declared || majorOf(declared) < MIN_REACT_MAJOR) return { version: FALLBACK_REACT_VERSION, declared };
  return { version: declared, declared };
}

function subpathOf(specifier, packageName) {
  const clean = stripQuery(specifier);
  return clean.length > packageName.length ? clean.slice(packageName.length) : "";
}

/*
 * Builds the import map.
 *   specifiers        every bare specifier esbuild marked external
 *   packageJsonText   the nearest package.json to the previewed file
 *
 * Returns { imports, react, packages, warnings, unresolved }.
 * `unresolved` lists packages that are declared in a way the CDN cannot serve
 * (workspace/file/git links) or not declared at all, so the caller can report a
 * precise dependency error instead of a blank preview.
 */
function buildImportMap(specifiers = [], packageJsonText = "") {
  const dependencies = readDependencies(packageJsonText);
  const { version: reactVersion, declared: declaredReact } = resolveReactVersion(dependencies);
  const reactDependency = `?deps=react@${reactVersion}`;

  const imports = {
    react: `${CDN_ORIGIN}/react@${reactVersion}`,
    "react/jsx-runtime": `${CDN_ORIGIN}/react@${reactVersion}/jsx-runtime`,
    "react/jsx-dev-runtime": `${CDN_ORIGIN}/react@${reactVersion}/jsx-dev-runtime`,
    "react-dom": `${CDN_ORIGIN}/react-dom@${reactVersion}${reactDependency}`,
    "react-dom/client": `${CDN_ORIGIN}/react-dom@${reactVersion}/client${reactDependency}`,
  };

  const packages = [];
  const warnings = [];
  const unresolved = [];
  const seenPackages = new Set(RUNTIME_ROOTS);

  if (declaredReact && declaredReact !== reactVersion) {
    warnings.push(`Repository declares react@${declaredReact}; the preview runs react@${reactVersion} because it needs createRoot.`);
  }

  for (const specifier of [...new Set(specifiers)]) {
    const clean = stripQuery(specifier);
    if (!clean || imports[clean]) continue;

    const name = packageNameOf(clean);
    if (RUNTIME_ROOTS.has(name)) {
      // A react/react-dom subpath we have not mapped yet, e.g. "react-dom/server".
      const suffix = name === "react-dom" ? reactDependency : "";
      imports[clean] = `${CDN_ORIGIN}/${name}@${reactVersion}${subpathOf(clean, name)}${suffix}`;
      continue;
    }
    if (STYLE_FRAMEWORKS.has(clean)) continue;

    const version = pinnedVersion(dependencies[name]);
    const subpath = subpathOf(clean, name);
    const pin = version ? `@${version}` : "";

    if (isFirebaseSpecifier(name)) {
      const firebaseVersion =
        pinnedVersion(dependencies.firebase) ||
        pinnedVersion(dependencies["@firebase/app"]) ||
        pinnedVersion(dependencies["@firebase/auth"]) ||
        version;
      const firebasePin = name === "firebase" && firebaseVersion ? `@${firebaseVersion}` : pin;
      const depsParam = firebaseVersion ? `&deps=firebase@${firebaseVersion}` : "";
      const externals = ["react", "react-dom", ...FIREBASE_SHARED_INTERNALS.filter((pkg) => pkg !== name)].join(",");
      imports[clean] = `${CDN_ORIGIN}/${name}${firebasePin}${subpath}?external=${externals}${depsParam}`;

      // Guarantee one shared @firebase/app, @firebase/component, and @firebase/util
      // instance across firebase/app, firebase/auth, and all @firebase/* modules.
      for (const internalPkg of FIREBASE_SHARED_INTERNALS) {
        if (!imports[internalPkg]) {
          const internalVer = pinnedVersion(dependencies[internalPkg]);
          const internalPin = internalVer ? `@${internalVer}` : "";
          const internalDeps = firebaseVersion ? `?deps=firebase@${firebaseVersion}` : "";
          imports[internalPkg] = `${CDN_ORIGIN}/${internalPkg}${internalPin}${internalDeps}`;
        }
      }
      if (!imports["firebase/app"]) {
        const fbAppPin = firebaseVersion ? `@${firebaseVersion}` : "";
        const depsSuffix = firebaseVersion ? `&deps=firebase@${firebaseVersion}` : "";
        imports["firebase/app"] = `${CDN_ORIGIN}/firebase${fbAppPin}/app?external=react,react-dom,@firebase/app,@firebase/component,@firebase/util${depsSuffix}`;
      }
    } else {
      imports[clean] = `${CDN_ORIGIN}/${name}${pin}${subpath}?external=react,react-dom`;
    }

    if (!seenPackages.has(name)) {
      seenPackages.add(name);
      packages.push({ name, version: version || "unpinned", declared: dependencies[name] || "" });
      if (!(name in dependencies)) {
        unresolved.push({ name, reason: "not listed in package.json" });
      } else if (!version) {
        unresolved.push({ name, reason: `version "${dependencies[name]}" cannot be served from a CDN` });
      }
    }
  }

  return { imports, react: reactVersion, packages, warnings, unresolved };
}

module.exports = {
  CDN_ORIGIN,
  FALLBACK_REACT_VERSION,
  STYLE_FRAMEWORKS,
  readDependencies,
  pinnedVersion,
  buildImportMap,
};
