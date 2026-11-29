import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  FolderTree,
  GitBranch,
  Layers,
  Loader2,
  Network,
  Package,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { fetchRepositoryArchitecture } from "../lib/githubApi";
import { generateAnalysisPdfReport } from "../lib/analysisPdfReport";

/* =========================================================================
   ANALYSIS HELPERS — extract evidence-based signals strictly from repo data
   ========================================================================= */

function extractReadmeOverview(content) {
  if (!content) return "";
  const lines = content.split(/\r?\n/);
  const cleanLines = [];
  let foundIntro = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Skip empty lines, HTML comments, badges, and top-level headings
    if (!line || line.startsWith("<!--") || line.startsWith("[![") || line.startsWith("<") || line.startsWith("# ")) {
      continue;
    }
    // If it's a sub-heading like ## Overview / ## About
    if (/^##+\s*(overview|about|introduction|description)/i.test(line)) {
      foundIntro = true;
      continue;
    }
    // If we hit another major section after intro, break
    if (foundIntro && /^##+\s+/.test(line)) {
      break;
    }
    // Collect the paragraph
    if (/^[A-Za-z0-9]/.test(line) && !line.startsWith("-") && !line.startsWith("*")) {
      cleanLines.push(line);
      if (cleanLines.length >= 3 && !foundIntro) break;
    }
  }

  return cleanLines.join(" ");
}

function extractReadmeFeatures(content) {
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  const features = [];
  let inFeatures = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^##+\s*(features|key features|highlights|capabilities|what it does|functions|core features)/i.test(line)) {
      inFeatures = true;
      continue;
    }
    if (inFeatures) {
      if (/^##+\s+/.test(line)) {
        break; // Reached next major section
      }
      if (/^[-*]\s+|\d+\.\s+/.test(line)) {
        const text = line.replace(/^[-*]\s+|\d+\.\s+/, "").replace(/[*_`]/g, "").trim();
        if (text && text.length > 3) {
          features.push(text);
          if (features.length >= 8) break;
        }
      }
    }
  }

  return features;
}

function extractReadmeSetup(content) {
  if (!content) return { instructions: [], codeBlocks: [] };
  const lines = content.split(/\r?\n/);
  const instructions = [];
  const codeBlocks = [];
  let inSetup = false;
  let inCode = false;
  let currentCode = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^##+\s*(installation|getting started|setup|prerequisites|quick start|how to run|running locally|usage)/i.test(trimmed)) {
      inSetup = true;
      continue;
    }

    if (inSetup) {
      if (!inCode && /^##\s+[A-Za-z]/.test(trimmed) && !/install|setup|start|run|config/i.test(trimmed)) {
        break;
      }

      if (trimmed.startsWith("```")) {
        if (inCode) {
          codeBlocks.push(currentCode.join("\n"));
          currentCode = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }

      if (inCode) {
        currentCode.push(line);
      } else if (/^[-*]\s+|\d+\.\s+/.test(trimmed)) {
        const clean = trimmed.replace(/^[-*]\s+|\d+\.\s+/, "").replace(/[*_]/g, "").trim();
        if (clean) instructions.push(clean);
      }
    }
  }

  return { instructions: instructions.slice(0, 6), codeBlocks: codeBlocks.slice(0, 3) };
}

/* =========================================================================
   ANALYSIS PANEL COMPONENT
   ========================================================================= */

export default function AnalysisPanel({
  owner,
  repo,
  branch,
  repository,
  readme,
  directoryEntries,
  onViewArchitecture,
  onViewCode,
}) {
  const [architecture, setArchitecture] = useState(null);
  const [archLoading, setArchLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    let live = true;
    if (!owner || !repo || !branch) {
      setArchLoading(false);
      return;
    }
    setArchLoading(true);
    fetchRepositoryArchitecture(owner, repo, branch)
      .then((data) => {
        if (live) setArchitecture(data);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setArchLoading(false);
      });
    return () => {
      live = false;
    };
  }, [owner, repo, branch]);

  const readmeContent = readme?.content || "";

  // 1. Project Overview & Purpose
  const overview = useMemo(() => {
    const fromReadme = extractReadmeOverview(readmeContent);
    const repoDesc = repository?.description || "";
    return fromReadme || repoDesc || "";
  }, [readmeContent, repository?.description]);

  // 2. Main Features
  const features = useMemo(() => {
    return extractReadmeFeatures(readmeContent);
  }, [readmeContent]);

  // 3. Technologies
  const technologies = useMemo(() => {
    const list = [];
    if (repository?.language) {
      list.push({ name: repository.language, role: "Primary Language", confirmed: true });
    }
    (architecture?.technologies || []).forEach((tech) => {
      if (!list.some((item) => item.name.toLowerCase() === tech.toLowerCase())) {
        list.push({ name: tech, role: "Detected Technology", confirmed: true });
      }
    });
    return list;
  }, [repository?.language, architecture?.technologies]);

  const evidence = useMemo(() => {
    return architecture?.technologyEvidence || [];
  }, [architecture?.technologyEvidence]);

  // 4. Dependencies
  const dependencies = useMemo(() => {
    const dv = architecture?.dependencyView;
    const pkgs = dv?.packages || [];
    if (pkgs.length) {
      return pkgs.map((p) => (typeof p === "string" ? { name: p } : p));
    }

    // Fallback: extract imported module roots from analyzed files
    const importedRoots = new Set();
    (dv?.files || []).forEach((file) => {
      (file.imports || []).forEach((imp) => {
        const target = imp.source || imp;
        if (typeof target === "string" && !target.startsWith(".") && !target.startsWith("/")) {
          const root = target.startsWith("@")
            ? target.split("/").slice(0, 2).join("/")
            : target.split("/")[0];
          importedRoots.add(root);
        }
      });
    });

    return Array.from(importedRoots)
      .slice(0, 25)
      .map((name) => ({ name }));
  }, [architecture?.dependencyView]);

  // 5. Project Structure & Key Files
  const rootEntries = useMemo(() => {
    return directoryEntries?.[""] || [];
  }, [directoryEntries]);

  const keyFiles = useMemo(() => {
    const dv = architecture?.dependencyView?.files || [];
    const important = [];

    // Check entry points from system view
    (architecture?.views?.system?.nodes || []).forEach((node) => {
      (node.files || []).forEach((filePath) => {
        if (!important.some((item) => item.path === filePath)) {
          important.push({
            name: filePath.split("/").pop(),
            path: filePath,
            role: node.role || node.type || "Component",
          });
        }
      });
    });

    // Check configuration and manifest files in root
    rootEntries.forEach((entry) => {
      const name = entry.name;
      if (
        /package\.json|tsconfig.*\.json|vite\.config|dockerfile|docker-compose|requirements\.txt|cargo\.toml|go\.mod|\.env\.example/i.test(
          name
        )
      ) {
        if (!important.some((item) => item.path === name)) {
          important.push({
            name,
            path: name,
            role: "Configuration / Manifest",
          });
        }
      }
    });

    return important.slice(0, 12);
  }, [architecture, rootEntries]);

  // 6. Architecture Overview
  const archSummary = architecture?.summary || "";
  const systemNodes = architecture?.views?.system?.nodes || [];

  // 7. Setup & Installation
  const setup = useMemo(() => {
    return extractReadmeSetup(readmeContent);
  }, [readmeContent]);

  // 8. Important Observations
  const observations = useMemo(() => {
    const list = [];
    const files = architecture?.dependencyView?.files || [];
    const cycles = architecture?.circularDependencies || [];

    // Modularity & Cycles
    if (cycles.length > 0) {
      list.push({
        type: "warning",
        title: "Circular Dependencies Detected",
        description: `Found ${cycles.length} circular dependency cycle${cycles.length === 1 ? "" : "s"} among modules. Decoupling these can improve maintainability and testability.`,
      });
    } else if (files.length > 0) {
      list.push({
        type: "positive",
        title: "Clean Directional Dependency Flow",
        description: "No circular dependency cycles detected among the analyzed modules.",
      });
    }

    // Testing
    const hasTests =
      rootEntries.some((e) => /test|tests|spec|__tests__/i.test(e.name)) ||
      files.some((f) => /test|spec/i.test(f.path));
    if (hasTests) {
      list.push({
        type: "positive",
        title: "Automated Test Suite Present",
        description: "Found test directories or test files in the codebase, indicating automated quality assurance.",
      });
    } else {
      list.push({
        type: "neutral",
        title: "No Explicit Test Directory Found",
        description: "No dedicated test/ or __tests__/ directory detected in root files. Consider adding automated unit or integration tests.",
      });
    }

    // Environment & Configuration
    const hasEnvExample = rootEntries.some((e) => /\.env\.example|\.env\.sample/i.test(e.name));
    if (hasEnvExample) {
      list.push({
        type: "positive",
        title: "Environment Template Available",
        description: "Found .env.example template to help onboard new developers with required environment variables.",
      });
    }

    // Docker & Containerization
    const hasDocker = rootEntries.some((e) => /dockerfile|docker-compose/i.test(e.name));
    if (hasDocker) {
      list.push({
        type: "positive",
        title: "Containerization Configured",
        description: "Dockerfile or docker-compose detected, facilitating reproducible deployments and local development.",
      });
    }

    // Documentation Quality
    if (readmeContent && readmeContent.length > 1000) {
      list.push({
        type: "positive",
        title: "Comprehensive Documentation",
        description: "The repository contains a detailed README covering project documentation.",
      });
    } else if (!readmeContent) {
      list.push({
        type: "neutral",
        title: "Missing README Documentation",
        description: "No README file was found. Adding project overview and setup steps will significantly improve usability.",
      });
    }

    return list;
  }, [architecture, rootEntries, readmeContent]);

  const handleDownloadPdf = async () => {
    if (exportingPdf) return;
    setExportError("");
    setExportingPdf(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      generateAnalysisPdfReport({
        owner,
        repo,
        branch,
        repository,
        architecture,
        overview,
        features,
        technologies,
        evidence,
        dependencies,
        keyFiles,
        rootEntries,
        setup,
        observations,
      });
    } catch (err) {
      setExportError(err?.message || "Failed to generate PDF report.");
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="mt-6 space-y-6">
      {/* Header Banner */}
      <div className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:border-blue-200 hover:shadow-[0_12px_35px_rgba(37,99,235,0.07)] sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <BarChart3 size={15} />
              </span>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">
                Repository Analysis
              </p>
            </div>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              {repo}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Evidence-based architectural, functional, and structural analysis
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportingPdf}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exportingPdf ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Download size={15} />
              )}
              {exportingPdf ? "Generating PDF..." : "Download PDF Report"}
            </button>

            <button
              type="button"
              onClick={onViewArchitecture}
              className="inline-flex items-center gap-2 rounded-xl bg-[#10284B] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Network size={15} />
              Architecture Diagram
            </button>
          </div>
        </div>

        {exportError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            {exportError}
          </div>
        )}

        {/* Quick Stats Grid */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Primary Language" value={repository?.language || "Not reported"} />
          <StatCard label="Default Branch" value={repository?.defaultBranch || branch || "—"} />
          <StatCard label="Visibility" value={repository?.visibility || "Public"} />
          <StatCard label="License" value={repository?.license?.name || repository?.license || "Not specified"} />
        </div>
      </div>

      {/* 1. Project Overview and Purpose */}
      <SectionCard title="1. Project Overview & Purpose" icon={BookOpen}>
        {overview ? (
          <p className="text-sm leading-7 text-slate-700">{overview}</p>
        ) : (
          <p className="text-sm italic text-slate-400">
            No explicit project overview or purpose provided in repository metadata or README.
          </p>
        )}
      </SectionCard>

      {/* 2. Main Features and Functionality */}
      <SectionCard title="2. Main Features & Functionality" icon={Sparkles}>
        {features.length > 0 ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {features.map((feature, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs leading-5 text-slate-700"
              >
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-blue-600" />
                <span>{feature}</span>
              </div>
            ))}
          </div>
        ) : systemNodes.length > 0 ? (
          <div>
            <p className="mb-3 text-xs text-slate-500">
              No explicit feature list documented in README. Detected system capabilities based on codebase components:
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {systemNodes.slice(0, 6).map((node, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs text-slate-700"
                >
                  <Cpu size={15} className="mt-0.5 shrink-0 text-blue-600" />
                  <div>
                    <span className="font-bold text-slate-900">{node.label}</span>
                    <p className="mt-0.5 text-slate-500">{node.role || node.type || "Component"}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm italic text-slate-400">
            No explicit feature list found in the README and no system components analyzed yet.
          </p>
        )}
      </SectionCard>

      {/* 3. Technology Stack */}
      <SectionCard title="3. Technology Stack" icon={Cpu}>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {technologies.map((tech) => (
              <span
                key={tech.name}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-100 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 shadow-sm"
              >
                <Check size={13} className="text-blue-600" />
                {tech.name}
              </span>
            ))}
          </div>

          {evidence.length > 0 && (
            <div className="mt-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Technology Evidence
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {evidence.slice(0, 9).map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="font-bold text-slate-800">{item.name}</span>
                    <code className="truncate font-mono text-[11px] text-slate-500" title={item.file}>
                      {item.file}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          )}

          {repository?.topics?.length > 0 && (
            <div className="mt-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Topics & Keywords
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {repository.topics.map((topic) => (
                  <span
                    key={topic}
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600"
                  >
                    #{topic}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </SectionCard>

      {/* 4. Important Dependencies */}
      <SectionCard title="4. Important Dependencies" icon={Package}>
        {dependencies.length > 0 ? (
          <div>
            <p className="mb-3 text-xs text-slate-500">
              Key third-party packages and libraries utilized in the codebase:
            </p>
            <div className="flex flex-wrap gap-2">
              {dependencies.map((pkg, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs shadow-xs"
                >
                  <Package size={13} className="text-slate-400" />
                  <span className="font-bold text-slate-800">{pkg.name}</span>
                  {pkg.version && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                      {pkg.version}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm italic text-slate-400">
            No third-party dependencies detected or manifest file not yet parsed.
          </p>
        )}
      </SectionCard>

      {/* 5. Project Structure & Key Files */}
      <SectionCard title="5. Project Structure & Key Files" icon={FolderTree}>
        {keyFiles.length > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {keyFiles.map((file, idx) => (
              <div
                key={idx}
                className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs transition hover:border-blue-200 hover:shadow-sm"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileCode2 size={16} className="shrink-0 text-blue-600" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900" title={file.path}>
                      {file.name}
                    </p>
                    <p className="truncate text-[10px] text-slate-400">{file.role}</p>
                  </div>
                </div>

                {onViewCode && (
                  <button
                    type="button"
                    onClick={() => onViewCode(file.path)}
                    className="shrink-0 text-xs font-semibold text-blue-700 opacity-0 transition group-hover:opacity-100 hover:underline"
                  >
                    View
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm italic text-slate-400">
            Project structure is currently being indexed or directory entries unavailable.
          </p>
        )}
      </SectionCard>

      {/* 6. Architecture Overview */}
      <SectionCard title="6. Architecture Overview" icon={Network}>
        <div className="space-y-4">
          {archSummary ? (
            <p className="text-sm leading-7 text-slate-700">{archSummary}</p>
          ) : (
            <p className="text-sm text-slate-600">
              The project is structured into modular components and layers. Request and execution flow moves through entry points, controllers, and services.
            </p>
          )}

          {systemNodes.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Core Architectural Components ({systemNodes.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {systemNodes.map((node) => (
                  <span
                    key={node.id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                    {node.label}
                    <span className="text-[10px] text-slate-400">({node.role || node.type})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={onViewArchitecture}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100"
            >
              Explore interactive architecture graph
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </SectionCard>

      {/* 7. Setup & Installation Instructions */}
      <SectionCard title="7. Setup & Installation Instructions" icon={Terminal}>
        {setup.codeBlocks.length > 0 || setup.instructions.length > 0 ? (
          <div className="space-y-4">
            {setup.instructions.length > 0 && (
              <ul className="space-y-1.5">
                {setup.instructions.map((inst, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                    <span>{inst}</span>
                  </li>
                ))}
              </ul>
            )}

            {setup.codeBlocks.map((block, idx) => (
              <pre
                key={idx}
                className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0f172a] p-4 font-mono text-xs text-slate-200"
              >
                <code>{block}</code>
              </pre>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            <p className="font-semibold text-slate-800">Standard Setup Workflow</p>
            <p className="mt-1">
              No explicit installation steps found in the README. Based on the detected technology stack, typical setup commands are:
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-white p-3 font-mono text-xs text-slate-800 border border-slate-200">
              <code>
                {repository?.language === "JavaScript" || repository?.language === "TypeScript"
                  ? "npm install\nnpm run dev # or npm start"
                  : repository?.language === "Python"
                  ? "pip install -r requirements.txt\npython main.py"
                  : "git clone <repo>\ncd <repo>"}
              </code>
            </pre>
          </div>
        )}
      </SectionCard>

      {/* 8. Important Observations and Potential Improvements */}
      <SectionCard title="8. Important Observations & Potential Improvements" icon={ShieldCheck}>
        <div className="grid gap-3 sm:grid-cols-2">
          {observations.map((item, idx) => (
            <div
              key={idx}
              className={`rounded-2xl border p-4 text-xs ${
                item.type === "positive"
                  ? "border-emerald-200 bg-emerald-50/50 text-emerald-950"
                  : item.type === "warning"
                  ? "border-amber-200 bg-amber-50/50 text-amber-950"
                  : "border-slate-200 bg-slate-50/80 text-slate-800"
              }`}
            >
              <div className="flex items-center gap-2">
                {item.type === "positive" && <CheckCircle2 size={16} className="text-emerald-600" />}
                {item.type === "warning" && <AlertCircle size={16} className="text-amber-600" />}
                {item.type === "neutral" && <Wrench size={16} className="text-slate-500" />}
                <p className="font-bold">{item.title}</p>
              </div>
              <p className="mt-2 leading-5 text-slate-600">{item.description}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

/* =========================================================================
   REUSABLE UI COMPONENTS
   ========================================================================= */

function SectionCard({ title, icon: Icon, children }) {
  return (
    <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:border-blue-200 hover:shadow-[0_12px_35px_rgba(37,99,235,0.06)] sm:p-7">
      <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
        {Icon && (
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Icon size={18} />
          </div>
        )}
        <h3 className="text-base font-extrabold tracking-tight text-slate-900">{title}</h3>
      </div>
      <div>{children}</div>
    </section>
  );
}

function StatCard({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-[#F8FAFC] p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className="mt-1 truncate text-sm font-extrabold text-slate-900">{value}</p>
    </div>
  );
}
