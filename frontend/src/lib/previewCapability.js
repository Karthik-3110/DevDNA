import { parse } from "@babel/parser";

/*
 * previewCapability.js
 * --------------------
 * Answers one question: is this file a plausible frontend UI candidate?
 *
 * It deliberately does NOT try to prove that an export evaluates to a React
 * component. That check is impossible to do correctly from source — memo(),
 * forwardRef() and HOC wrappers all produce objects rather than functions — and
 * getting it wrong is what previously rejected valid components. Whether a
 * module renders is decided by React, at runtime, after a real bundle.
 */

const CODE_EXTENSIONS = /\.(jsx|tsx|js|ts|mjs|cjs)$/i;
const JSX_EXTENSIONS = /\.(jsx|tsx)$/i;
const PARSER_PLUGINS = ["jsx", "typescript", "classProperties", "decorators-legacy", "dynamicImport", "optionalChaining", "nullishCoalescingOperator", "topLevelAwait"];

const BACKEND_DIRECTORIES = /(^|\/)(server|backend|api|routes?|controllers?|models?|middlewares?|migrations?|seeds?|prisma)\//i;
const BACKEND_FILENAMES = /\.(controller|route|routes|model|schema|middleware|service|repository|resolver)\.(js|ts)$/i;
const BACKEND_MODULES = /\b(express|mongoose|sequelize|prisma|nodemailer|bcryptjs?|jsonwebtoken|node:|fs\/promises)\b/;
const PAGE_DIRECTORIES = /(^|\/)(pages?|views?|screens?|routes?|app)\//i;
const CONFIG_FILENAMES = /(^|\/)(vite|tailwind|postcss|eslint|jest|vitest|rollup|webpack|babel|next|nuxt|svelte|astro)\.config\.[cm]?[jt]s$/i;

// Human labels for the classifications required by the preview UI.
export const CLASSIFICATIONS = {
  component: { label: "React Component", previewable: true },
  page: { label: "React Page", previewable: true },
  layout: { label: "React Layout", previewable: true },
  "application-entry": { label: "Application Entry", previewable: true },
  hook: { label: "React Hook", previewable: false },
  utility: { label: "Utility", previewable: false },
  backend: { label: "Backend", previewable: false },
  config: { label: "Configuration", previewable: false },
  unknown: { label: "Unknown", previewable: false },
};

function parseModule(source) {
  return parse(source, { sourceType: "unambiguous", allowReturnOutsideFunction: true, errorRecovery: true, plugins: PARSER_PLUGINS });
}

export function importsFromSource(source = "") {
  try {
    return [
      ...new Set(
        parseModule(source)
          .program.body.filter((node) => ["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node.type))
          .map((node) => node.source?.value)
          .filter(Boolean),
      ),
    ];
  } catch {
    return [];
  }
}

// Walks the whole program looking for evidence of rendered UI anywhere, rather
// than tying the evidence to one particular export.
function walk(node, visit, seen = new Set()) {
  if (!node || typeof node !== "object" || seen.has(node)) return;
  seen.add(node);
  if (node.type && visit(node) === false) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "extra" || key === "leadingComments" || key === "trailingComments") continue;
    if (Array.isArray(value)) value.forEach((item) => walk(item, visit, seen));
    else if (value && typeof value === "object") walk(value, visit, seen);
  }
}

function collectEvidence(ast) {
  const evidence = { jsx: false, createElement: false, createRoot: false, hooks: false, moduleExports: false, requireCall: false };
  walk(ast.program, (node) => {
    if (node.type === "JSXElement" || node.type === "JSXFragment") evidence.jsx = true;
    if (node.type === "CallExpression") {
      const callee = node.callee;
      const name = callee?.type === "MemberExpression" ? callee.property?.name : callee?.name;
      if (name === "createElement") evidence.createElement = true;
      if (name === "createRoot" || name === "hydrateRoot" || (callee?.type === "MemberExpression" && callee.object?.name === "ReactDOM" && name === "render")) evidence.createRoot = true;
      if (typeof name === "string" && /^use[A-Z]/.test(name)) evidence.hooks = true;
      if (callee?.name === "require") evidence.requireCall = true;
    }
    if (node.type === "MemberExpression" && node.object?.name === "module" && node.property?.name === "exports") evidence.moduleExports = true;
    return true;
  });
  return evidence;
}

// Unwraps memo(forwardRef(Component)) far enough to recover a display name.
function nameFromInitializer(node, fallback = "") {
  if (!node) return fallback;
  if (node.type === "Identifier") return node.name;
  if (node.type === "CallExpression") {
    const wrapped = node.arguments?.[0];
    const inner = nameFromInitializer(wrapped, "");
    if (inner) return inner;
    const callee = node.callee;
    return callee?.type === "MemberExpression" ? callee.property?.name || fallback : callee?.name || fallback;
  }
  if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ClassDeclaration") return node.id?.name || fallback;
  return fallback;
}

/*
 * Lists every export the module declares, with a display name and a hint about
 * whether it looks like a component. The hint only orders the export selector;
 * it never gates the preview.
 */
export function analyzeModule(source) {
  const ast = parseModule(source);
  const exports = [];
  const seen = new Set();

  const add = (name, exportedAs, node) => {
    if (!exportedAs || seen.has(exportedAs)) return;
    seen.add(exportedAs);
    const display = exportedAs === "default" ? name || nameFromInitializer(node, "") || "default" : exportedAs;
    exports.push({
      name: exportedAs,
      displayName: display,
      isDefault: exportedAs === "default",
      likelyComponent: exportedAs === "default" || /^[A-Z]/.test(display),
    });
  };

  for (const node of ast.program.body) {
    if (node.exportKind === "type") continue;

    if (node.type === "ExportNamedDeclaration") {
      const declaration = node.declaration;
      if (declaration?.type === "FunctionDeclaration" || declaration?.type === "ClassDeclaration") add(declaration.id?.name, declaration.id?.name, declaration);
      if (declaration?.type === "VariableDeclaration") {
        for (const item of declaration.declarations) {
          if (item.id?.type === "Identifier") add(item.id.name, item.id.name, item.init);
        }
      }
      if (declaration?.type === "TSTypeAliasDeclaration" || declaration?.type === "TSInterfaceDeclaration") continue;
      for (const specifier of node.specifiers || []) {
        const local = specifier.local?.name || "";
        add(local, specifier.exported?.name || specifier.exported?.value || local, null);
      }
    }

    if (node.type === "ExportDefaultDeclaration") {
      const declaration = node.declaration;
      add(nameFromInitializer(declaration, ""), "default", declaration);
    }

    // CommonJS: module.exports = X / exports.X = ...
    if (node.type === "ExpressionStatement" && node.expression?.type === "AssignmentExpression") {
      const left = node.expression.left;
      if (left?.type === "MemberExpression" && left.object?.name === "module" && left.property?.name === "exports") {
        add(nameFromInitializer(node.expression.right, ""), "default", node.expression.right);
      }
      if (left?.type === "MemberExpression" && left.object?.name === "exports" && left.property?.name) {
        add(left.property.name, left.property.name, node.expression.right);
      }
    }
  }

  return { exports, evidence: collectEvidence(ast), ast };
}

function baseName(path = "") {
  return path.split("/").pop()?.replace(/\.[^.]+$/, "") || "";
}

function classify(path, exports, evidence, imports = []) {
  const file = baseName(path);
  const renders = evidence.jsx || evidence.createElement;
  const usesServerModules = imports.some((item) => BACKEND_MODULES.test(item));

  if (CONFIG_FILENAMES.test(path)) return "config";
  if (evidence.createRoot) return "application-entry";
  if (!renders && (usesServerModules || BACKEND_DIRECTORIES.test(path) || BACKEND_FILENAMES.test(path) || evidence.moduleExports || evidence.requireCall)) return "backend";
  if (/^use[A-Z]/.test(file) || (!renders && evidence.hooks && exports.every((item) => /^use[A-Z]/.test(item.displayName)))) return "hook";
  if (!renders) return exports.length ? "utility" : "unknown";

  const primary = exports.find((item) => item.isDefault) || exports.find((item) => item.likelyComponent) || exports[0];
  const name = primary?.displayName || file;
  if (/Layout$/i.test(name) || /(^|\/)layouts?\//i.test(path)) return "layout";
  if (/Page$|Screen$|View$/i.test(name) || PAGE_DIRECTORIES.test(path)) return "page";
  return "component";
}

const UNSUPPORTED_REASON = {
  hook: "This file exports hook logic, so there is no UI to render on its own. Preview a component that uses the hook instead.",
  utility: "This file exports helpers rather than UI, so there is nothing to render.",
  backend: "This is server-side code. It runs on Node, not in the browser, so it cannot be previewed.",
  config: "This is a build configuration file, not a UI module.",
  unknown: "DevDNA could not find any exported UI in this file.",
};

/*
 * Sorts exports so the preview selector defaults to the most likely component:
 * the default export first, then capitalised names, then everything else.
 */
function orderExports(exports) {
  return [...exports].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || Number(b.likelyComponent) - Number(a.likelyComponent) || a.name.localeCompare(b.name));
}

/*
 * Infers a starting set of props so a component never has to be configured
 * before it renders. These are only defaults — the Props panel can change any
 * of them, and an incomplete inference never blocks the preview.
 */
export function inferProps(source = "", exportName = "") {
  let ast;
  try {
    ast = parseModule(source);
  } catch {
    return [];
  }

  let pattern = null;
  const wanted = exportName && exportName !== "default" ? exportName : "";

  walk(ast.program, (node) => {
    if (pattern) return false;
    const isFunction = ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(node.type);
    if (!isFunction) return true;
    const first = node.params?.[0];
    if (first?.type !== "ObjectPattern") return true;
    const name = node.id?.name || "";
    if (wanted && name && name !== wanted) return true;
    if (!wanted && name && !/^[A-Z]/.test(name)) return true;
    pattern = first;
    return false;
  });

  if (!pattern) return [];

  return pattern.properties
    .map((property) => {
      if (property.type !== "ObjectProperty" || property.key?.type !== "Identifier") return null;
      const name = property.key.name;
      const fallback = property.value?.type === "AssignmentPattern" ? property.value.right : null;
      return { name, ...describeProp(name, fallback) };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function describeProp(name, fallback) {
  if (fallback) {
    if (fallback.type === "StringLiteral") return { type: "string", value: fallback.value };
    if (fallback.type === "NumericLiteral") return { type: "number", value: fallback.value };
    if (fallback.type === "BooleanLiteral") return { type: "boolean", value: fallback.value };
    if (fallback.type === "ArrayExpression") return { type: "json", value: [] };
    if (fallback.type === "ObjectExpression") return { type: "json", value: {} };
    if (fallback.type === "ArrowFunctionExpression" || fallback.type === "FunctionExpression") return { type: "callback", value: null };
    if (fallback.type === "NullLiteral") return { type: "json", value: null };
  }

  if (/^(on[A-Z]|handle[A-Z])/.test(name)) return { type: "callback", value: null };
  if (/^(is|has|should|can)[A-Z]|^(disabled|loading|open|active|visible|checked|selected|required|readOnly|fullWidth)$/i.test(name)) return { type: "boolean", value: false };
  if (/^(count|size|width|height|index|total|value|max|min|step|delay|duration|progress|percent)$/i.test(name)) return { type: "number", value: 0 };
  if (/^(data|items|rows|options|columns|series|entries|list|children_?list|tags|values)$/i.test(name)) return { type: "json", value: [] };
  if (/^(style|config|theme|meta|user|profile|settings)$/i.test(name)) return { type: "json", value: {} };
  if (name === "children") return { type: "string", value: "Preview content" };
  if (/^(title|heading|label|name)$/i.test(name)) return { type: "string", value: "Example" };
  if (/^(subtitle|description|caption|placeholder|helperText|hint)$/i.test(name)) return { type: "string", value: "Preview" };
  if (/^(src|image|avatar|icon|logo|url|href)$/i.test(name)) return { type: "string", value: "" };
  if (/^(variant|kind|type|status|state|color|tone)$/i.test(name)) return { type: "string", value: "" };
  return { type: "string", value: "" };
}

/*
 * The shared capability detector.
 *
 * Called with only a file entry (no content) it answers cheaply for the file
 * tree. Called with content it classifies the module and lists its exports.
 * `supported` means "worth attempting a real build", never "this definitely
 * renders" — the build and React report that.
 */
export function getPreviewCapability(fileResult) {
  const path = fileResult?.file?.path || fileResult?.path || "";
  const source = fileResult?.content || "";
  const extension = path.match(/\.[^.]+$/)?.[0]?.toLowerCase() || "";
  const empty = { path, extension, exports: [], imports: [], propsSchema: [] };

  if (!CODE_EXTENSIONS.test(path)) {
    return { ...empty, supported: false, kind: "unknown", classification: "unknown", label: CLASSIFICATIONS.unknown.label, confidence: "high", reason: "This file type does not support a React preview." };
  }

  // File tree pass: no content available, so answer on the extension alone.
  if (!source) {
    const likely = JSX_EXTENSIONS.test(path) && !CONFIG_FILENAMES.test(path);
    return { ...empty, supported: likely, kind: "component", classification: "component", label: CLASSIFICATIONS.component.label, confidence: "candidate", reason: likely ? null : "Open the file so DevDNA can check it for UI code." };
  }

  let analysis;
  try {
    analysis = analyzeModule(source);
  } catch (error) {
    return { ...empty, supported: false, kind: "unknown", classification: "unknown", label: CLASSIFICATIONS.unknown.label, confidence: "high", reason: `This file could not be parsed: ${error.message}` };
  }

  const { exports, evidence } = analysis;
  const imports = importsFromSource(source);
  const classification = classify(path, exports, evidence, imports);
  const ordered = orderExports(exports);
  const selected = ordered[0] || null;
  const previewable = CLASSIFICATIONS[classification].previewable;

  return {
    ...empty,
    supported: previewable,
    // `kind` is kept for existing callers; `classification` is the new field.
    kind: classification,
    classification,
    label: CLASSIFICATIONS[classification].label,
    confidence: "high",
    reason: previewable ? null : UNSUPPORTED_REASON[classification] || UNSUPPORTED_REASON.unknown,
    mode: classification === "application-entry" ? "entry" : "mount",
    component: selected?.displayName || baseName(path),
    exportName: selected?.name || "",
    exportType: selected?.isDefault ? "default" : "named",
    exports: ordered,
    hasMultipleCandidates: ordered.filter((item) => item.likelyComponent || item.isDefault).length > 1,
    reactDetected: evidence.jsx || evidence.createElement || evidence.createRoot,
    evidence,
    imports,
    propsSchema: previewable ? inferProps(source, selected?.name) : [],
  };
}
