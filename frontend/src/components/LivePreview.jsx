import {
  AlertTriangle,
  Boxes,
  Code2,
  ExternalLink,
  Laptop,
  Loader2,
  Maximize2,
  Monitor,
  Network,
  RefreshCw,
  Smartphone,
  Tablet,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchComponentPreview } from "../lib/githubApi";
import { getPreviewCapability, importsFromSource, inferProps } from "../lib/previewCapability";
import { FRAME_CHANNEL, HOST_CHANNEL, buildSandboxDocument, detectsTailwind, openSandboxInNewTab } from "../lib/previewSandbox";

const VIEWPORTS = {
  desktop: { label: "Desktop", width: 1200, height: 720, Icon: Monitor },
  tablet: { label: "Tablet", width: 768, height: 720, Icon: Tablet },
  mobile: { label: "Mobile", width: 390, height: 720, Icon: Smartphone },
};

const CALLBACK_SENTINEL = "__devdna_callback__";

export { getPreviewCapability as getPreviewEligibility } from "../lib/previewCapability";

/*
 * Every failure category the pipeline can report gets its own presentation, so a
 * missing dependency is never described as "not a React component".
 */
const FAILURES = {
  "source-load": { title: "Preview source unavailable", action: "code" },
  "dependency-resolution": { title: "Preview build failed", action: "dependencies" },
  compile: { title: "Preview compilation failed", action: "code" },
  style: { title: "Preview stylesheet error", action: "code" },
  asset: { title: "Preview build failed", action: "code" },
  "graph-too-large": { title: "Preview unavailable", action: "dependencies" },
  "bundler-missing": { title: "Preview bundler unavailable", action: null },
  timeout: { title: "Preview build timed out", action: "dependencies" },
  unsupported: { title: "Preview unavailable", action: "code" },
  internal: { title: "Preview build failed", action: "code" },
  runtime: { title: "Preview runtime error", action: "code" },
  provider: { title: "Preview context missing", action: "code" },
  hooks: { title: "Preview runtime error", action: "code" },
  render: { title: "Preview runtime error", action: "code" },
  "export-missing": { title: "Nothing to render", action: "code" },
};

// Values the sandbox can receive over postMessage. Functions cannot cross the
// boundary, so callbacks travel as a sentinel and become logging no-ops there.
function serializeProps(values, schema) {
  return Object.fromEntries(
    schema.map((prop) => [prop.name, prop.type === "callback" ? CALLBACK_SENTINEL : values[prop.name]]),
  );
}

function defaultsFor(schema) {
  return Object.fromEntries(schema.map((prop) => [prop.name, prop.type === "callback" ? CALLBACK_SENTINEL : prop.value]));
}

// A failed module import inside the sandbox is a dependency problem, not a
// component problem — say so precisely.
function categorizeFrameError(message = "") {
  if (/dynamically imported module|Failed to resolve module specifier|Importing a module script failed/i.test(message)) {
    return "dependency-resolution";
  }
  return "runtime";
}

export default function LivePreview({ fileResult, owner, repo, branch, onOpenCode, onViewArchitecture }) {
  const capability = useMemo(() => getPreviewCapability(fileResult), [fileResult]);
  const path = fileResult?.file?.path || "";
  const source = fileResult?.content || "";

  const [exportName, setExportName] = useState("");
  const [pendingExport, setPendingExport] = useState("");
  const [build, setBuild] = useState({ status: "idle" });
  const [values, setValues] = useState({});
  const [frameError, setFrameError] = useState(null);
  const [logs, setLogs] = useState([]);
  const [showConsole, setShowConsole] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [viewport, setViewport] = useState("desktop");
  const [customSize, setCustomSize] = useState({ width: 1024, height: 768 });
  const [refreshKey, setRefreshKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [theme, setTheme] = useState("light");
  // Frame-side pipeline stages, reported by the sandbox itself. The backend can
  // only report up to "bundle"; everything after that happens in the iframe.
  const [frameStages, setFrameStages] = useState({});

  const frameRef = useRef(null);
  const valuesRef = useRef({});

  const activeExport = exportName || capability.exportName || "";
  const propsSchema = useMemo(() => (capability.supported ? inferProps(source, activeExport) : []), [source, activeExport, capability.supported]);
  const initialProps = useMemo(() => defaultsFor(propsSchema), [propsSchema]);

  // A new file always starts from its own inferred export and prop defaults.
  useEffect(() => {
    setExportName("");
    setPendingExport("");
    setFrameError(null);
    setLogs([]);
    setFrameStages({});
    setTheme("light");
  }, [path]);

  useEffect(() => {
    setValues(initialProps);
    valuesRef.current = initialProps;
  }, [initialProps]);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  const postToFrame = useCallback((type, payload) => {
    frameRef.current?.contentWindow?.postMessage({ channel: HOST_CHANNEL, type, payload }, "*");
  }, []);

  const appendLog = useCallback((level, message) => {
    setLogs((items) => [...items.slice(-59), { level, message, at: Date.now() }]);
  }, []);

  // ---- build ---------------------------------------------------------------
  useEffect(() => {
    if (!capability.supported || !path || !owner || !repo) return undefined;
    let cancelled = false;
    setBuild({ status: "loading" });
    setFrameError(null);
    setLogs([]);
    setFrameStages({});

    fetchComponentPreview(owner, repo, {
      path,
      branch,
      exportName: activeExport,
      component: capability.component,
      mode: capability.mode,
    })
      .then((payload) => {
        if (cancelled) return;
        setBuild({ status: payload?.ok ? "ready" : "failed", data: payload });
      })
      .catch((error) => {
        if (cancelled) return;
        setBuild({
          status: "failed",
          data: {
            ok: false,
            failure: { category: "internal", title: "Preview build failed", message: error.message || "The preview service could not be reached." },
            stages: [],
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, [owner, repo, branch, path, activeExport, capability.supported, capability.component, capability.mode, refreshKey]);

  // ---- sandbox messages ----------------------------------------------------
  useEffect(() => {
    const receive = (event) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data;
      if (!data || data.channel !== FRAME_CHANNEL) return;
      const payload = data.payload || {};

      if (data.type === "console") {
        appendLog(payload.level === "debug" ? "info" : payload.level || "info", payload.message || "");
        return;
      }
      if (data.type === "network") {
        appendLog("info", `Blocked sandboxed network request to ${payload.url || "unknown host"}`);
        return;
      }
      if (data.type === "bundle-ready") {
        setFrameError(null);
        setFrameStages((stages) => ({ ...stages, react: { status: "ok", detail: `bundle evaluated${payload.exports?.length ? `, exports: ${payload.exports.join(", ")}` : ""}` } }));
        return;
      }
      if (data.type === "mounted") {
        // The listener inside the sandbox exists now, so replay current props.
        postToFrame("props", { props: serializeProps(valuesRef.current, propsSchema) });
        setFrameStages((stages) => ({ ...stages, mount: { status: "ok", detail: `${payload.component || "Component"} mounted` } }));
        return;
      }
      if (data.type === "export-missing") {
        setFrameStages((stages) => ({ ...stages, react: { status: "failed", detail: "no renderable export on the module namespace" } }));
        setFrameError({
          category: "export-missing",
          component: payload.component || capability.component,
          message: payload.available?.length
            ? `This module does not export a renderable UI element. It exports: ${payload.available.join(", ")}.`
            : "This module has no exports, so there is nothing to render.",
          available: payload.available || [],
        });
        return;
      }
      if (data.type === "runtime-error" || data.type === "error") {
        const category = data.type === "runtime-error" ? payload.kind || "runtime" : categorizeFrameError(payload.message);
        setFrameStages((stages) => ({ ...stages, [category === "dependency-resolution" ? "react" : "mount"]: { status: "failed", detail: payload.message || "runtime error" } }));
        setFrameError({
          category,
          component: payload.component || capability.component,
          message: payload.message || "The component threw while rendering.",
          stack: payload.componentStack || payload.stack || "",
        });
        appendLog("error", payload.message || "Runtime error");
      }
    };

    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [appendLog, capability.component, postToFrame, propsSchema]);

  // ---- live prop updates (no rebuild) --------------------------------------
  useEffect(() => {
    if (build.status !== "ready") return;
    postToFrame("props", { props: serializeProps(values, propsSchema) });
  }, [values, build.status, propsSchema, postToFrame]);

  useEffect(() => {
    if (build.status === "ready") postToFrame("theme", { theme });
  }, [theme, build.status, postToFrame]);

  const data = build.status === "ready" ? build.data : null;
  useEffect(() => {
    if (data?.theme?.default) setTheme(data.theme.default);
  }, [data?.theme?.default]);

  const sandboxDocument = useMemo(() => {
    if (!data) return "";
    return buildSandboxDocument({
      code: data.code,
      css: data.css,
      importMap: data.importMap,
      props: initialProps,
      component: data.component,
      useTailwind: data.styles?.tailwind?.detected ?? detectsTailwind(data),
      theme: data.theme?.default,
    });
  }, [data, initialProps]);

  // The document exists, so the sandbox stage is satisfied; React and mount are
  // then reported by the frame itself.
  useEffect(() => {
    if (!sandboxDocument) return;
    setFrameStages((stages) => ({ ...stages, sandbox: { status: "ok", detail: "opaque origin, connect-src none" } }));
  }, [sandboxDocument, refreshKey]);

  if (!fileResult || fileResult.isBinary || fileResult.isTooLarge || fileResult.isUnsupported) return null;
  if (!capability.supported) {
    return <PreviewUnavailable capability={capability} onOpenCode={onOpenCode} />;
  }

  const selectedViewport = viewport === "custom" ? customSize : VIEWPORTS[viewport];
  const selectableExports = capability.exports || [];
  const failure = build.status === "failed" ? build.data?.failure : null;

  return <div className={fullscreen ? "fixed inset-0 z-50 overflow-auto bg-slate-950 p-4 sm:p-6" : "min-w-0 bg-slate-50 p-4 sm:p-5"}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Live preview</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-700">
          <span className="truncate">{data?.component || capability.component}</span>
          <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">{capability.label}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ToolbarButton onClick={() => setRefreshKey((key) => key + 1)} icon={RefreshCw} label="Refresh" />
        <ToolbarButton onClick={() => setShowConsole((value) => !value)} icon={Terminal} label="Console" active={showConsole} badge={logs.filter((log) => log.level === "error").length} />
        <ToolbarButton onClick={() => setFullscreen((value) => !value)} icon={Maximize2} label={fullscreen ? "Exit" : "Fullscreen"} active={fullscreen} />
        <ToolbarButton onClick={() => sandboxDocument && openSandboxInNewTab(sandboxDocument, data?.component)} icon={ExternalLink} label="New tab" disabled={!sandboxDocument} />
      </div>
    </div>

    {selectableExports.length > 1 && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
      <label htmlFor="devdna-export" className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Exports</label>
      <select id="devdna-export" value={pendingExport || activeExport} onChange={(event) => setPendingExport(event.target.value)} className="min-w-0 max-w-[220px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700">
        {selectableExports.map((item) => <option key={item.name} value={item.name}>{item.displayName}{item.isDefault ? " (default)" : ""}</option>)}
      </select>
      <button type="button" onClick={() => setExportName(pendingExport || activeExport)} disabled={(pendingExport || activeExport) === activeExport} className="rounded-lg bg-blue-700 px-2.5 py-1.5 text-xs font-bold text-white disabled:bg-slate-200 disabled:text-slate-400">Preview</button>
      <span className="text-[11px] text-slate-500">This file exports several values. Pick which one to render.</span>
    </div>}

    <div className="mb-4 flex flex-wrap items-center gap-2">
      {Object.entries(VIEWPORTS).map(([key, item]) => {
        const Icon = item.Icon;
        return <button key={key} type="button" onClick={() => setViewport(key)} className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold ${viewport === key ? "bg-blue-700 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}><Icon size={14} />{item.label}</button>;
      })}
      <button type="button" onClick={() => setViewport("custom")} className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold ${viewport === "custom" ? "bg-blue-700 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}><Laptop size={14} />Custom</button>
      {viewport === "custom" && <>
        <input aria-label="Custom width" type="number" value={customSize.width} onChange={(event) => setCustomSize((size) => ({ ...size, width: Math.max(240, Number(event.target.value)) }))} className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" />
        <input aria-label="Custom height" type="number" value={customSize.height} onChange={(event) => setCustomSize((size) => ({ ...size, height: Math.max(240, Number(event.target.value)) }))} className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs" />
      </>}
      {data?.theme?.supportsDark && <div className="ml-auto inline-flex overflow-hidden rounded-lg ring-1 ring-slate-200" role="group" aria-label="Preview theme">
        {[["light", "Light"], ["dark", "Dark"]].map(([value, label]) => <button key={value} type="button" onClick={() => setTheme(value)} className={`px-2.5 py-1.5 text-xs font-bold ${theme === value ? "bg-blue-700 text-white" : "bg-white text-slate-600"}`}>{label}</button>)}
      </div>}
    </div>

    <div className="grid gap-4 xl:grid-cols-[210px_minmax(0,1fr)]">
      <PropsPanel schema={propsSchema} values={values} onChange={setValues} />
      <section className="min-w-0 space-y-3">
        {frameError && <RuntimeErrorPanel error={frameError} onOpenCode={onOpenCode} onRetry={() => setRefreshKey((key) => key + 1)} />}
        <div className="overflow-auto rounded-xl border border-slate-200 bg-slate-200 p-4">
          <div className="mx-auto min-h-[500px] overflow-hidden rounded-lg shadow-lg" style={{ width: `${selectedViewport.width}px`, maxWidth: "100%", height: `${selectedViewport.height}px`, maxHeight: "75vh" }}>
            {build.status === "loading" && <BuildProgress component={capability.component} />}
            {build.status === "failed" && <BuildFailurePanel failure={failure} onOpenCode={onOpenCode} onViewArchitecture={onViewArchitecture} onRetry={() => setRefreshKey((key) => key + 1)} />}
            {build.status === "ready" && <iframe
              key={`${path}-${activeExport}-${refreshKey}`}
              ref={frameRef}
              title={`${data.component} preview`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              srcDoc={sandboxDocument}
              className="block h-full min-h-[500px] w-full border-0"
            />}
          </div>
        </div>
      </section>
    </div>

    {showConsole && <ConsolePanel logs={logs} onClear={() => setLogs([])} />}

    {import.meta.env.DEV && <DiagnosticsPanel open={showDiagnostics} onToggle={() => setShowDiagnostics((value) => !value)} build={build} capability={capability} frameStages={frameStages} />}

    <ComponentInspector capability={capability} data={data} source={source} propsSchema={propsSchema} onOpenCode={onOpenCode} onViewArchitecture={onViewArchitecture} />
  </div>;
}

function ToolbarButton({ onClick, icon: Icon, label, active = false, disabled = false, badge = 0 }) {
  return <button type="button" onClick={onClick} disabled={disabled} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold disabled:opacity-50 ${active ? "border-blue-700 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700"}`}>
    <Icon size={14} /> {label}
    {badge > 0 && <span className="rounded bg-red-100 px-1 text-[10px] font-bold text-red-700">{badge}</span>}
  </button>;
}

function BuildProgress({ component }) {
  return <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
    <Loader2 size={26} className="animate-spin text-blue-600" />
    <p className="text-sm font-semibold text-slate-700">Bundling {component}</p>
    <p className="max-w-sm text-xs leading-5 text-slate-500">DevDNA is resolving this file's real imports, compiling them and preparing an isolated sandbox.</p>
  </div>;
}

/*
 * Build-time failures. Each category explains what actually went wrong and
 * offers the action that helps: open the code, or inspect dependencies.
 */
function BuildFailurePanel({ failure, onOpenCode, onViewArchitecture, onRetry }) {
  const category = failure?.category || "internal";
  const presentation = FAILURES[category] || FAILURES.internal;
  return <div className="flex h-full flex-col items-center justify-center gap-3 overflow-auto p-6 text-center">
    <AlertTriangle size={26} className="text-amber-500" />
    <p className="text-sm font-bold text-slate-900">{failure?.title || presentation.title}</p>
    <p className="max-w-lg text-sm leading-6 text-slate-600">{failure?.message}</p>
    {failure?.importer && <p className="text-xs text-slate-500">Imported by {failure.importer}</p>}
    {failure?.location?.file && <p className="text-xs text-slate-500">{failure.location.file}:{failure.location.line}:{failure.location.column}</p>}
    {failure?.detail && <p className="max-w-lg break-words rounded-lg bg-slate-100 px-3 py-2 text-left font-mono text-[11px] leading-5 text-slate-600">{failure.detail}</p>}
    <div className="mt-1 flex flex-wrap justify-center gap-2">
      <button type="button" onClick={onOpenCode} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white"><Code2 size={14} /> Open code</button>
      {presentation.action === "dependencies" && <button type="button" onClick={onViewArchitecture} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"><Network size={14} /> View dependencies</button>}
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"><RefreshCw size={14} /> Retry</button>
    </div>
  </div>;
}

/*
 * Runtime failures come from inside the sandbox after a successful build, so
 * they are reported separately and never as a build or export problem.
 */
function RuntimeErrorPanel({ error, onOpenCode, onRetry }) {
  const presentation = FAILURES[error.category] || FAILURES.runtime;
  const hint = error.category === "provider"
    ? "The component reads a context this repository provides higher up in its application. DevDNA mocks common providers, but a repository-specific one cannot be reconstructed safely."
    : error.category === "hooks"
      ? "This usually means the component was rendered outside the conditions its hooks expect."
      : "";
  return <div className="rounded-xl border border-red-200 bg-red-50 p-4">
    <p className="text-xs font-bold uppercase tracking-[0.15em] text-red-700">{presentation.title}</p>
    <p className="mt-1 text-sm font-semibold text-slate-800">Component: {error.component}</p>
    <p className="mt-1 break-words text-sm leading-6 text-red-800">Error: {error.message}</p>
    {hint && <p className="mt-2 text-xs leading-5 text-slate-600">{hint}</p>}
    {error.stack && <pre className="mt-2 max-h-32 overflow-auto rounded-lg bg-white/70 p-2 font-mono text-[11px] leading-5 text-slate-600">{error.stack}</pre>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={onOpenCode} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white"><Code2 size={14} /> Open code</button>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700"><RefreshCw size={14} /> Rebuild</button>
    </div>
  </div>;
}

/*
 * Props playground. Inference is best-effort by design: an incomplete guess
 * never blocks the preview, it just gives fewer controls.
 */
function PropsPanel({ schema, values, onChange }) {
  const [drafts, setDrafts] = useState({});
  if (!schema.length) return <div />;

  const update = (prop, value) => onChange((current) => ({ ...current, [prop.name]: value }));

  return <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
    <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Props</p>
    <div className="mt-3 space-y-3">
      {schema.map((prop) => <div key={prop.name}>
        <label htmlFor={`prop-${prop.name}`} className="block text-xs font-semibold text-slate-600">{prop.name}</label>
        {prop.type === "boolean" && <input id={`prop-${prop.name}`} type="checkbox" checked={Boolean(values[prop.name])} onChange={(event) => update(prop, event.target.checked)} className="mt-1 align-middle" />}
        {prop.type === "number" && <input id={`prop-${prop.name}`} type="number" value={values[prop.name] ?? 0} onChange={(event) => update(prop, Number(event.target.value))} className="mt-1 block w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800" />}
        {prop.type === "string" && <input id={`prop-${prop.name}`} type="text" value={values[prop.name] ?? ""} onChange={(event) => update(prop, event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800" />}
        {prop.type === "json" && <>
          <textarea
            id={`prop-${prop.name}`}
            rows={3}
            value={drafts[prop.name] ?? JSON.stringify(values[prop.name] ?? null)}
            onChange={(event) => {
              setDrafts((current) => ({ ...current, [prop.name]: event.target.value }));
              try {
                update(prop, JSON.parse(event.target.value));
              } catch {
                /* keep the draft text; the preview keeps the last valid value */
              }
            }}
            className="mt-1 block w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-[11px] text-slate-800"
          />
          <p className="mt-0.5 text-[10px] text-slate-400">JSON value</p>
        </>}
        {prop.type === "callback" && <p className="mt-1 rounded-lg bg-slate-100 px-2 py-1.5 font-mono text-[11px] text-slate-500">function — logged to console</p>}
      </div>)}
    </div>
  </section>;
}

function ConsolePanel({ logs, onClear }) {
  return <section className="mt-4 rounded-xl bg-[#0d1117] p-3 text-xs text-slate-200">
    <div className="mb-2 flex items-center justify-between">
      <p className="font-bold uppercase tracking-[0.14em] text-slate-400">Preview console</p>
      <button type="button" onClick={onClear} className="rounded px-2 py-0.5 text-[11px] font-bold text-slate-400 hover:text-slate-200">Clear</button>
    </div>
    {logs.length
      ? logs.map((log, index) => <p key={`${log.at}-${index}`} className={log.level === "error" ? "text-red-300" : log.level === "warn" ? "text-amber-300" : "text-slate-300"}>{log.level === "error" ? "×" : log.level === "warn" ? "!" : "•"} {log.message}</p>)
      : <p className="text-slate-500">Waiting for preview output…</p>}
  </section>;
}

/*
 * Development-only pipeline diagnostics. This is the fastest way to see which
 * stage of the preview failed and why, and it is hidden in production builds.
 */
function DiagnosticsPanel({ open, onToggle, build, capability, frameStages = {} }) {
  const data = build.data || {};
  const stages = data.stages || [];
  const marker = { ok: "✓", failed: "✗", running: "…", pending: "·", skipped: "–" };
  const tone = { ok: "text-emerald-700", failed: "text-red-700", running: "text-blue-700", pending: "text-slate-400", skipped: "text-slate-400" };
  // Backend stages end at "bundle"; these three are reported by the sandbox.
  const browserStages = ["sandbox", "react", "mount"].map((id) => ({ id, ...(frameStages[id] || { status: "pending", detail: "" }) }));

  return <section className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-3">
    <button type="button" onClick={onToggle} className="flex w-full items-center justify-between text-left">
      <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">Preview pipeline diagnostics (dev only)</span>
      <span className="text-[11px] font-bold text-slate-500">{open ? "Hide" : "Show"}</span>
    </button>
    {open && <div className="mt-3 space-y-2 text-[11px] leading-5">
      <Diagnostic label="Classification" value={`${capability.label} · ${capability.classification}`} />
      <Diagnostic label="Selected export" value={`${capability.exportName || "default"} (${capability.exportType})`} />
      <Diagnostic label="Build status" value={build.status} />
      {stages.map((stage) => <p key={stage.id} className={`font-mono ${tone[stage.status] || "text-slate-500"}`}>
        {marker[stage.status] || "·"} {stage.id}: {stage.detail || stage.status}{stage.durationMs ? ` (${stage.durationMs}ms)` : ""}
      </p>)}
      {browserStages.map((stage) => <p key={stage.id} className={`font-mono ${tone[stage.status] || "text-slate-500"}`}>
        {marker[stage.status] || "·"} {stage.id}: {stage.detail || stage.status}
      </p>)}
      {data.failure && <p className="font-mono text-red-700">✗ failure [{data.failure.category}]: {data.failure.message}</p>}
      {data.ok && <>
        <Diagnostic label="Sandbox" value={`opaque origin, connect-src none, react@${data.react}`} />
        <Diagnostic label="Modules" value={`${data.moduleCount} files, ${Math.round((data.totalBytes || 0) / 1024)} KB, ${data.buildMs}ms`} />
        <Diagnostic label="Packages" value={data.packages?.length ? data.packages.map((item) => `${item.name}@${item.version}`).join(", ") : "react only"} />
        <Diagnostic label="Providers" value={data.providers?.length ? data.providers.map((item) => item.label).join(", ") : "none required"} />
      </>}
      {data.warnings?.length > 0 && data.warnings.map((warning) => <p key={warning} className="font-mono text-amber-700">! {warning}</p>)}
      {data.modules?.length > 0 && <details className="mt-1">
        <summary className="cursor-pointer text-slate-500">Bundled modules ({data.modules.length})</summary>
        <ul className="mt-1 space-y-0.5 font-mono text-slate-500">{data.modules.map((item) => <li key={item.path}>d{item.depth} · {item.path} ({Math.round(item.bytes / 1024) || 1} KB)</li>)}</ul>
      </details>}
    </div>}
  </section>;
}

function Diagnostic({ label, value }) {
  return <p className="font-mono text-slate-600"><span className="text-slate-400">{label}:</span> {value}</p>;
}

function ComponentInspector({ capability, data, source, propsSchema, onOpenCode, onViewArchitecture }) {
  const packages = data?.packages?.map((item) => item.name) || importsFromSource(source).filter((item) => !item.startsWith(".") && item !== "react");
  return <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-blue-700">Inspect component</p>
    <h3 className="mt-1 text-base font-extrabold text-slate-900">{data?.component || capability.component}</h3>
    <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
      <Detail label="Type" value={capability.label} />
      <Detail label="Export" value={`${capability.exportName || "default"} · ${capability.exportType}`} />
      <Detail label="Props" value={propsSchema.length ? propsSchema.map((prop) => prop.name).join(", ") : "None inferred"} />
      <Detail label="Packages bundled" value={packages.length ? packages.join(", ") : "React only"} />
      <Detail label="Local modules" value={data ? `${data.moduleCount} file${data.moduleCount === 1 ? "" : "s"}` : "—"} />
      <Detail label="Styles" value={data?.styles?.global?.length ? `Global: ${data.styles.global.join(", ")}` : data?.css ? "Repository component stylesheets bundled" : /className=/.test(source) ? "Utility classes only" : "No imported styles"} />
      <Detail label="Theme" value={data?.theme?.supportsDark ? `Light / Dark (default: ${data.theme.default})` : data?.theme?.default || "Repository default"} />
      <Detail label="Tailwind" value={data?.styles?.tailwind?.detected ? `${data.styles.tailwind.strategy}${data.styles.tailwind.config ? ` · ${data.styles.tailwind.config}` : ""}` : "Not detected"} />
      <Detail label="Assets" value={data?.assets?.length ? data.assets.map((asset) => asset.split("/").pop()).join(", ") : "None bundled"} />
    </dl>
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" onClick={onOpenCode} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">Open code</button>
      <button type="button" onClick={onViewArchitecture} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700"><Boxes size={14} /> View architecture</button>
    </div>
  </section>;
}

function Detail({ label, value }) {
  return <div>
    <dt className="font-bold uppercase tracking-wide text-slate-400">{label}</dt>
    <dd className="mt-1 break-words font-semibold text-slate-700">{value}</dd>
  </div>;
}

function PreviewUnavailable({ capability, onOpenCode }) {
  return <div className="flex min-h-72 flex-col items-center justify-center bg-slate-50 p-7 text-center">
    <AlertTriangle size={28} className="text-amber-500" />
    <h3 className="mt-3 font-bold text-slate-900">Preview unavailable</h3>
    <p className="mt-1 text-xs font-bold uppercase tracking-[0.15em] text-slate-400">{capability.label}</p>
    <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">{capability.reason}</p>
    <button type="button" onClick={onOpenCode} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-bold text-white"><Code2 size={15} /> Open code</button>
  </div>;
}
