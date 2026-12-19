/*
 * previewEntry.js
 * ---------------
 * Generates the two virtual modules that turn a repository file into a running
 * preview:
 *
 *   entry.jsx    imports the selected repository module and mounts it
 *   runtime.jsx  the preview wrapper: error boundary, prop bridge, providers
 *
 * These are *new* modules added alongside the repository graph. No repository
 * source is ever rewritten, and nothing here inspects the imported value to
 * decide whether it "is" a React component — the export is handed straight to
 * React, and React decides. That is what allows memo(), forwardRef() and HOC
 * results (which are objects, not functions) to render normally.
 */

const ENTRY_PATH = "devdna-preview/entry.jsx";
const RUNTIME_PATH = "devdna-preview/runtime.jsx";
const TARGET_SPECIFIER = "devdna-preview-target";
const VIRTUAL_NAMESPACE = "devdna-virtual";
const REPO_NAMESPACE = "devdna-repo";
const HOST_CHANNEL = "devdna-preview-host";
const FRAME_CHANNEL = "devdna-preview";

/*
 * Lightweight, offline-safe providers for contexts components commonly assume.
 * Each is keyed on a package the repository already depends on, so nothing is
 * hardcoded for a specific library the repository does not use. None of these
 * touch real accounts, cookies or backend resources.
 */
const PROVIDER_CATALOGUE = [
  {
    id: "router",
    label: "Router",
    packages: ["react-router-dom", "react-router"],
    imports: (pkg) => `import { MemoryRouter as __DevDNARouter } from "${pkg}";`,
    open: '<__DevDNARouter initialEntries={["/"]}>',
    close: "</__DevDNARouter>",
  },
  {
    id: "query",
    label: "Query client",
    packages: ["@tanstack/react-query"],
    imports: (pkg) => `import { QueryClient as __DevDNAQueryClient, QueryClientProvider as __DevDNAQueryProvider } from "${pkg}";\nconst __devdnaQueryClient = new __DevDNAQueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: "always" } } });`,
    open: "<__DevDNAQueryProvider client={__devdnaQueryClient}>",
    close: "</__DevDNAQueryProvider>",
  },
  {
    id: "theme",
    label: "Theme",
    packages: ["next-themes"],
    imports: (pkg) => `import { ThemeProvider as __DevDNATheme } from "${pkg}";`,
    open: '<__DevDNATheme attribute="class" defaultTheme="light" enableSystem={false}>',
    close: "</__DevDNATheme>",
  },
  {
    id: "helmet",
    label: "Document head",
    packages: ["react-helmet-async"],
    imports: (pkg) => `import { HelmetProvider as __DevDNAHelmet } from "${pkg}";`,
    open: "<__DevDNAHelmet>",
    close: "</__DevDNAHelmet>",
  },
];

// Matches detected packages against the catalogue, preserving catalogue order
// so the nesting is always outermost-router → innermost-content.
function detectProviders(specifiers = []) {
  const available = new Set(specifiers.map((value) => String(value).split("/").slice(0, String(value).startsWith("@") ? 2 : 1).join("/")));
  return PROVIDER_CATALOGUE
    .map((provider) => {
      const match = provider.packages.find((name) => available.has(name));
      return match ? { ...provider, package: match } : null;
    })
    .filter(Boolean);
}

function buildEntrySource({ exportName = "", componentName = "Component", initialProps = {}, mode = "mount", globalStyles = [] } = {}) {
  const runtimeSpecifier = JSON.stringify(`./${RUNTIME_PATH.split("/").pop()}`);
  // Global application styles are dependencies of the preview harness, not of
  // the selected component. Importing them here lets esbuild process their
  // url(), @import and CSS-module dependencies exactly as it does component CSS.
  const styleImports = globalStyles.map((_, index) => `import "devdna-preview-global-style-${index}";`).join("\n");

  // An application entry point mounts itself. Importing it for its side effects
  // is the correct preview: wrapping it in another root would mount twice.
  if (mode === "entry") {
    return `${styleImports}\nimport { announceEntryPreview } from ${runtimeSpecifier};
import ${JSON.stringify(TARGET_SPECIFIER)};

announceEntryPreview(${JSON.stringify(componentName || "Application entry")});
`;
  }

  return `${styleImports}\nimport * as __devdnaTarget from ${JSON.stringify(TARGET_SPECIFIER)};
import { mountPreview } from ${runtimeSpecifier};

mountPreview(__devdnaTarget, {
  exportName: ${JSON.stringify(exportName || "")},
  componentName: ${JSON.stringify(componentName || "Component")},
  initialProps: ${JSON.stringify(initialProps || {})},
});
`;
}

function buildRuntimeSource({ providers = [] } = {}) {
  const providerImports = providers.map((provider) => provider.imports(provider.package)).join("\n");
  const providerOpen = providers.map((provider) => provider.open).join("");
  const providerClose = [...providers].reverse().map((provider) => provider.close).join("");
  const providerBody = providers.length ? `${providerOpen}{children}${providerClose}` : "<>{children}</>";
  const providerIds = JSON.stringify(providers.map((provider) => provider.id));

  return `import React from "react";
import { createRoot } from "react-dom/client";
${providerImports}

const FRAME_CHANNEL = ${JSON.stringify(FRAME_CHANNEL)};
const HOST_CHANNEL = ${JSON.stringify(HOST_CHANNEL)};

export const activeProviders = ${providerIds};

function send(type, payload) {
  try {
    parent.postMessage({ channel: FRAME_CHANNEL, type, payload: payload || {} }, "*");
  } catch {
    /* the preview must never fail because the host went away */
  }
}

function describeError(error) {
  return {
    message: String(error && error.message ? error.message : error || "Unknown error"),
    name: String(error && error.name ? error.name : "Error"),
    stack: String((error && error.stack) || "").split("\\n").slice(0, 14).join("\\n"),
  };
}

// A missing provider surfaces as a context read on undefined/null. Detecting the
// shape lets the host explain the real cause instead of blaming the export.
function classifyRuntimeError(error) {
  const message = String((error && error.message) || "");
  if (/(useContext|Provider|context)/i.test(message) && /(undefined|null)/i.test(message)) return "provider";
  if (/Invalid hook call|Rendered more hooks|hooks can only be called/i.test(message)) return "hooks";
  if (/is not a function|Cannot read propert|undefined is not|of undefined|of null/i.test(message)) return "runtime";
  if (/Objects are not valid as a React child|Element type is invalid/i.test(message)) return "render";
  return "runtime";
}

function DevDNAProviders({ children }) {
  return ${providerBody};
}

// Callbacks cannot cross a postMessage boundary, so the host sends a sentinel
// and the sandbox turns it into a logging no-op.
const CALLBACK_SENTINEL = "__devdna_callback__";

function hydrateProps(raw) {
  const output = {};
  for (const key of Object.keys(raw || {})) {
    const value = raw[key];
    output[key] = value === CALLBACK_SENTINEL
      ? (...args) => console.log("[preview] " + key + " called", ...args)
      : value;
  }
  return output;
}

class PreviewBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    send("runtime-error", {
      component: this.props.name,
      kind: classifyRuntimeError(error),
      componentStack: String((info && info.componentStack) || "").split("\\n").slice(0, 12).join("\\n"),
      ...describeError(error),
    });
  }

  render() {
    if (this.state.error) {
      // The host renders the detailed panel; this keeps the frame from going blank.
      return React.createElement(
        "div",
        { style: { font: "13px/1.6 system-ui, sans-serif", color: "#b91c1c", padding: "16px", whiteSpace: "pre-wrap" } },
        "Preview runtime error in " + String(this.props.name) + "\\n" + describeError(this.state.error).message,
      );
    }
    return this.props.children;
  }
}

function PreviewApp({ Component, name, initialProps }) {
  const [rawProps, setRawProps] = React.useState(initialProps || {});
  const [generation, setGeneration] = React.useState(0);
  const props = React.useMemo(() => hydrateProps(rawProps), [rawProps]);

  React.useEffect(() => {
    const receive = (event) => {
      const data = event.data;
      if (!data || data.channel !== HOST_CHANNEL) return;
      if (data.type === "props") {
        setRawProps((data.payload && data.payload.props) || {});
        setGeneration((value) => value + 1);
      }
      if (data.type === "remount") setGeneration((value) => value + 1);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  React.useEffect(() => {
    send("mounted", { component: name, providers: activeProviders });
  }, [name]);

  // Re-keying on prop changes resets a boundary that already caught an error,
  // so fixing a prop recovers the preview without a rebuild.
  return React.createElement(
    PreviewBoundary,
    { key: generation, name },
    React.createElement(DevDNAProviders, null, React.createElement(Component, props)),
  );
}

/*
 * Picks the export to render by *name*, never by inspecting its runtime type.
 * Order: the requested export, then the default export, then the sole export.
 */
export function selectExport(namespace, exportName) {
  if (!namespace) return undefined;
  if (exportName && Object.prototype.hasOwnProperty.call(namespace, exportName)) return namespace[exportName];
  if (Object.prototype.hasOwnProperty.call(namespace, "default")) return namespace.default;
  const names = Object.keys(namespace).filter((key) => key !== "__esModule");
  return names.length === 1 ? namespace[names[0]] : undefined;
}

// Application entry points render themselves; we only report that they ran.
export function announceEntryPreview(name) {
  send("bundle-ready", { component: name, exports: [], providers: activeProviders });
  send("mounted", { component: name, providers: activeProviders, mode: "entry" });
}

export function mountPreview(namespace, options) {
  const settings = options || {};
  const container = document.getElementById("root");
  const name = settings.componentName || settings.exportName || "Component";
  const available = namespace ? Object.keys(namespace).filter((key) => key !== "__esModule") : [];
  const Component = selectExport(namespace, settings.exportName);
  // The host supplies props through a global so changing a prop never needs a
  // rebuild; the build-time value is only a fallback.
  const hostProps = typeof window !== "undefined" ? window.__DEVDNA_PREVIEW_PROPS__ : null;
  const initialProps = hostProps && typeof hostProps === "object" ? hostProps : settings.initialProps || {};

  if (Component === undefined || Component === null) {
    send("export-missing", { component: name, requested: settings.exportName || "", available });
    if (container) {
      container.textContent = available.length
        ? "This module does not export a renderable UI element. Available exports: " + available.join(", ")
        : "This module has no exports to render.";
    }
    return;
  }

  send("bundle-ready", { component: name, exports: available, providers: activeProviders });

  try {
    createRoot(container).render(React.createElement(PreviewApp, { Component, name, initialProps }));
  } catch (error) {
    send("runtime-error", { component: name, kind: classifyRuntimeError(error), ...describeError(error) });
    if (container) container.textContent = "Preview runtime error: " + describeError(error).message;
  }
}
`;
}

module.exports = {
  ENTRY_PATH,
  RUNTIME_PATH,
  TARGET_SPECIFIER,
  VIRTUAL_NAMESPACE,
  REPO_NAMESPACE,
  HOST_CHANNEL,
  FRAME_CHANNEL,
  PROVIDER_CATALOGUE,
  detectProviders,
  buildEntrySource,
  buildRuntimeSource,
};
