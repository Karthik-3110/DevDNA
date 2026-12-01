
import {
  AlertTriangle,
  Code2,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
} from "lucide-react";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { fetchComponentPreview } from "../lib/githubApi";

import {
  getPreviewCapability,
  inferProps,
} from "../lib/previewCapability";

import {
  FRAME_CHANNEL,
  HOST_CHANNEL,
  buildSandboxDocument,
  detectsTailwind,
  openSandboxInNewTab,
} from "../lib/previewSandbox";

const CALLBACK_SENTINEL = "__devdna_callback__";

export { getPreviewCapability as getPreviewEligibility } from "../lib/previewCapability";

const FAILURES = {
  "source-load": "Preview source unavailable",
  "dependency-resolution": "Preview dependency resolution failed",
  compile: "Preview compilation failed",
  style: "Preview stylesheet error",
  asset: "Preview asset error",
  "graph-too-large": "Preview dependency graph is too large",
  "bundler-missing": "Preview bundler unavailable",
  timeout: "Preview build timed out",
  unsupported: "Preview unavailable",
  internal: "Preview build failed",
  runtime: "Preview runtime error",
  provider: "Preview context missing",
  hooks: "Preview runtime error",
  render: "Preview runtime error",
  "export-missing": "Nothing to render",
};

function serializeProps(values, schema) {
  return Object.fromEntries(
    schema.map((prop) => [
      prop.name,
      prop.type === "callback"
        ? CALLBACK_SENTINEL
        : values[prop.name],
    ])
  );
}

function defaultsFor(schema) {
  return Object.fromEntries(
    schema.map((prop) => [
      prop.name,
      prop.type === "callback"
        ? CALLBACK_SENTINEL
        : prop.value,
    ])
  );
}

function categorizeFrameError(message = "") {
  if (
    /dynamically imported module|Failed to resolve module specifier|Importing a module script failed/i.test(
      message
    )
  ) {
    return "dependency-resolution";
  }

  if (/Component\s+\w+\s+has not been registered yet/i.test(message)) {
    return "dependency-resolution";
  }

  return "runtime";
}

export default function LivePreview({
  fileResult,
  owner,
  repo,
  branch,
  onOpenCode,
  fillHeight = false,
}) {
  const capability = useMemo(
    () => getPreviewCapability(fileResult),
    [fileResult]
  );

  const path = fileResult?.file?.path || "";
  const source = fileResult?.content || "";

  const [exportName, setExportName] = useState("");
  const [pendingExport, setPendingExport] = useState("");

  const [build, setBuild] = useState({
    status: "idle",
  });

  const [values, setValues] = useState({});
  const [frameError, setFrameError] = useState(null);

  const [refreshKey, setRefreshKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const containerRef = useRef(null);
  const frameRef = useRef(null);
  const valuesRef = useRef({});

  const activeExport =
    exportName || capability.exportName || "";

  const propsSchema = useMemo(
    () =>
      capability.supported
        ? inferProps(source, activeExport)
        : [],
    [
      source,
      activeExport,
      capability.supported,
    ]
  );

  const initialProps = useMemo(
    () => defaultsFor(propsSchema),
    [propsSchema]
  );

  // Reset component-specific state when changing files.
  useEffect(() => {
    setExportName("");
    setPendingExport("");
    setFrameError(null);
    setFullscreen(false);
  }, [path]);

  useEffect(() => {
    setValues(initialProps);
    valuesRef.current = initialProps;
  }, [initialProps]);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  const postToFrame = useCallback((type, payload) => {
    frameRef.current?.contentWindow?.postMessage(
      {
        channel: HOST_CHANNEL,
        type,
        payload,
      },
      "*"
    );
  }, []);

  // Build the selected component. Never leave the preview blank when required
  // repository context is missing or the preview service does not respond.
  useEffect(() => {
    if (!capability.supported) return undefined;

    if (!path) {
      setBuild({
        status: "failed",
        data: {
          ok: false,
          failure: {
            category: "source-load",
            title: "No source file selected",
            message: "Select a repository component before opening its live preview.",
          },
        },
      });
      return undefined;
    }

    if (!owner || !repo) {
      setBuild({
        status: "failed",
        data: {
          ok: false,
          failure: {
            category: "provider",
            title: "Repository context missing",
            message: "The preview needs the repository owner and repository name. Pass both owner and repo from the repository page into LivePreview.",
          },
        },
      });
      return undefined;
    }

    let cancelled = false;
    let timeoutId;

    setBuild({ status: "loading" });
    setFrameError(null);

    timeoutId = window.setTimeout(() => {
      if (cancelled) return;
      setBuild({
        status: "failed",
        data: {
          ok: false,
          failure: {
            category: "timeout",
            title: "Preview request timed out",
            message: "The preview service did not respond within 45 seconds. Check the backend preview endpoint and try again.",
          },
        },
      });
    }, 45000);

    fetchComponentPreview(
      owner,
      repo,
      {
        path,
        branch,
        exportName: activeExport,
        component: capability.component,
        mode: capability.mode,
      },
      { force: refreshKey > 0 }
    )
      .then((payload) => {
        if (cancelled) return;
        window.clearTimeout(timeoutId);

        setBuild({
          status: payload?.ok ? "ready" : "failed",
          data: payload,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        window.clearTimeout(timeoutId);

        setBuild({
          status: "failed",
          data: {
            ok: false,
            failure: {
              category: "internal",
              title: "Preview build failed",
              message:
                error.message ||
                "The preview service could not be reached.",
            },
          },
        });
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [
    owner,
    repo,
    branch,
    path,
    activeExport,
    capability.supported,
    capability.component,
    capability.mode,
    refreshKey,
  ]);

  // Handle messages from the isolated preview iframe.
  useEffect(() => {
    const receive = (event) => {
      if (event.source !== frameRef.current?.contentWindow) {
        return;
      }

      const data = event.data;

      if (!data || data.channel !== FRAME_CHANNEL) {
        return;
      }

      const payload = data.payload || {};

      if (data.type === "mounted") {
        postToFrame("props", {
          props: serializeProps(
            valuesRef.current,
            propsSchema
          ),
        });

        return;
      }

      if (data.type === "bundle-ready") {
        setFrameError(null);
        return;
      }

      if (data.type === "export-missing") {
        setFrameError({
          category: "export-missing",
          component:
            payload.component || capability.component,
          message: payload.available?.length
            ? `This module does not export a renderable UI element. Available exports: ${payload.available.join(", ")}.`
            : "This module has no exports to render.",
        });

        return;
      }

      if (
        data.type === "runtime-error" ||
        data.type === "error"
      ) {
        const category =
          data.type === "runtime-error"
            ? payload.kind || "runtime"
            : categorizeFrameError(payload.message);

        setFrameError({
          category,
          component:
            payload.component || capability.component,
          message:
            payload.message ||
            "The component encountered an error while rendering.",
          stack:
            payload.componentStack ||
            payload.stack ||
            "",
        });
      }
    };

    window.addEventListener("message", receive);

    return () => {
      window.removeEventListener("message", receive);
    };
  }, [
    capability.component,
    postToFrame,
    propsSchema,
  ]);

  // Send updated props to the preview without rebuilding.
  useEffect(() => {
    if (build.status !== "ready") return;

    postToFrame("props", {
      props: serializeProps(values, propsSchema),
    });
  }, [
    values,
    build.status,
    propsSchema,
    postToFrame,
  ]);

  const data =
    build.status === "ready"
      ? build.data
      : null;

  const sandboxDocument = useMemo(() => {
    if (!data) return "";

    return buildSandboxDocument({
      code: data.code,
      css: data.css,
      importMap: data.importMap,
      props: initialProps,
      component: data.component,
      useTailwind:
        data.styles?.tailwind?.detected ??
        detectsTailwind(data),
      theme: data.theme?.default || "light",
    });
  }, [data, initialProps]);

  if (
    !fileResult ||
    fileResult.isBinary ||
    fileResult.isTooLarge ||
    fileResult.isUnsupported
  ) {
    return null;
  }

  if (!capability.supported) {
    return (
      <PreviewUnavailable
        capability={capability}
        onOpenCode={onOpenCode}
      />
    );
  }

  const selectableExports = capability.exports || [];
  const failure = build.data?.failure;

  const handleRefresh = () => {
    setFrameError(null);
    setRefreshKey((key) => key + 1);
  };

  const enterFullscreen = useCallback(async () => {
    setFullscreen(true);
    try {
      const el = containerRef.current;
      if (el?.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el?.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Graceful fallback to CSS fullscreen
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    setFullscreen(false);
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      }
    } catch {
      // Graceful fallback
    }
  }, []);

  const handleToggleFullscreen = () => {
    if (fullscreen) {
      exitFullscreen();
    } else {
      enterFullscreen();
    }
  };

  // Synchronize Escape key and browser fullscreen changes
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && fullscreen) {
        exitFullscreen();
      }
    };

    const handleFullscreenChange = () => {
      const isDocFullscreen = Boolean(
        document.fullscreenElement || document.webkitFullscreenElement
      );
      if (!isDocFullscreen && fullscreen) {
        setFullscreen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
    };
  }, [fullscreen, exitFullscreen]);

  const embedded = fillHeight && !fullscreen;
  const rootClass = fullscreen
    ? "fixed inset-0 z-[100] flex h-dvh min-h-0 flex-col overflow-hidden bg-slate-100 p-3 sm:p-5"
    : embedded
      ? "relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-white"
      : "relative min-w-0 bg-slate-50 p-4 sm:p-5";

  const contentClass = fullscreen || embedded
    ? "mx-auto flex h-full min-h-0 w-full max-w-[1800px] flex-col"
    : "mx-auto w-full";

  return (
    <div ref={containerRef} className={rootClass}>
      {/* Always-visible Exit Fullscreen button when in fullscreen */}
      {fullscreen && (
        <button
          type="button"
          onClick={exitFullscreen}
          className="fixed top-4 right-4 z-[120] inline-flex items-center gap-2 rounded-xl border border-slate-700/60 bg-slate-900/90 px-4 py-2.5 text-xs font-bold text-white shadow-xl backdrop-blur-md transition-all duration-200 hover:scale-105 hover:bg-slate-900 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          title="Exit Fullscreen (Esc)"
          aria-label="Exit Fullscreen"
        >
          <Minimize2 size={15} />
          <span>Exit Fullscreen</span>
          <kbd className="hidden rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 sm:inline-block">
            Esc
          </kbd>
        </button>
      )}

      <div className={contentClass}>
        {/* Preview toolbar */}
        <div className={`flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:px-5 sm:py-4 ${embedded || fullscreen ? "mb-3" : "mb-4"}`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Code2 size={19} />
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                Live Preview
              </p>

              <h2 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                {data?.component || capability.component}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ToolbarButton
              onClick={handleRefresh}
              icon={RefreshCw}
              label="Refresh"
            />

            <ToolbarButton
              onClick={handleToggleFullscreen}
              icon={fullscreen ? Minimize2 : Maximize2}
              label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            />

            <ToolbarButton
              onClick={() =>
                sandboxDocument &&
                openSandboxInNewTab(
                  sandboxDocument,
                  data?.component
                )
              }
              icon={ExternalLink}
              label="New tab"
              disabled={!sandboxDocument}
            />
          </div>
        </div>

        {/* Export selector only appears when multiple exports exist */}
        {selectableExports.length > 1 && (
          <div className="mb-3 flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <span className="text-xs font-bold text-slate-500">
              Component
            </span>

            <select
              value={pendingExport || activeExport}
              onChange={(event) =>
                setPendingExport(event.target.value)
              }
              className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-400"
            >
              {selectableExports.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.displayName}
                  {item.isDefault ? " (default)" : ""}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                setExportName(pendingExport || activeExport)
              }
              disabled={
                (pendingExport || activeExport) === activeExport
              }
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              Load component
            </button>
          </div>
        )}

        {/* Preview surface */}
        <section className={`min-w-0 w-full overflow-hidden rounded-xl border border-[#dbe9f8] bg-white ${embedded || fullscreen ? "flex min-h-0 flex-1 flex-col" : ""}`}>
          {frameError && (
            <RuntimeErrorPanel
              error={frameError}
              onOpenCode={onOpenCode}
              onRetry={handleRefresh}
            />
          )}

          <div className={`${embedded || fullscreen ? "relative min-h-0 flex-1" : "relative min-h-[360px] sm:min-h-[72vh]"} w-full bg-white`}>
            {build.status === "idle" && (
              <BuildFailurePanel
                failure={{
                  category: "provider",
                  title: "Preview is waiting for repository context",
                  message: "The selected source file is ready, but the preview has not received its repository owner and name.",
                }}
                onOpenCode={onOpenCode}
                onRetry={handleRefresh}
              />
            )}

            {build.status === "loading" && (
              <BuildProgress component={capability.component} />
            )}

            {build.status === "failed" && (
              <BuildFailurePanel
                failure={failure}
                onOpenCode={onOpenCode}
                onRetry={handleRefresh}
              />
            )}

            {build.status === "ready" && (
              <iframe
                key={`${path}-${activeExport}-${refreshKey}`}
                ref={frameRef}
                title={`${data.component} preview`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={sandboxDocument}
                className={embedded || fullscreen
                  ? "block h-full min-h-0 w-full border-0 bg-white"
                  : "block h-[62svh] min-h-[360px] max-h-[620px] w-full border-0 bg-white sm:h-[72vh] sm:min-h-[560px] sm:max-h-[1000px]"}
              />
            )}
          </div>
        </section>

        {/* No props panel, console, diagnostics or inspector below */}
      </div>
    </div>
  );
}

function ToolbarButton({
  onClick,
  icon: Icon,
  label,
  disabled = false,
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 transition-all duration-200 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
    >
      <Icon size={15} />
      {label}
    </button>
  );
}

function BuildProgress({ component }) {
  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 px-6 py-12 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
        <Loader2 size={30} className="animate-spin" />
      </div>

      <div>
        <h3 className="text-lg font-bold text-slate-900">
          Preparing your preview
        </h3>

        <p className="mt-1 text-sm text-slate-500">
          Bundling {component}
        </p>
      </div>

      <p className="max-w-sm text-xs leading-6 text-slate-400">
        DevDNA is resolving the component dependencies and
        preparing an isolated preview environment.
      </p>
    </div>
  );
}

function BuildFailurePanel({
  failure,
  onOpenCode,
  onRetry,
}) {
  const category = failure?.category || "internal";

  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 py-12 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
        <AlertTriangle size={28} />
      </div>

      <h3 className="mt-5 text-lg font-bold text-slate-900">
        {failure?.title || FAILURES[category] || FAILURES.internal}
      </h3>

      <p className="mt-2 max-w-lg text-sm leading-7 text-slate-500">
        {failure?.message ||
          "The component could not be previewed. Try again or inspect the source code."}
      </p>

      {failure?.importer && (
        <p className="mt-2 text-xs text-slate-400">
          Imported by {failure.importer}
        </p>
      )}

      {failure?.detail && (
        <pre className="mt-4 max-w-full overflow-auto rounded-xl bg-slate-100 p-4 text-left text-xs text-slate-600">
          {failure.detail}
        </pre>
      )}

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {onOpenCode && (
          <button
            type="button"
            onClick={onOpenCode}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-xs font-bold text-white transition hover:bg-blue-700"
          >
            <Code2 size={15} />
            Open code
          </button>
        )}

        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs font-bold text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
        >
          <RefreshCw size={15} />
          Try again
        </button>
      </div>
    </div>
  );
}

function RuntimeErrorPanel({
  error,
  onOpenCode,
  onRetry,
}) {
  const category = error.category || "runtime";

  return (
    <div className="border-b border-red-100 bg-red-50/80 px-5 py-5 sm:px-7">
      <div className="flex items-start gap-3">
        <AlertTriangle
          size={20}
          className="mt-0.5 shrink-0 text-red-600"
        />

        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-red-800">
            {FAILURES[category] || FAILURES.runtime}
          </h3>

          <p className="mt-1 break-words text-xs leading-6 text-red-700">
            {error.message}
          </p>

          {error.stack && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-red-700">
                View error details
              </summary>

              <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-white p-3 text-[11px] leading-5 text-slate-600">
                {error.stack}
              </pre>
            </details>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {onOpenCode && (
              <button
                type="button"
                onClick={onOpenCode}
                className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Open code
              </button>
            )}

            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
            >
              Rebuild preview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PreviewUnavailable({
  capability,
  onOpenCode,
}) {
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-[#dbe9f8] bg-white px-6 py-12 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600">
        <AlertTriangle size={24} />
      </div>

      <h3 className="mt-4 text-lg font-semibold text-[#08152F]">
        Preview unavailable
      </h3>

      <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">
        {capability.reason}
      </p>

      {onOpenCode && (
        <button
          type="button"
          onClick={onOpenCode}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#06BCD4] hover:text-[#08152F]"
        >
          <Code2 size={15} />
          Open code
        </button>
      )}
    </div>
  );
}
