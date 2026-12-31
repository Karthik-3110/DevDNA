import "@xyflow/react/dist/style.css";
import { Background, Handle, MarkerType, MiniMap, Position, ReactFlow, useEdgesState, useNodesInitialized, useNodesState, useReactFlow } from "@xyflow/react";
import {useAuth} from "./Auth";
import {useParams} from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, CircleDot, Crosshair, Database, Download, FileCode2,
  GitBranch, Globe2, LayoutDashboard, Layers, Loader2, Maximize2, Minus, Network, Play, Plus, RefreshCw,
  RotateCcw, Search, ServerCog, ShieldCheck, Sparkles, X, Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {report} from "../lib/githubApi";
import { fetchRepositoryArchitecture, streamChatMessage } from "../lib/githubApi";
import { getProfileErrorMessage } from "../lib/profileErrors";

/* =========================================================================
   DevDNA Architecture — evidence-backed System View.
   ========================================================================= */

const MAX_GRAPH_NODES = 60;
import {graphLayout} from "../lib/graphLayout";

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
          <p className="line-clamp-2 break-words text-xs font-extrabold leading-4 text-slate-800">{data.label}</p>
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
function useExportGraph(){
 const {owner,repo}=useParams();
 const {isRegistered,prompt}=useAuth();
 return async (_filename,nodes,edges,title,options)=>{
   if(!isRegistered)return prompt("report");
   return report(owner,repo,"architecture",{nodes,edges,title,options});
 }
}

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
  const [revision,reload]=useState(0)
  const regenerate=()=>reload(n=>n+1)
  useEffect(()=>{
    if(!branch){setLoading(false);setError("Select a branch to analyze.");return}
    let timer,live=true
    setError("")
    setLoading(true)
    async function load(attempt=0){
      timer=null
      try{
        const result=await fetchRepositoryArchitecture(owner,repo,branch,{force:revision>0||attempt>0})
        if(!live)return
        if(result?.syncing){
          if(attempt>=8)throw new Error("The source snapshot is still being prepared. Try again shortly.")
          timer=setTimeout(()=>load(attempt+1),Math.min(3000+attempt*1000,8000))
          return
        }
        setArchitecture(result)
      }catch(reason){
        if(live)setError(getProfileErrorMessage(reason,"Unable to determine the repository architecture."))
      }finally{if(live&&!timer)setLoading(false)}
    }
    load()
    return ()=>{live=false;clearTimeout(timer)}
  },[owner,repo,branch,revision])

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
        {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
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
            {architecture?.limits ? ` · ${architecture.limits.analyzed} files analyzed${architecture.partial || architecture.truncated ? " · Partial analysis" : ""}` : ""}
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
  const [selections,select]=useState({});
  const selected=selections[viewMode];
  const setSelected=value=>select(prev=>({...prev,[viewMode]:value}));
  const [instance, setInstance] = useState(null);
  const [showDependencies, setShowDependencies] = useState(true);
  const [showRuntime, setShowRuntime] = useState(true);
  const [depKindFilter, setDepKindFilter] = useState("all");
  const [dependencyScope, setDependencyScope] = useState("all");
  const [expandedFolders, setExpandedFolders] = useState(() => new Set());
  const [fileSearch, setFileSearch] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiError, setAiError] = useState("");
  const base = architecture?.views?.system || { nodes: [], edges: [], emptyState: "" };
  const depBase = architecture?.views?.dependency || { nodes: [], edges: [], emptyState: "" };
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
      for (const [folder,list] of [...folderMap].sort(([a],[b])=>Number(activeFolders.has(b))-Number(activeFolders.has(a)))) {
        if (activeFolders.has(folder)) {
          if(searchLower)list.sort((a,b)=>Number(b.path.toLowerCase().includes(searchLower))-Number(a.path.toLowerCase().includes(searchLower)))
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

    const rawNodes = [...base.nodes];
    const seenEdges = new Set();
    const combinedRaw=base.edges;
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
      direction: "TB",
      semanticLayers: viewMode === "system",
    });
    const nodes = positioned.map((n) => ({
      id: n.id, type: "flow", position: n.position,
      data: {
        ...n,
        label: n.label,
        nodeType: n.type,
        sub: n.role,
        emphasis: selected?.id === n.id || highlightedNodeIds.has(n.id),
        direction: n.direction,
        tooltip: n.confidence === "inferred" ? "Inferred" : "Detected",
      },
    }));
    const edges = rawEdges.map((e) => {
      const runtime = isRuntimeFlowEdge(e);
      const connected = !selected || e.source === selected.id || e.target === selected.id;
      const strokeColor = runtime ? "#2563eb" : "#475569";
      const countSuffix = !runtime && e.importCount > 1 ? ` (${e.importCount})` : "";
      const label = `${e.relationship || "imports"}${countSuffix}`;
      const showLabel = Boolean(selected && connected);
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
  }, [viewMode, depBase, depKindFilter, dependencyScope, expandedFolders, fileSearch, base, selected, showDependencies, showRuntime, highlightedNodeIds]);

  const emptyMessage=viewMode==='dependency'?depBase.emptyState:base.emptyState;
  const detail = useMemo(() => (selected ? systemNodeDetail(selected, architecture, base.edges) : null), [selected, architecture, base.edges]);

  const exportArchitectureVectorPdf=useExportGraph();
  const {isRegistered,prompt}=useAuth();
  const explainWithAI = useCallback(async (customQuestion = "") => {
    if (!owner || !repo) return;
    if(!isRegistered)return prompt("chat");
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
  }, [owner, repo, branch, selected, base.nodes,isRegistered,prompt]);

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
          <p className="text-xs font-bold uppercase tracking-[.16em] text-blue-700">{viewMode === "system" ? "System Overview" : "Dependency View"}</p>
          <p className="mt-1 text-sm text-slate-500">Imports are resolved from source. Groups and runtime connections are inferred.</p>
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
          <SmallButton label="Explain" onClick={() => { explainWithAI(); }} icon={Sparkles} />
          <SmallButton label="Reset" onClick={resetView} icon={RotateCcw} />
          <SmallButton label="Fit" onClick={() => instance?.fitView({ padding: 0.2, duration: 250, minZoom: 0.15, maxZoom: 1.1 })} icon={Maximize2} />
          <SmallButton label="PDF" onClick={() => {
            exportArchitectureVectorPdf(`${repo}-${viewMode}.pdf`, graphNodes, graphEdges, `${repo} - Architecture`, { viewMode, depBase })
              .catch((reason) => window.alert(reason?.message || "Unable to export this architecture diagram."));
          }} icon={Download} />
        </div>
      </div>
      {/* Architecture Views Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-3" role="tablist" aria-label="Architecture views">
          {[
            { id: "system", label: "System Overview" },
            { id: "dependency", label: "Dependency View" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={viewMode === tab.id}
              onClick={() => { setViewMode(tab.id);setAiOpen(false); }}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${
                viewMode === tab.id
                  ? "bg-[#08152F] text-white shadow-xs"
                  : "text-slate-600 hover:bg-white hover:text-[#2563EB]"
              }`}
            >
              {tab.id==="system"?<Layers size={15}/>:<GitBranch size={15}/>}{tab.label}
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

          {aiOpen ? (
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
function DetailRow({ label, value }) {
  return value !== undefined && value !== null && value !== "" ? (
    <div><dt className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">{label}</dt><dd className="mt-1 break-words text-xs leading-5 text-slate-600">{value}</dd></div>
  ) : null;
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
        <p role="status" className="px-5 pt-4 text-sm text-slate-600">Analyzing project structure…</p><SkeletonGraph />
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
const cap = (v) => v ? v.charAt(0).toUpperCase()+v.slice(1) : v;
