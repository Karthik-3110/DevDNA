import "@xyflow/react/dist/style.css";
import { Background, Handle, MarkerType, MiniMap, Position, ReactFlow, useEdgesState, useNodesInitialized, useNodesState, useReactFlow } from "@xyflow/react";
import { jsPDF } from "jspdf";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, CircleDot, Crosshair, Database, Download, FileCode2,
  GitBranch, Globe2, LayoutDashboard, Layers, Loader2, Maximize2, Minus, Network, Play, Plus, RefreshCw,
  RotateCcw, Search, ServerCog, ShieldCheck, Sparkles, X, Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { exportArchitectureVectorPdf } from "../lib/architecturePdfExport";
import { fetchRepositoryArchitecture, streamChatMessage } from "../lib/githubApi";
import { getProfileErrorMessage } from "../lib/profileErrors";

/* =========================================================================
   DevDNA Architecture — evidence-backed System View.
   ========================================================================= */

const MAX_GRAPH_NODES = 60;
const MAX_ROW = 14;
const FLOW_NODE_WIDTH = 210;
const FLOW_NODE_HEIGHT = 82;

const COLORS = {
  user: "#60a5fa", frontend: "#2563eb", api: "#3b82f6", backend: "#10284b", controller: "#1e40af",
  service: "#4338ca", logic: "#4338ca", database: "#3730a3", model: "#3730a3", external: "#60a5fa",
  routes: "#3b82f6", utility: "#64748b", file: "#64748b", folder: "#2563eb", feature: "#1e40af",
  infrastructure: "#10284b", security: "#1e40af", ai: "#4338ca", response: "#2563eb", application: "#2563eb",
  symbol: "#6366f1", module: "#2563eb",
};
const ICONS = {
  frontend: LayoutDashboard, api: Network, backend: ServerCog, controller: ServerCog,
  service: Sparkles, logic: Sparkles, database: Database, model: Database, external: Globe2, routes: Network,
  utility: FileCode2, file: FileCode2, folder: FileCode2, feature: LayoutDashboard, infrastructure: ServerCog,
  security: ShieldCheck, ai: Sparkles, application: LayoutDashboard, symbol: Zap, module: Layers,
};

// Map a detected file role to a color/icon "type".
function roleType(role = "", layer = "") {
  const value = role.toLowerCase();
  if (/route/.test(value)) return "routes";
  if (/controller/.test(value)) return "controller";
  if (/service/.test(value)) return "service";
  if (/model|schema|entit/.test(value)) return "model";
  if (/component/.test(value)) return "frontend";
  if (/page|view/.test(value)) return "frontend";
  if (/config/.test(value)) return "utility";
  if (/utility|helper|lib/.test(value)) return "utility";
  if (/entry/.test(value)) return "backend";
  return layer || "file";
}

const RADIUS_STYLE = {
  Critical: "bg-indigo-100 text-indigo-800 border-indigo-200",
  High: "bg-blue-100 text-blue-800 border-blue-200",
  Medium: "bg-sky-50 text-sky-700 border-sky-200",
  Low: "bg-slate-100 text-slate-600 border-slate-200",
};
const SEVERITY_STYLE = { High: "text-blue-800", Medium: "text-blue-600", Low: "text-slate-500" };

const cleanId = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "-");

/* ---------------------------- Graph node ---------------------------- */
function FlowNode({ data }) {
  const type = data.nodeType || data.type || "file";
  const Icon = ICONS[type] || FileCode2;
  const color = COLORS[type] || COLORS.file;
  return (
    <div
      className={`arch-node-card w-[210px] rounded-xl border bg-white px-3 py-2.5 shadow-sm transition-all duration-150 ${
        data.muted ? "opacity-30" : ""
      } ${
        data.emphasis
          ? "border-blue-600 shadow-[0_10px_26px_rgba(37,99,235,.22)] ring-2 ring-blue-200"
          : "border-slate-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"
      }`}
    >
      <Handle type="target" position={data.direction === "LR" ? Position.Left : Position.Top} className="!h-1.5 !w-1.5 !border-0" style={{ background: color }} />
      <div className="flex items-start gap-2">
        <Icon size={15} className="mt-0.5 shrink-0" style={{ color }} />
        <div className="min-w-0">
          <p className="break-words text-xs font-extrabold leading-4 text-slate-800">{data.label}</p>
          <p className="mt-0.5 line-clamp-2 break-words text-[10px] font-medium leading-3.5 text-slate-500">{data.sub || data.role || type}</p>
          {data.badge ? (
            <span className={`mt-1 inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${RADIUS_STYLE[data.badge] || RADIUS_STYLE.Low}`}>
              {data.badge}
            </span>
          ) : null}
        </div>
      </div>
      <Handle type="source" position={data.direction === "LR" ? Position.Right : Position.Bottom} className="!h-1.5 !w-1.5 !border-0" style={{ background: color }} />
    </div>
  );
}
const nodeTypes = { flow: FlowNode };

/* --------------------------- PDF / exports --------------------------- */
function exportGraphPdf(filename, nodes, edges, title = "Architecture Graph") {
  if (!nodes || !nodes.length) return Promise.resolve();

  const nodeXs = nodes.map((n) => n.position.x);
  const nodeYs = nodes.map((n) => n.position.y);
  const minX = Math.min(...nodeXs);
  const maxX = Math.max(...nodeXs) + 210;
  const minY = Math.min(...nodeYs);
  const maxY = Math.max(...nodeYs) + 90;

  const padX = 50;
  const headerHeight = 70;
  const padY = 40;
  const graphWidth = Math.max(900, maxX - minX + padX * 2);
  const graphHeight = Math.max(500, maxY - minY + padY * 2 + headerHeight);

  const shiftX = -minX + padX;
  const shiftY = -minY + padY + headerHeight;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const esc = (v) =>
    String(v || "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

  const paths = edges
    .map((e) => {
      const s = byId.get(e.source);
      const t = byId.get(e.target);
      if (!s || !t) return "";
      const x1 = s.position.x + shiftX + 94;
      const y1 = s.position.y + shiftY + 60;
      const x2 = t.position.x + shiftX + 94;
      const y2 = t.position.y + shiftY;
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const labelText = e.label || e.data?.label || "";
      const labelSvg = labelText
        ? `<rect x="${midX - 35}" y="${midY - 9}" width="70" height="18" rx="4" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.75"/>
           <text x="${midX}" y="${midY + 3.5}" font-family="Arial, sans-serif" font-size="9" font-weight="600" fill="#475569" text-anchor="middle">${esc(labelText)}</text>`
        : "";
      const stroke = e.style?.stroke || "#475569";
      const dash = e.style?.strokeDasharray ? ` stroke-dasharray="${esc(e.style.strokeDasharray)}"` : "";
      return `<g>
        <path d="M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}" stroke="${esc(stroke)}"${dash} fill="none" stroke-width="1.8" marker-end="url(#arrow)"/>
        ${labelSvg}
      </g>`;
    })
    .join("");

  const cards = nodes
    .map((n) => {
      const x = n.position.x + shiftX;
      const y = n.position.y + shiftY;
      const type = n.data?.nodeType || n.data?.type || "file";
      const color = COLORS[type] || COLORS.file || "#2563eb";
      const label = esc(n.data?.label || n.id);
      const sub = esc(n.data?.sub || n.data?.role || type);
      const badge = n.data?.badge ? esc(n.data.badge) : "";
      const badgeSvg = badge
        ? `<rect x="${x + 130}" y="${y + 10}" width="46" height="16" rx="8" fill="#eff6ff" stroke="#bfdbfe"/>
           <text x="${x + 153}" y="${y + 21.5}" font-family="Arial, sans-serif" font-size="8.5" font-weight="bold" fill="#1d4ed8" text-anchor="middle">${badge}</text>`
        : "";

      return `<g>
        <rect x="${x}" y="${y}" width="188" height="62" rx="12" fill="#ffffff" stroke="${color}" stroke-width="1.75"/>
        <rect x="${x}" y="${y}" width="5" height="62" rx="2.5" fill="${color}"/>
        <text x="${x + 14}" y="${y + 25}" font-family="Arial, sans-serif" font-weight="bold" font-size="11.5" fill="#0f172a">${label}</text>
        <text x="${x + 14}" y="${y + 43}" font-family="Arial, sans-serif" font-size="9.5" fill="#64748b">${sub}</text>
        ${badgeSvg}
      </g>`;
    })
    .join("");

  const headerSvg = `
    <rect x="0" y="0" width="${graphWidth}" height="${headerHeight - 12}" fill="#0f172a"/>
    <text x="32" y="30" font-family="Arial, sans-serif" font-weight="bold" font-size="15" fill="#ffffff">${esc(title)}</text>
    <text x="32" y="47" font-family="Arial, sans-serif" font-size="10" fill="#94a3b8">Generated by DevDNA · ${nodes.length} components · ${edges.length} connections · ${new Date().toLocaleDateString()}</text>
  `;

  const fullSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${graphWidth}" height="${graphHeight}" viewBox="0 0 ${graphWidth} ${graphHeight}">
    <defs>
      <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
        <path d="M0,0 L0,6 L8,3 z" fill="#94a3b8"/>
      </marker>
    </defs>
    <rect width="100%" height="100%" fill="#f8fafc"/>
    ${headerSvg}
    ${paths}
    ${cards}
  </svg>`;

  return new Promise((resolve) => {
    const img = new Image();
    const svgBlob = new Blob([fullSvg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      try {
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = graphWidth * scale;
        canvas.height = graphHeight * scale;
        const ctx = canvas.getContext("2d");
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);

        const imgData = canvas.toDataURL("image/png");
        const pdf = new jsPDF({
          orientation: graphWidth >= graphHeight ? "landscape" : "portrait",
          unit: "pt",
          format: [graphWidth, graphHeight],
        });

        pdf.addImage(imgData, "PNG", 0, 0, graphWidth, graphHeight);
        pdf.save(filename);
        resolve();
      } catch {
        URL.revokeObjectURL(url);
        // Fallback: direct blob download if canvas fails
        download(filename.replace(/\.pdf$/, ".svg"), fullSvg, "image/svg+xml");
        resolve();
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      download(filename.replace(/\.pdf$/, ".svg"), fullSvg, "image/svg+xml");
      resolve();
    };

    img.src = url;
  });
}

function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  URL.revokeObjectURL(url);
}

/* ----------------------- ReactFlow graph shell ----------------------- */
function FitViewController({ graphNodes }) {
  const nodesInitialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  const lastSignatureRef = useRef("");

  useEffect(() => {
    if (!nodesInitialized || !graphNodes.length) return undefined;
    const signature = graphNodes
      .map((n) => `${n.id}:${Math.round(n.position?.x || 0)},${Math.round(n.position?.y || 0)}`)
      .join("|");
    if (lastSignatureRef.current === signature) return undefined;
    lastSignatureRef.current = signature;
    const frame = window.requestAnimationFrame(() => {
      fitView({ padding: 0.22, duration: 250, minZoom: 0.15, maxZoom: 1.1 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [nodesInitialized, graphNodes, fitView]);

  return null;
}

function ArchitectureGraph({ graphNodes, graphEdges, onNodeClick, onInstance, emptyMessage, ariaLabel, height = "h-[420px] sm:h-[560px]", legend = null }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [instance, setInstance] = useState(null);
  const [hover, setHover] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const containerRef = useRef(null);

  useEffect(() => { setNodes(graphNodes); }, [graphNodes, setNodes]);
  useEffect(() => {
    if (!hoveredId) {
      setEdges(graphEdges);
      return;
    }
    setEdges(
      graphEdges.map((edge) => {
        const connected = edge.source === hoveredId || edge.target === hoveredId;
        return {
          ...edge,
          style: {
            ...(edge.style || {}),
            opacity: connected ? 1 : 0.18,
          },
        };
      }),
    );
  }, [graphEdges, hoveredId, setEdges]);
  useEffect(() => {
    if (!instance || !containerRef.current || typeof ResizeObserver === "undefined") return undefined;
    let timer;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => instance.fitView({ padding: 0.22, duration: 180, minZoom: 0.15, maxZoom: 1.1 }), 120);
    });
    observer.observe(containerRef.current);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [instance]);

  if (!graphNodes.length) {
    return (
      <div className={`flex ${height} flex-col items-center justify-center bg-slate-50 p-8 text-center`}>
        <Sparkles className="text-blue-700" size={24} />
        <p className="mt-3 max-w-md text-sm leading-6 text-slate-500">{emptyMessage || "Nothing to display for the current selection."}</p>
      </div>
    );
  }
  return (
    <div ref={containerRef} className={`relative ${height} min-w-0 overflow-hidden bg-slate-50`}>
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onNodeClick={(_, node) => onNodeClick?.(node)}
        onNodeMouseEnter={(event, node) => {
          setHoveredId(node.id);
          setHover({ data: node.data, x: event.clientX, y: event.clientY });
        }}
        onNodeMouseMove={(event) => setHover((h) => (h ? { ...h, x: event.clientX, y: event.clientY } : h))}
        onNodeMouseLeave={() => {
          setHoveredId(null);
          setHover(null);
        }}
        onInit={(inst) => { setInstance(inst); onInstance?.(inst); }}
        fitView minZoom={0.15} maxZoom={1.6} proOptions={{ hideAttribution: true }} aria-label={ariaLabel}
      >
        <FitViewController graphNodes={graphNodes} />
        <Background gap={20} size={1} color="#dbeafe" />
        <MiniMap nodeColor={(n) => COLORS[n.data?.nodeType || n.data?.type] || COLORS.file} maskColor="rgba(241,245,249,.72)" pannable zoomable />
      </ReactFlow>
      {legend ? (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-xs">
          {legend}
        </div>
      ) : null}
      {hover ? (
        <div className="pointer-events-none fixed z-50 max-w-[220px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <p className="font-extrabold text-slate-800">{hover.data.label}</p>
          <p className="text-[11px] text-slate-500">{hover.data.sub || hover.data.role}</p>
          {hover.data.tooltip ? <p className="mt-1 text-[11px] font-semibold text-blue-700">{hover.data.tooltip}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/* ========================================================================
   MAIN PANEL
   ======================================================================== */
export default function ArchitecturePanel({ owner, repo, branch, branches = [], onBranchChange, onOpenInCode }) {
  const [architecture, setArchitecture] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pollTimerRef = useRef(null);

  const fetchArchitecture = useCallback(async (isBackground = false) => {
    if (!branch) return;
    // Cache-first: if we already have architecture loaded or cached, do not flash loading screen
    if (!isBackground && !architecture) {
      setLoading(true);
      setError("");
    }
    try {
      const result = await fetchRepositoryArchitecture(owner, repo, branch, { force: !isBackground });
      setArchitecture(result);

      // If the snapshot is still syncing in the background, poll periodically until ready
      if (result?.syncing) {
        if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
        pollTimerRef.current = setTimeout(() => {
          fetchArchitecture(true);
        }, 3000);
      } else {
        if (pollTimerRef.current) {
          clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      }
    } catch (reason) {
      if (!isBackground && !architecture) {
        setArchitecture(null);
        setError(getProfileErrorMessage(reason, "Unable to determine the repository architecture."));
      }
    } finally {
      setLoading(false);
    }
  }, [branch, owner, repo, architecture]);

  const regenerate = useCallback(() => {
    setLoading(true);
    fetchArchitecture(false);
  }, [fetchArchitecture]);

  useEffect(() => {
    fetchArchitecture(false);
    return () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [branch, owner, repo]);

  if (loading && !architecture) {
    return (
      <SkeletonPanel
        repo={repo}
        owner={owner}
        branch={branch}
        branches={branches}
        onBranchChange={onBranchChange}
      />
    );
  }
  if (error && !architecture) return <Failure message={error} retry={regenerate} />;

const ARCH_STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap');

  .arch-page {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
  }

  .arch-page h1,
  .arch-page h2,
  .arch-page h3,
  .arch-page h4,
  .arch-page .arch-heading {
    font-family: 'Space Grotesk', sans-serif;
    letter-spacing: -0.02em;
  }

  .arch-page code,
  .arch-page pre,
  .arch-page .font-mono,
  .arch-page .arch-mono {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  @keyframes archFadeUp {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes archNodeIn {
    from { opacity: 0; transform: scale(0.96); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes archPanelSlide {
    from { opacity: 0; transform: translateX(8px); }
    to { opacity: 1; transform: translateX(0); }
  }

  .arch-page .arch-enter {
    animation: archFadeUp 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .arch-page .arch-stagger-2 {
    animation: archFadeUp 320ms 60ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .arch-page .arch-panel-in {
    animation: archPanelSlide 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .arch-page .react-flow__edges {
    z-index: 1;
  }

  .arch-page .react-flow__node {
    z-index: 2;
    transition: opacity 180ms ease;
  }

  .arch-page .arch-node-card {
    animation: archNodeIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .arch-page .react-flow__node:hover {
    z-index: 10 !important;
    filter: drop-shadow(0 6px 14px rgba(37, 99, 235, 0.14));
  }

  .arch-page .react-flow__edge-path {
    transition: opacity 200ms ease, stroke-width 200ms ease;
  }

  .arch-page button {
    transition: transform 140ms ease, background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
  }

  .arch-page button:active:not(:disabled) {
    transform: scale(0.97);
  }

  @media (prefers-reduced-motion: reduce) {
    .arch-page .arch-enter,
    .arch-page .arch-stagger-2,
    .arch-page .arch-panel-in,
    .arch-page .arch-node-card {
      animation: none !important;
      transition: none !important;
    }
    .arch-page .react-flow__node,
    .arch-page .react-flow__edge-path,
    .arch-page button {
      transition: none !important;
    }
    .arch-page button:active:not(:disabled) {
      transform: none !important;
    }
  }
`;

  return (
    <section className="arch-page mt-6 space-y-4">
      <style>{ARCH_STYLES}</style>
      <div className="arch-enter">
        <PanelHeader architecture={architecture} owner={owner} repo={repo} branch={branch} branches={branches} onBranchChange={onBranchChange} regenerate={regenerate} />
      </div>

      <div className="arch-stagger-2">
        <SystemView architecture={architecture} owner={owner} repo={repo} branch={branch} onOpenInCode={onOpenInCode} />
      </div>
    </section>
  );
}

/* ------------------------------- Header ------------------------------- */
function PanelHeader({ architecture, owner, repo, branch, branches, onBranchChange, regenerate }) {
  return (
    <header className="overflow-hidden rounded-xl border border-[#dbe9f8] bg-white">
      <div className="flex flex-col gap-4 bg-[#08152F] p-5 text-white sm:p-6 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#06BCD4]">Architecture</p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-white">{repo}</h2>
          <p className="mt-1 text-sm text-blue-100/75">Architecture analysis for {owner}/{repo}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(architecture?.technologies || []).map((item) => (
              <span key={item} className="rounded-md border border-white/15 bg-[#0c1b38] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#06BCD4]">{item}</span>
            ))}
          </div>
          <p className="mt-3 font-mono text-[10px] text-slate-400">
            Last analyzed: {architecture?.analyzedAt ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(architecture.analyzedAt)) : "Unavailable"}
            {architecture?.limits ? ` · ${architecture.limits.analyzed} files analyzed${architecture.truncated ? " (repository truncated)" : ""}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c1b38] px-3 py-2 text-sm font-semibold text-white">
            <GitBranch size={15} className="text-[#06BCD4]" />
            <select aria-label="Architecture branch" value={branch} onChange={onBranchChange} className="max-w-36 cursor-pointer bg-transparent text-white outline-none [&>option]:text-[#08152F]">
              {branches.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={regenerate} className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#06BCD4] hover:text-[#08152F]">
            <RefreshCw size={15} />Re-analyze
          </button>
        </div>
      </div>
    </header>
  );
}

/* ========================================================================
   SYSTEM VIEW — minimal, 5–15 major nodes, clear directional flow
   ======================================================================== */
function semanticLayerFor(node) {
  const type = String(node?.nodeType || node?.type || "").toLowerCase();
  const label = String(node?.label || "").toLowerCase();
  if (["user", "frontend", "application"].includes(type) || /\b(frontend|client|ui|pages?)\b/.test(label)) return 0;
  if (["api", "routes"].includes(type) || /\b(api|route|router|endpoint|express)\b/.test(label)) return 1;
  if (["backend", "controller", "service", "logic", "module", "feature"].includes(type) || /\b(controller|service|logic|backend|server)\b/.test(label)) return 2;
  if (["database", "external", "ai", "security", "infrastructure"].includes(type) || /\b(mongo|database|github|gemini|ai|external)\b/.test(label)) return 3;
  if (["model", "utility", "file", "folder"].includes(type) || /\b(config|util|helper|model|schema|root)\b/.test(label)) return 4;
  return null;
}

// A deterministic, graph-aware layout shared by the canvas and PDF export.
// It first ranks the directed graph, then reorders each rank by the median of
// adjacent ranks. That keeps related nodes together without relying on random
// positions and remains stable when filters or folder expansion change.
function graphLayout(nodes, edges, { direction = "TB", semanticLayers = false } = {}) {
  const byId = new Map(nodes.filter((node) => node?.id).map((node) => [node.id, node]));
  const outgoing = new Map([...byId.keys()].map((id) => [id, []]));
  const incoming = new Map([...byId.keys()].map((id) => [id, []]));
  for (const edge of edges) {
    if (!byId.has(edge?.source) || !byId.has(edge?.target) || edge.source === edge.target) continue;
    outgoing.get(edge.source).push(edge.target);
    incoming.get(edge.target).push(edge.source);
  }

  const rank = new Map();
  if (semanticLayers) {
    for (const node of byId.values()) rank.set(node.id, semanticLayerFor(node) ?? 0);
  } else {
    const indegree = new Map([...byId.keys()].map((id) => [id, incoming.get(id).length]));
    const queue = [...byId.keys()].filter((id) => indegree.get(id) === 0).sort();
    while (queue.length) {
      const id = queue.shift();
      const current = rank.get(id) || 0;
      for (const target of outgoing.get(id)) {
        rank.set(target, Math.max(rank.get(target) || 0, current + 1));
        indegree.set(target, indegree.get(target) - 1);
        if (indegree.get(target) === 0) queue.push(target);
      }
      queue.sort();
    }
    // A cyclic import cannot be topologically ordered. Keep its members in a
    // stable lane instead of letting their positions collapse to NaN.
    let fallbackRank = Math.max(0, ...rank.values());
    for (const id of byId.keys()) {
      if (!rank.has(id)) rank.set(id, fallbackRank);
      fallbackRank = Math.max(fallbackRank, rank.get(id));
    }
  }

  const lanes = new Map();
  for (const node of byId.values()) {
    const lane = rank.get(node.id) || 0;
    lanes.set(lane, [...(lanes.get(lane) || []), node.id]);
  }
  const laneKeys = [...lanes.keys()].sort((a, b) => a - b);
  laneKeys.forEach((lane) => lanes.get(lane).sort((a, b) => String(byId.get(a).label || a).localeCompare(String(byId.get(b).label || b))));

  // Two inexpensive barycentric passes substantially reduce crossings for
  // ordinary repository graphs while preserving deterministic ordering.
  for (let pass = 0; pass < 2; pass += 1) {
    const order = new Map();
    laneKeys.forEach((lane) => lanes.get(lane).forEach((id, index) => order.set(id, index)));
    for (const lane of laneKeys) {
      lanes.get(lane).sort((a, b) => {
        const median = (id) => {
          const neighbours = [...incoming.get(id), ...outgoing.get(id)].filter((other) => rank.get(other) !== lane);
          if (!neighbours.length) return order.get(id) || 0;
          return neighbours.reduce((sum, other) => sum + (order.get(other) || 0), 0) / neighbours.length;
        };
        return median(a) - median(b) || String(byId.get(a).label || a).localeCompare(String(byId.get(b).label || b));
      });
    }
  }

  const positions = new Map();
  let primaryOffset = 0;
  const maxPerLane = direction === "LR" ? 4 : 5;
  for (const lane of laneKeys) {
    const ids = lanes.get(lane);
    const rows = Math.ceil(ids.length / maxPerLane);
    for (let index = 0; index < ids.length; index += 1) {
      const cross = index % maxPerLane;
      const row = Math.floor(index / maxPerLane);
      const inRow = Math.min(maxPerLane, ids.length - row * maxPerLane);
      const crossOffset = (cross - (inRow - 1) / 2) * (direction === "LR" ? 118 : 254);
      positions.set(ids[index], direction === "LR"
        ? { x: primaryOffset, y: crossOffset + row * 118 }
        : { x: crossOffset, y: primaryOffset + row * 142 });
    }
    primaryOffset += (direction === "LR" ? FLOW_NODE_WIDTH + 96 : FLOW_NODE_HEIGHT + 92) + Math.max(0, rows - 1) * (direction === "LR" ? 34 : 48);
  }

  return [...byId.values()].map((node) => ({
    ...node,
    position: positions.get(node.id) || { x: 0, y: 0 },
    direction,
  }));
}

function isRuntimeFlowEdge(edge) {
  if (edge?.flowType === "runtime") return true;
  const rel = String(edge?.relationship || "").toLowerCase();
  return ["calls", "sends data to", "returns data to", "queries", "streams to", "dispatches", "api request"].includes(rel);
}

function formatInlineMarkdown(text = "") {
  const parts = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key++} className="font-semibold text-slate-900">{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code key={key++} className="rounded border border-blue-100 bg-blue-50/70 px-1.5 py-0.5 font-mono text-[11px] text-blue-800">
          {token.slice(1, -1)}
        </code>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function ArchitectureMarkdown({ content = "" }) {
  const lines = String(content).replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let listItems = [];

  const flushList = (keyPrefix) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={`list-${keyPrefix}`} className="space-y-2 pl-1">
        {listItems.map((item, idx) => (
          <li key={idx} className="flex items-start gap-2 text-xs leading-5 text-slate-700">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]" />
            <span className="min-w-0 flex-1">{formatInlineMarkdown(item)}</span>
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    const bullet = line.match(/^(?:[-*]|\d+\.)\s+(.+)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(idx);
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      blocks.push(
        <h4 key={`h-${idx}`} className="pt-2 text-xs font-bold uppercase tracking-wide text-[#08152F]">
          {formatInlineMarkdown(heading[1])}
        </h4>,
      );
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="text-xs leading-6 text-slate-700">
        {formatInlineMarkdown(line)}
      </p>,
    );
  });
  flushList("end");

  return <div className="max-h-[360px] space-y-2.5 overflow-y-auto pr-1">{blocks}</div>;
}

function toMermaidDiagram(graphNodes = [], graphEdges = []) {
  const safeId = (id) => String(id || "node").replace(/[^a-zA-Z0-9_]/g, "_");
  const safeLabel = (text) => String(text || "Node").replace(/"/g, "'");
  const lines = ["flowchart TD"];
  for (const n of graphNodes) {
    lines.push(`  ${safeId(n.id)}["${safeLabel(n.data?.label || n.id)}"]`);
  }
  for (const e of graphEdges) {
    const label = safeLabel(e.label || "connects");
    const arrow = e.style?.strokeDasharray ? `-.->|"${label}"|` : `-->|"${label}"|`;
    lines.push(`  ${safeId(e.source)} ${arrow} ${safeId(e.target)}`);
  }
  return lines.join("\n");
}

function validateGraph(nodes = [], edges = []) {
  const seenNodes = new Set();
  const validNodes = [];
  for (const node of nodes) {
    if (!node?.id || seenNodes.has(node.id)) continue;
    if (!Number.isFinite(node.position?.x) || !Number.isFinite(node.position?.y)) continue;
    seenNodes.add(node.id);
    const x = node.position.x;
    const y = node.position.y;
    validNodes.push({ ...node, type: node.type || "flow", position: { x, y } });
  }
  const seenEdges = new Set();
  const validEdges = [];
  for (const edge of edges) {
    if (!edge?.source || !edge?.target || edge.source === edge.target) continue;
    if (!seenNodes.has(edge.source) || !seenNodes.has(edge.target)) continue;
    const key = `${edge.source}|${edge.target}|${edge.label || ""}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    validEdges.push(edge);
  }
  return { graphNodes: validNodes, graphEdges: validEdges };
}

function folderForFile(filePath = "") {
  const parts = String(filePath).split("/").filter(Boolean);
  if (parts.length <= 1) return "root";
  return parts.slice(0, Math.min(2, parts.length - 1)).join("/");
}

function SystemView({ architecture, owner, repo, branch, onOpenInCode }) {
  const [viewMode, setViewMode] = useState("system");
  const [selectedWorkflowId, setSelectedWorkflowId] = useState("");
  const [selected, setSelected] = useState(null);
  const [instance, setInstance] = useState(null);
  const [showDependencies, setShowDependencies] = useState(true);
  const [showRuntime, setShowRuntime] = useState(true);
  const [depKindFilter, setDepKindFilter] = useState("all");
  const [dependencyScope, setDependencyScope] = useState("all");
  const [expandedFolders, setExpandedFolders] = useState(() => new Set());
  const [fileSearch, setFileSearch] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [mermaidCopied, setMermaidCopied] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiError, setAiError] = useState("");
  const base = architecture?.views?.system || { nodes: [], edges: [], emptyState: "" };
  const depBase = architecture?.views?.dependency || { nodes: [], edges: [], emptyState: "" };
  const aiInsights = architecture?.aiInsights || null;
  const workflows = useMemo(() => aiInsights?.workflows || [], [aiInsights]);
  const activeWorkflow = useMemo(
    () => workflows.find((w) => w.id === selectedWorkflowId) || workflows[0] || null,
    [workflows, selectedWorkflowId],
  );

  const searchMatches = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    if (!q) return [];
    const matches = [];
    for (const node of base.nodes || []) {
      const files = (node.files || []).filter((fp) => fp.toLowerCase().includes(q));
      if (files.length || String(node.label || "").toLowerCase().includes(q)) {
        matches.push({ node, files: files.slice(0, 4) });
      }
    }
    return matches.slice(0, 6);
  }, [base.nodes, fileSearch]);

  const highlightedNodeIds = useMemo(() => {
    if (!fileSearch.trim()) return new Set();
    return new Set(searchMatches.map((m) => m.node.id));
  }, [fileSearch, searchMatches]);

  const { graphNodes, graphEdges } = useMemo(() => {
    if (viewMode === "dependency") {
      const allFiles = depBase.nodes || [];
      const fileById = new Map(allFiles.map((f) => [f.id, f]));
      const filteredRawEdges = (depBase.edges || []).filter((e) => {
        if (depKindFilter === "all") return true;
        const kind = String(e.importKind || "import").toLowerCase();
        return kind.includes(depKindFilter);
      }).filter((e) => {
        if (!selected || dependencyScope === "all") return true;
        return dependencyScope === "outgoing" ? e.source === selected.id : e.target === selected.id;
      });

      // Group files by folder; expand only folders in expandedFolders (or matched by search)
      const searchLower = fileSearch.trim().toLowerCase();
      const folderMap = new Map();
      for (const f of allFiles) {
        const folder = folderForFile(f.path);
        if (!folderMap.has(folder)) folderMap.set(folder, []);
        folderMap.get(folder).push(f);
      }

      const activeFolders = new Set(expandedFolders);
      if (searchLower) {
        for (const [folder, list] of folderMap.entries()) {
          if (list.some((f) => f.path.toLowerCase().includes(searchLower))) {
            activeFolders.add(folder);
          }
        }
      }

      const displayItems = [];
      const nodeForFileId = new Map();
      for (const [folder, list] of folderMap.entries()) {
        if (activeFolders.has(folder)) {
          for (const f of list.slice(0, 15)) {
            nodeForFileId.set(f.id, f.id);
            displayItems.push({
              id: f.id,
              label: f.name || f.path.split("/").pop(),
              type: roleType(f.role, f.component),
              role: f.path,
              files: [f.path],
              folder,
              isFolderNode: false,
            });
          }
        } else {
          const folderId = `folder:${folder}`;
          for (const f of list) nodeForFileId.set(f.id, folderId);
          displayItems.push({
            id: folderId,
            label: folder,
            type: "folder",
            role: `${list.length} file${list.length !== 1 ? "s" : ""} (click to expand)`,
            files: list.map((f) => f.path),
            folder,
            isFolderNode: true,
          });
        }
      }

      const aggEdges = new Map();
      for (const e of filteredRawEdges) {
        const sId = nodeForFileId.get(e.source);
        const tId = nodeForFileId.get(e.target);
        if (!sId || !tId || sId === tId) continue;
        const key = `${sId}|${tId}`;
        const prev = aggEdges.get(key) || {
          id: `dep-${sId}-${tId}`,
          source: sId,
          target: tId,
          count: 0,
          kind: e.importKind || "imports",
        };
        prev.count += 1;
        aggEdges.set(key, prev);
      }

      const rawDepEdges = [...aggEdges.values()];
      const positioned = graphLayout(displayItems.slice(0, MAX_GRAPH_NODES), rawDepEdges, { direction: "LR" });
      const nodes = positioned.map((n) => ({
        id: n.id,
        type: "flow",
        position: n.position,
        data: {
          ...n,
          label: n.label,
          nodeType: n.type,
          sub: n.role,
          badge: n.isFolderNode ? `${n.files.length}` : undefined,
          emphasis: selected?.id === n.id || highlightedNodeIds.has(n.id),
          direction: n.direction,
          tooltip: n.isFolderNode ? "Click to expand folder" : "Click to focus dependencies",
        },
      }));

      const edges = rawDepEdges.map((e) => {
        const connected = !selected || e.source === selected.id || e.target === selected.id;
        const showLabel = Boolean(selected && connected);
        const label = e.count > 1 ? `${e.kind} (${e.count})` : e.kind;
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          type: "smoothstep",
          pathOptions: { borderRadius: 10, offset: 14 },
          label: showLabel ? label : "",
          data: { label },
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "#475569" },
          labelStyle: { fill: "#334155", fontSize: 9, fontWeight: 700 },
          labelBgStyle: { fill: "#ffffff", fillOpacity: 0.94, stroke: "#cbd5e1", strokeWidth: 1 },
          labelBgPadding: [5, 2],
          labelBgBorderRadius: 5,
          style: { stroke: "#475569", strokeWidth: connected ? 1.8 : 1.3, strokeDasharray: "6 4", opacity: connected ? 1 : 0.16 },
        };
      });
      return validateGraph(nodes, edges);
    }

    if (viewMode === "requestFlow" && activeWorkflow) {
      const steps = activeWorkflow.steps || [];
      const horizontal = steps.length <= 5;
      const rawNodes = steps.map((step, idx) => {
        const sysNode = base.nodes.find((n) => n.id === step.nodeId) || {};
        return {
          id: `${step.nodeId}-${idx}`,
          ...sysNode,
          label: `${idx + 1}. ${step.label}`,
          nodeType: sysNode.type || "service",
          role: step.action || sysNode.role || "Step",
          files: step.files?.length ? step.files : sysNode.files || [],
        };
      });
      const rawEdges = steps.slice(0, -1).map((step, idx) => ({
        id: `wf-edge-${idx}`,
        source: `${step.nodeId}-${idx}`,
        target: `${steps[idx + 1].nodeId}-${idx + 1}`,
        type: "smoothstep",
        animated: true,
        label: step.action || "next",
        markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: "#2563eb" },
        labelStyle: { fill: "#1d4ed8", fontSize: 10, fontWeight: 700 },
        labelBgStyle: { fill: "#eff6ff", fillOpacity: 0.95, stroke: "#93c5fd", strokeWidth: 1 },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 6,
        style: { stroke: "#2563eb", strokeWidth: 2.1 },
      }));
      const nodes = graphLayout(rawNodes, rawEdges, { direction: horizontal ? "LR" : "TB" }).map((node) => ({
        id: node.id,
        type: "flow",
        position: node.position,
        data: {
          ...node,
          sub: node.role,
          emphasis: selected?.id === node.id,
          direction: node.direction,
          tooltip: "Inferred workflow from verified repository components",
        },
      }));
      const edges = rawEdges;
      return validateGraph(nodes, edges);
    }

    if (viewMode === "requestFlow") return { graphNodes: [], graphEdges: [] };

    const rawNodes = [...base.nodes];
    const seenEdges = new Set();
    const aiFlowEdges =
      viewMode === "dataFlow" && aiInsights?.dataFlows?.length
        ? aiInsights.dataFlows.map((df, i) => ({
            id: `ai-df-${i}`,
            source: df.from,
            target: df.to,
            relationship: df.condition ? `${df.label} (${df.condition})` : df.label,
            flowType: "runtime",
            confidence: "inferred",
          }))
        : [];
    // Data Flow is intentionally not a second dependency graph: only flow
    // records with validated endpoints belong here.
    const combinedRaw = viewMode === "dataFlow" ? aiFlowEdges : base.edges;
    const rawEdges = [...combinedRaw].filter((e) => {
      const runtime = isRuntimeFlowEdge(e);
      if (runtime && !showRuntime) return false;
      if (!runtime && !showDependencies) return false;
      const key = `${e.source}|${e.target}|${e.relationship || "imports"}`;
      if (seenEdges.has(key)) return false;
      seenEdges.add(key);
      return true;
    });
    const positioned = graphLayout(rawNodes, rawEdges, {
      direction: viewMode === "dataFlow" ? "LR" : "TB",
      semanticLayers: viewMode === "system",
    });
    const nodes = positioned.map((n) => ({
      id: n.id, type: "flow", position: n.position,
      data: {
        ...n,
        label: n.label,
        nodeType: n.type,
        sub: aiInsights?.componentDescriptions?.[n.id] || n.role,
        emphasis: selected?.id === n.id || highlightedNodeIds.has(n.id),
        direction: n.direction,
        tooltip: n.confidence === "medium" ? "Inferred" : "Detected",
      },
    }));
    const edges = rawEdges.map((e) => {
      const runtime = isRuntimeFlowEdge(e);
      const connected = !selected || e.source === selected.id || e.target === selected.id;
      const strokeColor = runtime ? "#2563eb" : "#475569";
      const countSuffix = !runtime && e.importCount > 1 ? ` (${e.importCount})` : "";
      const label = `${e.relationship || "imports"}${countSuffix}`;
      const showLabel = viewMode === "dataFlow" ? rawEdges.length <= 7 || connected : Boolean(selected && connected);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: "smoothstep",
        pathOptions: { borderRadius: 12, offset: 18 },
        animated: runtime,
        label: showLabel ? label : "",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 18,
          height: 18,
          color: strokeColor,
        },
        labelStyle: {
          fill: runtime ? "#1d4ed8" : "#334155",
          fontSize: 10,
          fontWeight: 700,
        },
        labelBgStyle: {
          fill: runtime ? "#eff6ff" : "#ffffff",
          fillOpacity: 0.94,
          stroke: runtime ? "#93c5fd" : "#cbd5e1",
          strokeWidth: 1,
        },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 6,
        style: {
          stroke: strokeColor,
          strokeWidth: runtime ? 2.2 : 1.8,
          strokeDasharray: runtime ? undefined : "6 4",
          opacity: connected ? 1 : 0.25,
        },
      };
    });
    return validateGraph(nodes, edges);
  }, [viewMode, depBase, depKindFilter, dependencyScope, expandedFolders, fileSearch, activeWorkflow, base, aiInsights, selected, showDependencies, showRuntime, highlightedNodeIds]);

  const emptyMessage = viewMode === "requestFlow" && !activeWorkflow
    ? "No verified request workflow is available yet. Re-analyze after a workflow has been detected."
    : viewMode === "dataFlow" && !graphNodes.length
      ? "No data-flow evidence is available for this repository selection."
      : viewMode === "dependency"
        ? depBase.emptyState
        : base.emptyState;
  const mermaidCode = useMemo(() => toMermaidDiagram(graphNodes, graphEdges), [graphNodes, graphEdges]);

  const detail = useMemo(() => (selected ? systemNodeDetail(selected, architecture, base.edges) : null), [selected, architecture, base.edges]);

  const explainWithAI = useCallback(async (customQuestion = "") => {
    if (!owner || !repo) return;
    setAiOpen(true);
    setAiLoading(true);
    setAiAnswer("");
    setAiError("");
    const componentContext = selected
      ? `Selected component: ${selected.label} (type: ${selected.type || selected.nodeType}, role: ${selected.role || "N/A"}, files: ${(selected.files || []).slice(0, 8).join(", ")}).`
      : `System overview nodes: ${(base.nodes || []).map((n) => `${n.label} (${n.role || n.type})`).join("; ")}.`;
    const prompt = customQuestion
      ? `${customQuestion}\n\nContext from verified Architecture View: ${componentContext}`
      : `Explain this repository's System Architecture in simple words based only on these verified components and connections: ${componentContext}`;
    let acc = "";
    try {
      await streamChatMessage(
        owner,
        repo,
        { branch: branch || "", question: prompt, context: { scope: "architecture" } },
        {
          onToken: (tok) => {
            acc += tok;
            setAiAnswer(acc);
          },
          onDone: (meta) => {
            if (!acc && meta?.answer) setAiAnswer(meta.answer);
          },
        },
      );
    } catch (err) {
      setAiError(err?.message || "Unable to explain architecture right now.");
    } finally {
      setAiLoading(false);
    }
  }, [owner, repo, branch, selected, base.nodes]);

  const resetView = () => {
    setSelected(null);
    setShowDependencies(true);
    setShowRuntime(true);
    setFileSearch("");
    setDependencyScope("all");
    setAiOpen(false);
    instance?.fitView({ padding: 0.2, duration: 250, minZoom: 0.15, maxZoom: 1.1 });
  };

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
      <span className="font-bold text-slate-800">Direction: Source → Target</span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block w-5 border-t-2 border-dashed border-slate-600" />
        <span>▶</span>
        <span>Static dependency (imports)</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block w-5 border-t-2 border-blue-600" />
        <span className="text-blue-600">▶</span>
        <span>Runtime flow (when detected)</span>
      </span>
    </div>
  );

  return (
    <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">{viewMode === "system" ? "System Overview" : viewMode === "dependency" ? "Dependency View" : viewMode === "dataFlow" ? "Data Flow" : "Request Flow"}</p>
          <p className="mt-1 text-sm text-slate-500">Layered repository architecture with verified dependencies and runtime flows.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowDependencies((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${showDependencies ? "border-slate-300 bg-slate-100 text-slate-800" : "border-slate-200 bg-white text-slate-400"}`}
          >
            Deps
          </button>
          <button
            type="button"
            onClick={() => setShowRuntime((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${showRuntime ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-400"}`}
          >
            Runtime
          </button>
          <SmallButton label="Explain" onClick={() => { setMermaidOpen(false); explainWithAI(); }} icon={Sparkles} />
          <SmallButton label="Mermaid" onClick={() => { setAiOpen(false); setMermaidOpen((v) => !v); }} icon={FileCode2} />
          <SmallButton label="Reset" onClick={resetView} icon={RotateCcw} />
          <SmallButton label="Fit" onClick={() => instance?.fitView({ padding: 0.2, duration: 250, minZoom: 0.15, maxZoom: 1.1 })} icon={Maximize2} />
          <SmallButton label="PDF" onClick={() => {
            exportArchitectureVectorPdf(`${repo}-${viewMode}.pdf`, graphNodes, graphEdges, `${repo} - Architecture`, { viewMode, depBase })
              .catch((reason) => window.alert(reason?.message || "Unable to export this architecture diagram."));
          }} icon={Download} />
        </div>
      </div>
      {/* Four Architecture Views Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Architecture views">
          {[
            { id: "system", label: "System Overview" },
            { id: "dependency", label: "Dependency View" },
            { id: "dataFlow", label: "Data Flow" },
            { id: "requestFlow", label: "Request Flow" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={viewMode === tab.id}
              onClick={() => { setViewMode(tab.id); setSelected(null); setDependencyScope("all"); }}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                viewMode === tab.id
                  ? "bg-[#08152F] text-white shadow-xs"
                  : "text-slate-600 hover:bg-white hover:text-[#2563EB]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {viewMode === "dependency" && (
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter dependency type"
              value={depKindFilter}
              onChange={(e) => setDepKindFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500"
            >
              <option value="all">All types</option>
              <option value="import">ES import</option>
              <option value="require">CommonJS require</option>
              <option value="dynamic">Dynamic import</option>
            </select>
            <select
              aria-label="Filter dependency direction"
              value={dependencyScope}
              onChange={(e) => setDependencyScope(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500"
            >
              <option value="all">All relationships</option>
              <option value="outgoing">Outgoing only</option>
              <option value="incoming">Incoming only</option>
            </select>
          </div>
        )}
        {viewMode === "requestFlow" && workflows.length > 0 && (
          <select
            aria-label="Select request workflow"
            value={activeWorkflow?.id || ""}
            onChange={(e) => setSelectedWorkflowId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500"
          >
            {workflows.map((wf) => (
              <option key={wf.id} value={wf.id}>{wf.name}</option>
            ))}
          </select>
        )}
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px]">
        <ArchitectureGraph
          graphNodes={graphNodes} graphEdges={graphEdges}
          onNodeClick={(node) => {
            if (node.data?.isFolderNode && node.data?.folder) {
              setExpandedFolders((prev) => {
                const next = new Set(prev);
                if (next.has(node.data.folder)) next.delete(node.data.folder);
                else next.add(node.data.folder);
                return next;
              });
            }
            setSelected(node.data);
            setAiOpen(false);
            setMermaidOpen(false);
          }} onInstance={setInstance}
          emptyMessage={emptyMessage} ariaLabel="System architecture graph" height="h-[420px] sm:h-[540px]"
          legend={legend}
        />
        <aside className="border-t border-slate-200 p-5 lg:border-l lg:border-t-0">
          <label className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-blue-400 focus-within:bg-white">
            <Search size={14} className="shrink-0 text-slate-400" />
            <input
              type="search"
              value={fileSearch}
              onChange={(e) => setFileSearch(e.target.value)}
              placeholder="Search files or components..."
              aria-label="Search architecture files"
              className="w-full min-w-0 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
            />
          </label>

          {fileSearch.trim() && (
            <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                Matches ({searchMatches.length})
              </p>
              {searchMatches.length ? (
                <ul className="mt-2 space-y-2">
                  {searchMatches.map(({ node, files }) => (
                    <li key={node.id} className="text-xs">
                      <button
                        type="button"
                        onClick={() => { setSelected(node); setAiOpen(false); }}
                        className="font-bold text-slate-900 hover:text-blue-700"
                      >
                        {node.label}
                      </button>
                      {files.map((fp) => (
                        <p key={fp} className="truncate font-mono text-[10px] text-slate-500" title={fp}>
                          {fp}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-slate-500">No matching files found.</p>
              )}
            </div>
          )}

          {mermaidOpen ? (
            <div key="mermaid-export" className="arch-panel-in space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Mermaid Export</p>
                <button type="button" onClick={() => setMermaidOpen(false)} aria-label="Close Mermaid export" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X size={15} />
                </button>
              </div>
              <pre className="max-h-[280px] overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                {mermaidCode}
              </pre>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(mermaidCode).catch(() => {});
                    setMermaidCopied(true);
                    window.setTimeout(() => setMermaidCopied(false), 1800);
                  }}
                  className="flex-1 rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  {mermaidCopied ? "Copied!" : "Copy Mermaid"}
                </button>
                <button
                  type="button"
                  onClick={() => download(`${repo}-${viewMode}.mmd`, mermaidCode, "text/plain;charset=utf-8")}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Download .mmd
                </button>
              </div>
            </div>
          ) : aiOpen ? (
            <div key="ai-guide" className="arch-panel-in space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">AI Architecture Guide</p>
                <button type="button" onClick={() => setAiOpen(false)} aria-label="Close AI explanation" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X size={15} />
                </button>
              </div>
              {aiLoading && !aiAnswer ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                  <Loader2 size={14} className="animate-spin text-blue-600" />
                  Analyzing architecture context...
                </div>
              ) : aiError ? (
                <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{aiError}</p>
              ) : (
                <ArchitectureMarkdown content={aiAnswer} />
              )}
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                {[
                  "Why is this component needed?",
                  "How does this component connect to the others?",
                  "Explain this request flow in simple words.",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => explainWithAI(q)}
                    className="block w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : detail ? (
            <SystemDetail
              detail={detail}
              onClose={() => setSelected(null)}
              onExplain={() => explainWithAI()}
              onOpenInCode={onOpenInCode}
            />
          ) : (
            <div>
              <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Overview</p>
              <p className="mt-3 text-sm leading-7 text-slate-600">{architecture?.summary}</p>
              <p className="mt-4 text-xs leading-5 text-slate-400">
                Click any component to inspect its files and connections, hover to highlight paths, or click Explain for an AI walkthrough.
              </p>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

function systemNodeDetail(node, architecture, edges = []) {
  const dv = architecture?.dependencyView || { files: [], modules: [] };
  const type = node.nodeType || node.type;
  const evidence = (architecture?.technologyEvidence || []).filter((item) => item.confidence === "confirmed" && (node.technologies || []).includes(item.name));
  const files = (node.files || []).map((filePath) => dv.files.find((file) => file.path === filePath) || { name: filePath.split("/").pop(), path: filePath });
  const ranked = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const modules = [...new Set(ranked.map((f) => f.path.split("/").slice(0, 2).join("/").split("/").pop()))].slice(0, 5);
  const allNodes = architecture?.views?.system?.nodes || [];
  const labelFor = (id) => allNodes.find((n) => n.id === id)?.label || id;
  const dependsOn = [...new Set(edges.filter((e) => e.source === node.id).map((e) => labelFor(e.target)))];
  const usedBy = [...new Set(edges.filter((e) => e.target === node.id).map((e) => labelFor(e.source)))];
  return {
    label: node.label, type, role: node.role,
    technologies: evidence.map((item) => `${item.name} (${item.file})`),
    modules,
    dependsOn,
    usedBy,
    files: ranked.map((f) => ({ name: f.name, path: f.path })),
    hasFiles: ranked.length > 0,
  };
}

function SystemDetail({ detail, onClose, onExplain, onOpenInCode }) {
  const [expanded, setExpanded] = useState(false);
  const visibleFiles = expanded ? detail.files : detail.files.slice(0, 5);

  return (
    <div key={detail.label} className="arch-panel-in">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Component</p>
          <h3 className="mt-1 text-lg font-extrabold text-slate-900">{detail.label}</h3>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X size={16} /></button>
      </div>
      <dl className="mt-4 space-y-3 text-sm">
        <DetailRow label="Type" value={cap(detail.type)} />
        {detail.role ? <DetailRow label="Purpose" value={detail.role} /> : null}
        {detail.dependsOn?.length ? <DetailRow label="Depends On" value={detail.dependsOn.join(", ")} /> : null}
        {detail.usedBy?.length ? <DetailRow label="Used By" value={detail.usedBy.join(", ")} /> : null}
        {detail.technologies.length ? <DetailRow label="Technologies" value={detail.technologies.join(", ")} /> : null}
        {detail.modules.length ? <DetailRow label="Modules" value={detail.modules.join(", ")} /> : null}
        {detail.files.length ? (
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">
              Files ({detail.files.length})
            </dt>
            <dd className="mt-1.5 space-y-1">
              {visibleFiles.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => onOpenInCode?.(f.path)}
                  title={f.path}
                  className="block w-full truncate text-left text-xs font-semibold text-slate-600 transition hover:text-blue-700"
                >
                  {f.name}
                </button>
              ))}
              {detail.files.length > 5 && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="mt-1 text-[11px] font-bold text-blue-700 hover:underline"
                >
                  {expanded ? "Show fewer files" : `Show all ${detail.files.length} files`}
                </button>
              )}
            </dd>
          </div>
        ) : null}
      </dl>
      {onExplain && (
        <button
          type="button"
          onClick={onExplain}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100"
        >
          <Sparkles size={14} />
          Explain this component
        </button>
      )}
    </div>
  );
}

/* ========================================================================
   DEPENDENCY VIEW — the investigation tool
   ======================================================================== */
const DEPTHS = [["1", "1 level"], ["2", "2 levels"], ["3", "3 levels"], ["all", "All"]];
const FILTERS = [["direct", "Direct"], ["all", "All"], ["circular", "Circular"]];
const LEVELS = [["module", "Module"], ["file", "File"], ["symbol", "Symbol"]];

function DependencyView({ architecture, repo, seed, onOpenInCode, onBackToSystem }) {
  const dv = architecture?.dependencyView;
  const [level, setLevel] = useState("file");
  const [filter, setFilter] = useState("direct");
  const [depth, setDepth] = useState("1");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [activeCycle, setActiveCycle] = useState(null);
  const [panel, setPanel] = useState("details"); // details | impact
  const [tracing, setTracing] = useState(false);
  const [instance, setInstance] = useState(null);
  const seedRef = useRef(null);

  const files = dv?.files || [];
  const modules = dv?.modules || [];
  const currentList = level === "module" ? modules : files;
  const byId = useMemo(() => new Map(currentList.map((n) => [n.id, n])), [currentList]);

  // Pick an actual analyzed file; no synthetic importance ranking is used.
  useEffect(() => {
    if (!dv || selectedId) return;
    const first = files[0]?.id || "";
    if (first) setSelectedId(first);
  }, [dv, files, selectedId]);

  // Handle a "View Dependencies" seed coming from System View.
  useEffect(() => {
    if (!dv || !seed || seedRef.current === seed.ts) return;
    seedRef.current = seed.ts;
    const target = seedToFileId(seed.node, dv);
    setLevel("file"); setFilter("direct"); setDepth("1"); setActiveCycle(null); setPanel("details");
    if (target.id) setSelectedId(target.id);
    if (target.search) setSearch(target.search);
  }, [seed, dv]);

  const selected = byId.get(selectedId) || null;

  // Adjacency maps for the active level.
  const adjacency = useMemo(() => {
    const dependsOn = new Map(currentList.map((n) => [n.id, n.dependsOn || []]));
    const usedBy = new Map(currentList.map((n) => [n.id, n.usedBy || []]));
    return { dependsOn, usedBy };
  }, [currentList]);

  const edgeList = level === "module" ? dv?.moduleEdges || [] : dv?.edges || [];
  const weight = useCallback((id) => byId.get(id)?.fanIn ?? 0, [byId]);

  // Build the focus graph based on filter / depth / level.
  const { graphNodes, graphEdges } = useMemo(() => {
    if (!selected && filter !== "circular") return { graphNodes: [], graphEdges: [], visibleIds: new Set() };

    // SYMBOL level: show the selected file and its declared symbols.
    if (level === "symbol") return buildSymbolGraph(selected);

    let ids = new Set();
    let positions = new Map();

    if (filter === "circular") {
      const cycles = activeCycle ? (dv.cycles || []).filter((c) => c.id === activeCycle) : dv.cycles || [];
      const cycleIds = new Set(cycles.flatMap((c) => c.nodeIds));
      ids = cycleIds;
      positions = ringLayout([...cycleIds]);
    } else {
      const effectiveDepth = filter === "direct" ? 1 : depth === "all" ? 999 : Number(depth);
      const layout = focusLayout(selectedId, adjacency, { depth: effectiveDepth, weight });
      ids = layout.idSet;
      positions = layout.positions;
    }

    const nodes = [...ids].map((id) => {
      const n = byId.get(id);
      if (!n) return null;
      const type = level === "module" ? "module" : roleType(n.role, n.layer);
      return {
        id, type: "flow", position: positions.get(id) || { x: 0, y: 0 },
        data: {
          label: n.name, nodeType: type, sub: n.role || (n.files ? `${n.files.length} files` : ""),
          emphasis: id === selectedId,
          tooltip: level === "module"
            ? `${n.fanOut} deps · ${n.fanIn} used-by`
            : `${n.fanOut} dependencies · ${n.fanIn} dependents`,
        },
      };
    }).filter(Boolean);

    const tracePath = tracing && selectedId ? computeTracePath(selectedId, adjacency, weight) : new Set();
    const edges = edgeList
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map((e) => {
        const touchesSelected = e.source === selectedId || e.target === selectedId;
        const onTrace = tracePath.has(e.source) && tracePath.has(e.target);
        const active = touchesSelected || onTrace;
        return {
          id: e.id, source: e.source, target: e.target,
          label: active ? e.relationship : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, color: active ? "#2563eb" : "#cbd5e1" },
          labelStyle: { fill: "#1e40af", fontSize: 10, fontWeight: 700 }, labelBgStyle: { fill: "#eff6ff", fillOpacity: 0.95 },
          animated: onTrace,
          style: { stroke: active ? "#2563eb" : "#cbd5e1", strokeWidth: active ? 2.4 : 1.3, opacity: active ? 1 : 0.7 },
        };
      });
    return { graphNodes: nodes, graphEdges: edges, visibleIds: ids };
  }, [selected, selectedId, filter, depth, level, adjacency, edgeList, byId, dv, activeCycle, weight, tracing]);

  if (!dv) return <EmptyState message="No dependency evidence is available for this branch." />;

  const health = dv.health || {};
  const searchResults = search.trim() ? runSearch(search, dv, architecture) : [];

  const chooseResult = (result) => {
    setSearch("");
    if (result.level) setLevel(result.level);
    setFilter("direct"); setDepth("1"); setActiveCycle(null); setPanel("details");
    setSelectedId(result.id);
  };

  return (
    <section className="space-y-4">
      {/* Dependency Health */}
      <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Dependency Health</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <StatTile label="Files analyzed" value={health.filesAnalyzed} />
          <StatTile label="Dependencies" value={health.dependencies} />
          <StatTile label="Modules" value={health.modules} />
          <StatTile label="Circular cycles" value={health.circularCycles} warn={health.circularCycles > 0} />
          <StatTile label="Unresolved imports" value={health.unresolvedImports} />
        </div>
      </div>

      <div className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
        {/* Controls */}
        <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            {/* Search */}
            <div className="relative w-full max-w-md">
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600">
                <Search size={15} className="text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search files, modules, symbols, routes…" className="w-full bg-transparent outline-none" aria-label="Search dependencies" />
              </label>
              {searchResults.length ? (
                <div className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                  {searchResults.map((r) => (
                    <button key={`${r.level}-${r.id}`} type="button" onClick={() => chooseResult(r)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-blue-50">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-500">{r.kind}</span>
                      <span className="min-w-0"><span className="block truncate font-semibold text-slate-700">{r.label}</span>{r.hint ? <span className="block truncate text-[11px] text-slate-400">{r.hint}</span> : null}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <button type="button" onClick={onBackToSystem} className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700">
              <ArrowLeft size={14} /> View in System
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map(([id, label]) => (
              <Pill key={id} active={filter === id} onClick={() => { setFilter(id); if (id !== "circular") setActiveCycle(null); }}>{label}</Pill>
            ))}
            <span className="mx-1 h-5 w-px bg-slate-200" />
            <LabeledSelect label="Level" value={level} onChange={(v) => { setLevel(v); setSelectedId(""); }} options={LEVELS} />
            <LabeledSelect label="Depth" value={depth} onChange={setDepth} options={DEPTHS} disabled={filter === "direct" || filter === "circular"} />
            <button type="button" onClick={() => setTracing((t) => !t)} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold ${tracing ? "bg-blue-700 text-white" : "border border-slate-200 text-slate-600 hover:bg-blue-50"}`}>
              <Play size={13} /> {tracing ? "Stop trace" : "Trace flow"}
            </button>
            <span className="ml-auto flex gap-1">
              <SmallButton label="Fit" onClick={() => instance?.fitView({ padding: 0.2 })} icon={Maximize2} />
              <SmallButton label="+" onClick={() => instance?.zoomIn()} icon={Plus} />
              <SmallButton label="−" onClick={() => instance?.zoomOut()} icon={Minus} />
              <SmallButton label="PDF" onClick={() => exportArchitectureVectorPdf(`${repo}-dependencies.pdf`, graphNodes, graphEdges, `${repo} - Dependency Graph`, { viewMode: "dependency", depBase: { nodes: files, edges: edgeList } })} icon={Download} />
              <SmallButton label="JSON" onClick={() => download(`${repo}-dependencies.json`, JSON.stringify(dv, null, 2), "application/json")} icon={Download} />
            </span>
          </div>
          {selected && filter !== "circular" && level !== "symbol" ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-slate-50 px-4 py-2.5 text-sm">
              <span className="font-bold text-slate-700">Selected: <span className="text-blue-700">{selected.name}</span></span>
              <Metric label="Depends on" value={selected.fanOut} />
              <Metric label="Used by" value={selected.fanIn} />
              <Metric label="Indirect dependencies" value={selected.indirectDependencies?.length ?? "Unavailable"} />
            </div>
          ) : null}
        </div>

        {/* Graph + right panel */}
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px]">
          <ArchitectureGraph
            graphNodes={graphNodes} graphEdges={graphEdges}
            onNodeClick={(node) => { setSelectedId(node.id); setPanel("details"); if (filter === "circular") setFilter("direct"); }}
            onInstance={setInstance}
            emptyMessage={filter === "circular" ? "No circular dependencies were detected." : "Select a node to explore its dependencies."}
            ariaLabel="Dependency graph" height="h-[420px] sm:h-[560px]"
          />
          <aside className="max-h-[420px] overflow-auto border-t border-slate-200 p-4 sm:max-h-[560px] sm:p-5 lg:border-l lg:border-t-0">
            {level === "symbol" ? (
              <SymbolPanel selected={selected} onOpenInCode={onOpenInCode} />
            ) : panel === "impact" && selected && level === "file" ? (
              <ChangeImpactPanel file={selected} architecture={architecture} onBack={() => setPanel("details")} />
            ) : selected ? (
              <DetailsPanel node={selected} level={level} onOpenInCode={onOpenInCode} onImpact={() => setPanel("impact")} onTrace={() => setTracing(true)} byId={byId} />
            ) : (
              <p className="text-sm leading-6 text-slate-500">Select a node in the graph or search above.</p>
            )}
          </aside>
        </div>
      </div>

      {/* Bottom analysis panels */}
      <div className="grid gap-4">
        <CyclesPanel cycles={dv.cycles} active={activeCycle} onSelect={(cycle) => { setFilter("circular"); setActiveCycle(cycle.id); setSelectedId(cycle.nodeIds[0] || ""); }} />
      </div>
    </section>
  );
}

/* ----------------------- Dependency helpers ----------------------- */
function seedToFileId(node, dv) {
  const type = node?.nodeType || node?.type;
  const files = dv.files || [];
  const pick = (subset) => subset[0]?.id;
  if (type === "backend") return { id: pick(files.filter((f) => f.layer === "backend")) || files[0]?.id };
  if (type === "frontend") return { id: pick(files.filter((f) => f.layer === "frontend")) };
  if (type === "routes") return { id: pick(files.filter((f) => /route/i.test(f.role))) };
  if (type === "model") return { id: pick(files.filter((f) => /model|schema|entit/i.test(f.role))), search: "" };
  return { id: files[0]?.id, search: node?.label || "" };
}

// Focus-centered layout: selected at y=0, dependencies below (+), dependents above (−).
function focusLayout(centerId, adjacency, { depth, weight, maxNodes = MAX_GRAPH_NODES }) {
  const rank = new Map([[centerId, 0]]);
  const order = [centerId];
  const expand = (startRankSign, map) => {
    let frontier = [centerId]; let level = 0;
    while (frontier.length && level < depth && order.length < maxNodes) {
      level += 1;
      const next = [];
      frontier.forEach((id) => {
        const neighbors = [...(map.get(id) || [])].sort((a, b) => (weight(b) - weight(a))).slice(0, MAX_ROW);
        neighbors.forEach((nid) => {
          if (!rank.has(nid) && order.length < maxNodes) { rank.set(nid, startRankSign * level); order.push(nid); next.push(nid); }
        });
      });
      frontier = next;
    }
  };
  expand(1, adjacency.dependsOn);   // downstream = depends on
  expand(-1, adjacency.usedBy);     // upstream = used by
  return { idSet: new Set(order), rank, positions: positionByRank(order, rank) };
}

function positionByRank(ids, rank) {
  const byRank = new Map();
  ids.forEach((id) => { const r = rank.get(id) || 0; if (!byRank.has(r)) byRank.set(r, []); byRank.get(r).push(id); });
  const positions = new Map();
  [...byRank.keys()].sort((a, b) => a - b).forEach((r) => {
    const row = byRank.get(r).slice(0, MAX_ROW);
    const width = (row.length - 1) * 230;
    row.forEach((id, i) => positions.set(id, { x: i * 230 - width / 2, y: r * 160 }));
  });
  return positions;
}

function rankLayoutFromRoots(rootIds, adjacency, weight, includeIds) {
  const ids = includeIds ? [...includeIds] : [...rootIds];
  const rank = new Map();
  ids.forEach((id) => rank.set(id, rootIds.includes(id) ? 0 : -1));
  return positionByRank(ids, rank);
}

function ringLayout(ids) {
  const positions = new Map();
  const n = ids.length || 1;
  const radius = Math.max(150, n * 45);
  ids.forEach((id, i) => {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    positions.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  });
  return positions;
}

function buildSymbolGraph(selected) {
  if (!selected || !(selected.symbols || []).length) return { graphNodes: [], graphEdges: [], visibleIds: new Set() };
  const centerId = selected.id;
  const nodes = [{ id: centerId, type: "flow", position: { x: 0, y: 0 }, data: { label: selected.name, nodeType: "file", sub: selected.role, emphasis: true, tooltip: `${selected.symbols.length} symbols` } }];
  const edges = [];
  const row = selected.symbols.slice(0, MAX_ROW * 2);
  const width = (Math.min(row.length, MAX_ROW) - 1) * 200;
  row.forEach((sym, i) => {
    const id = `sym-${centerId}-${cleanId(sym.name)}-${i}`;
    const col = i % MAX_ROW;
    const r = Math.floor(i / MAX_ROW) + 1;
    nodes.push({ id, type: "flow", position: { x: col * 200 - width / 2, y: r * 150 }, data: { label: sym.name, nodeType: "symbol", sub: sym.kind } });
    edges.push({ id: `edge-${id}`, source: centerId, target: id, label: "declares", markerEnd: { type: MarkerType.ArrowClosed, color: "#94a3b8" }, style: { stroke: "#94a3b8", strokeWidth: 1.3 }, labelStyle: { fill: "#475569", fontSize: 9, fontWeight: 700 } });
  });
  return { graphNodes: nodes, graphEdges: edges, visibleIds: new Set(nodes.map((n) => n.id)) };
}

// Ordered trace: highest-weight ancestor chain → selected → highest-weight descendant chain.
function computeTracePath(centerId, adjacency, weight) {
  const path = new Set([centerId]);
  const walk = (start, map) => {
    let current = start; const guard = new Set([start]);
    for (let i = 0; i < 6; i += 1) {
      const nexts = (map.get(current) || []).filter((id) => !guard.has(id)).sort((a, b) => weight(b) - weight(a));
      if (!nexts.length) break;
      current = nexts[0]; guard.add(current); path.add(current);
    }
  };
  walk(centerId, adjacency.usedBy);
  walk(centerId, adjacency.dependsOn);
  return path;
}

function runSearch(term, dv, architecture) {
  const q = term.trim().toLowerCase();
  const results = [];
  (dv.files || []).forEach((f) => {
    const symbolHit = (f.symbols || []).find((s) => s.name.toLowerCase().includes(q));
    if (f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q) || (f.role || "").toLowerCase().includes(q) || symbolHit) {
      results.push({ id: f.id, level: "file", kind: "file", label: f.name, hint: symbolHit ? `symbol: ${symbolHit.name}` : f.path });
    }
  });
  (dv.modules || []).forEach((m) => {
    if (m.name.toLowerCase().includes(q) || m.path.toLowerCase().includes(q)) results.push({ id: m.id, level: "module", kind: "module", label: m.name, hint: m.path });
  });
  (architecture.routes || []).forEach((r) => {
    if (`${r.method} ${r.path}`.toLowerCase().includes(q)) {
      const file = (dv.files || []).find((f) => f.path === r.handler);
      if (file) results.push({ id: file.id, level: "file", kind: "route", label: `${r.method} ${r.path}`, hint: file.name });
    }
  });
  return results.slice(0, 8);
}

/* ----------------------- Dependency panels ----------------------- */
function DetailsPanel({ node, level, onOpenInCode, onImpact, onTrace, byId }) {
  const name = (id) => byId.get(id)?.name || id.replace(/^file-|^module-/, "");
  const isFile = level === "file";
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">{isFile ? "File" : "Module"}</p>
          <h3 className="mt-1 truncate text-base font-extrabold text-slate-900" title={node.name}>{node.name}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{node.language ? `${node.language} · ` : ""}{node.role || `${node.files?.length || 0} files`}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <MiniStat label="Dependencies" value={node.fanOut} />
        <MiniStat label="Dependents" value={node.fanIn} />
        {isFile ? <MiniStat label="Indirect deps" value={node.indirectDependencies?.length ?? "Unavailable"} /> : <MiniStat label="Files" value={node.files?.length} />}
        <MiniStat label="Indirect impact" value={node.indirectDependents ?? "Unavailable"} />
      </div>

      {node.path ? <p className="mt-4 break-all rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">{node.path}</p> : null}

      <DependencyList title="Depends on" ids={node.dependsOn} name={name} empty="No internal dependencies detected." />
      <DependencyList title="Used by" ids={node.usedBy} name={name} empty="Nothing depends on this — safe to change in isolation." />

      {isFile ? (
        <div className="mt-5 flex flex-wrap gap-2">
          {node.path && /\.[a-z0-9]+$/i.test(node.path) ? (
            <button type="button" onClick={() => onOpenInCode?.(node.path)} className="inline-flex items-center gap-2 rounded-xl bg-[#10284B] px-3 py-2 text-sm font-bold text-white hover:bg-blue-700"><FileCode2 size={14} /> Open in Code</button>
          ) : null}
          <button type="button" onClick={onTrace} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-blue-50"><Play size={14} /> Trace Flow</button>
          <button type="button" onClick={onImpact} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-blue-50"><Crosshair size={14} /> Change Impact</button>
        </div>
      ) : (
        node.files?.length ? (
          <div className="mt-5">
            <p className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">Member files</p>
            <div className="mt-1 space-y-1">
              {node.files.slice(0, 8).map((p) => (
                <button key={p} type="button" onClick={() => onOpenInCode?.(p)} className="block w-full truncate text-left text-xs font-semibold text-blue-700 hover:underline" title={p}>{p.split("/").pop()}</button>
              ))}
            </div>
          </div>
        ) : null
      )}
    </div>
  );
}

function DependencyList({ title, ids = [], name, empty }) {
  return (
    <div className="mt-4">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">{title === "Used by" ? "↑" : "↓"} {title} <span className="text-slate-300">({ids.length})</span></p>
      {ids.length ? (
        <div className="mt-1.5 space-y-1">
          {ids.slice(0, 8).map((id) => <p key={id} className="truncate rounded-md bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-600">{name(id)}</p>)}
          {ids.length > 8 ? <p className="text-[11px] text-slate-400">+{ids.length - 8} more</p> : null}
        </div>
      ) : (
        <p className="mt-1 text-[11px] leading-5 text-slate-400">{empty}</p>
      )}
    </div>
  );
}

function ChangeImpactPanel({ file, architecture, onBack }) {
  const impact = architecture?.impact?.[file.id] || {};
  const names = new Map((architecture?.dependencyView?.files || []).map((item) => [item.id, item.path]));
  const affected = [...new Set([...(impact.directDependents || []), ...(impact.indirectDependents || [])])].map((id) => names.get(id)).filter(Boolean);
  return (
    <div>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:underline"><ArrowLeft size={13} /> Back to details</button>
      <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Change Impact</p>
      <h3 className="mt-1 truncate text-base font-extrabold text-slate-900" title={file.name}>{file.name}</h3>
      <div className="mt-3 flex items-center gap-2">
        <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800">Verified import paths only</span>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <MiniStat label="Direct dependents" value={file.directDependents} />
        <MiniStat label="Indirect dependents" value={file.indirectDependents} />
        <MiniStat label="Change-impact files" value={affected.length} />
        <MiniStat label="Fan-out" value={file.fanOut} />
      </div>
      {affected.length ? (
        <div className="mt-4">
          <p className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">Files that import this file</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {affected.slice(0, 12).map((item) => <span key={item} className="rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{item}</span>)}
          </div>
        </div>
      ) : null}
      {(impact.affectedRoutes || []).length ? (
        <div className="mt-4">
          <p className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">Affected routes</p>
          <div className="mt-1.5 space-y-1">{impact.affectedRoutes.slice(0, 6).map((r) => <p key={r} className="truncate rounded-md bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-600">{r}</p>)}</div>
        </div>
      ) : null}
      <p className="mt-4 text-[11px] leading-5 text-slate-400">Estimated from resolved import evidence. These components could be <span className="font-semibold">potentially affected</span> — not guaranteed to break.</p>
    </div>
  );
}

function SymbolPanel({ selected, onOpenInCode }) {
  if (!selected) return <p className="text-sm leading-6 text-slate-500">Select a file to see its detected symbols.</p>;
  const symbols = selected.symbols || [];
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Symbols</p>
      <h3 className="mt-1 truncate text-base font-extrabold text-slate-900">{selected.name}</h3>
      <p className="mt-0.5 text-xs text-slate-500">{symbols.length} detected declaration{symbols.length === 1 ? "" : "s"}</p>
      {symbols.length ? (
        <div className="mt-3 space-y-1.5">
          {symbols.map((s) => (
            <div key={s.name} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
              <span className="truncate text-xs font-semibold text-slate-700">{s.name}</span>
              <span className="ml-2 shrink-0 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-400">{s.kind}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-[11px] leading-5 text-slate-400">No top-level functions or classes were reliably detected in this file. Symbol detection is best-effort.</p>
      )}
      {selected.path && /\.[a-z0-9]+$/i.test(selected.path) ? (
        <button type="button" onClick={() => onOpenInCode?.(selected.path)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#10284B] px-3 py-2 text-sm font-bold text-white hover:bg-blue-700"><FileCode2 size={14} /> Open in Code</button>
      ) : null}
    </div>
  );
}

function CyclesPanel({ cycles = [], active, onSelect }) {
  return (
    <section className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.16em] text-blue-700"><AlertTriangle size={14} /> Circular dependencies</p>
      {cycles.length ? (
        <div className="mt-4 space-y-2">
          {cycles.map((cycle) => (
            <button key={cycle.id} type="button" onClick={() => onSelect(cycle)} className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition ${active === cycle.id ? "border-blue-300 bg-blue-50" : "border-slate-200 hover:bg-slate-50"}`}>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-slate-700">{cycle.files.join(" → ")} → {cycle.files[0]}</span>
                <span className="text-[11px] text-slate-400">Cycle size {cycle.size}</span>
              </span>
              <span className="shrink-0 text-xs font-bold text-blue-700">Verified</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><CheckCircle2 size={16} className="text-blue-600" /> No circular dependencies detected.</p>
      )}
    </section>
  );
}

function HighImpactPanel({ items = [], onSelect }) {
  return (
    <section className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.16em] text-blue-700"><Zap size={14} /> High-impact modules</p>
      {items.length ? (
        <div className="mt-4 space-y-2">
          {items.map((item, index) => (
            <button key={item.id} type="button" onClick={() => onSelect(item)} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left transition hover:border-blue-200 hover:bg-blue-50">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-extrabold text-blue-700">{index + 1}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-slate-700">{item.name}</span><span className="text-[11px] text-slate-400">{item.dependents} dependents</span></span>
              <CircleDot size={14} className="shrink-0 text-slate-300" />
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-500">No central high-impact modules were detected.</p>
      )}
    </section>
  );
}

/* ------------------------------ Small UI ------------------------------ */
const cap = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : v);
function DetailRow({ label, value }) {
  return value !== undefined && value !== null && value !== "" ? (
    <div><dt className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">{label}</dt><dd className="mt-1 break-words text-xs leading-5 text-slate-600">{value}</dd></div>
  ) : null;
}
function StatTile({ label, value, warn }) {
  return (
    <div className={`rounded-xl border p-3 ${warn ? "border-blue-200 bg-blue-50/50" : "border-slate-100 bg-slate-50"}`}>
      <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-extrabold text-slate-900">{value ?? "—"}</p>
    </div>
  );
}
function MiniStat({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
      <p className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm font-extrabold text-slate-800">{value ?? "—"}</p>
    </div>
  );
}
function Metric({ label, value }) {
  return <span className="text-slate-500">{label}: <span className="font-bold text-slate-800">{value ?? "—"}</span></span>;
}
function Pill({ active, onClick, children }) {
  return <button type="button" onClick={onClick} className={`rounded-lg px-3 py-2 text-xs font-bold transition ${active ? "bg-blue-700 text-white" : "border border-slate-200 text-slate-600 hover:bg-blue-50"}`}>{children}</button>;
}
function LabeledSelect({ label, value, onChange, options, disabled }) {
  return (
    <label className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold ${disabled ? "opacity-40" : "text-slate-600"}`}>
      <span className="text-slate-400">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="cursor-pointer bg-transparent outline-none disabled:cursor-not-allowed">
        {options.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
      </select>
    </label>
  );
}
function SmallButton({ label, onClick, icon: Icon }) {
  return <button type="button" aria-label={label} onClick={onClick} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-bold text-slate-600 hover:bg-blue-50 hover:text-blue-700"><Icon size={13} />{label}</button>;
}
function EmptyState({ message }) {
  return (
    <div className="mt-2 rounded-[24px] border border-slate-200 bg-white p-10 text-center shadow-sm">
      <Sparkles className="mx-auto text-blue-700" size={26} />
      <h3 className="mt-3 text-base font-extrabold text-slate-900">No dependency evidence</h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{message}</p>
    </div>
  );
}
/* ========================================================================
   SKELETON GRAPH LOADER — clean, modern placeholder diagram with subtle pulse
   ======================================================================== */
function SkeletonGraph({ height = "h-[420px] sm:h-[560px]" }) {
  return (
    <div className={`relative ${height} min-w-0 overflow-hidden bg-slate-50 flex items-center justify-center p-6 select-none`}>
      {/* Background grid dots matching ReactFlow */}
      <div
        className="absolute inset-0 opacity-40 pointer-events-none"
        style={{
          backgroundImage: "radial-gradient(#93c5fd 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      />

      {/* SVG Connecting lines between placeholder nodes */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="skel-line-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#cbd5e1" stopOpacity="0.4" />
            <stop offset="50%" stopColor="#93c5fd" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#cbd5e1" stopOpacity="0.4" />
          </linearGradient>
        </defs>
        {/* Curved connecting line: Client to API */}
        <path
          d="M 280 180 C 350 180, 370 270, 440 270"
          stroke="url(#skel-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          fill="none"
          className="animate-pulse"
        />
        {/* Curved connecting line: API to Service */}
        <path
          d="M 620 270 C 690 270, 710 270, 780 270"
          stroke="url(#skel-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          fill="none"
          className="animate-pulse"
        />
        {/* Curved connecting line: Service to Database */}
        <path
          d="M 880 300 C 880 370, 790 410, 700 410"
          stroke="url(#skel-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          fill="none"
          className="animate-pulse"
        />
        {/* Curved connecting line: API to Database */}
        <path
          d="M 530 300 C 530 370, 600 410, 680 410"
          stroke="url(#skel-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          fill="none"
          className="animate-pulse"
        />
      </svg>

      {/* Placeholder nodes placed in system layout */}
      <div className="relative w-full max-w-4xl h-full flex flex-col justify-between py-6">
        {/* Top layer (Client / Entry) */}
        <div className="flex justify-start pl-8 sm:pl-16">
          <SkeletonNode width="w-[188px]" iconColor="bg-blue-200" titleWidth="w-24" />
        </div>

        {/* Middle layer (API & Backend / Services) */}
        <div className="flex justify-center gap-12 sm:gap-24">
          <SkeletonNode width="w-[188px]" iconColor="bg-indigo-200" titleWidth="w-28" />
          <SkeletonNode width="w-[188px]" iconColor="bg-purple-200" titleWidth="w-20" />
        </div>

        {/* Bottom layer (Database & Models) */}
        <div className="flex justify-center">
          <SkeletonNode width="w-[188px]" iconColor="bg-sky-200" titleWidth="w-32" />
        </div>
      </div>
    </div>
  );
}

function SkeletonNode({ width = "w-[188px]", iconColor = "bg-slate-200", titleWidth = "w-24" }) {
  return (
    <div className={`${width} rounded-xl border border-slate-200/80 bg-white/95 px-3 py-2.5 shadow-sm backdrop-blur-xs`}>
      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 h-4 w-4 shrink-0 rounded-md ${iconColor} animate-pulse`} />
        <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
          <div className={`h-3 ${titleWidth} rounded bg-slate-200 animate-pulse`} />
          <div className="h-2 w-16 rounded bg-slate-100 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

function SkeletonPanel({ repo, owner, branch, branches, onBranchChange }) {
  return (
    <section className="mt-6 space-y-4 transition-opacity duration-300">
      {/* Stable Header Skeleton */}
      <header className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">Architecture</p>
            <h2 className="mt-1 text-2xl font-extrabold text-slate-950">{repo}</h2>
            <p className="mt-1 text-sm text-slate-500">Architecture analysis for {owner}/{repo}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <div className="h-6 w-20 rounded-full bg-blue-50/80 border border-blue-100 animate-pulse" />
              <div className="h-6 w-24 rounded-full bg-blue-50/80 border border-blue-100 animate-pulse" />
              <div className="h-6 w-16 rounded-full bg-blue-50/80 border border-blue-100 animate-pulse" />
            </div>
            <div className="mt-3.5 h-3 w-48 rounded bg-slate-100 animate-pulse" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
              <GitBranch size={15} className="text-blue-700" />
              <select aria-label="Architecture branch" value={branch} onChange={onBranchChange} className="max-w-36 cursor-pointer bg-transparent outline-none">
                {branches.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            <button type="button" disabled className="inline-flex items-center gap-2 rounded-xl bg-slate-200 px-3 py-2 text-sm font-bold text-slate-400 cursor-not-allowed">
              <RefreshCw size={15} />Re-analyze
            </button>
          </div>
        </div>
      </header>

      {/* Stable Canvas Shell containing Skeleton Diagram */}
      <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">System View</p>
            <p className="mt-1 text-sm text-slate-500">The major parts of this repository and how a request flows through them.</p>
          </div>
          <div className="h-8 w-28 rounded-xl bg-slate-100 animate-pulse" />
        </div>
        <SkeletonGraph />
      </section>
    </section>
  );
}
function Failure({ title = "Architecture analysis failed", message, retry }) {
  return (
    <div className="mt-6 rounded-[24px] border border-slate-200 bg-white p-7 text-center shadow-sm">
      <AlertTriangle className="mx-auto text-blue-700" size={28} />
      <h2 className="mt-3 text-xl font-extrabold text-slate-900">{title}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">{message}</p>
      <button type="button" onClick={retry} className="mt-5 rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800">Try again</button>
    </div>
  );
}
