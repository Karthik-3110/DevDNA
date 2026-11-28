import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  CalendarDays,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FolderOpen,
  GitBranch,
  GitFork,
  Network,
  Star,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import CodeViewer from "../components/CodeViewer";
import LivePreview, { getPreviewEligibility } from "../components/LivePreview";
import ArchitecturePanel from "../components/ArchitecturePanel";
import FileTree from "../components/FileTree";
import ReadmeViewer from "../components/ReadmeViewer";
import SiteLayout from "../components/SiteLayout";
import { ErrorState, Skeleton } from "../components/UIStates";
import {
  fetchBranches,
  fetchRepository,
  fetchRepositoryContents,
  repositoryDownloadUrl,
} from "../lib/githubApi";
import { getProfileErrorMessage } from "../lib/profileErrors";

const tabs = [
  {
    id: "overview",
    label: "Overview",
    icon: BookOpen,
  },
  {
    id: "code",
    label: "Code",
    icon: Code2,
  },
  {
    id: "architecture",
    label: "Architecture",
    icon: Network,
  },
  {
    id: "activity",
    label: "Activity",
    icon: CalendarDays,
  },
  {
    id: "analysis",
    label: "Analysis",
    icon: BarChart3,
  },
];

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
      }).format(new Date(value))
    : "Unknown";

/* =========================================================
   REPOSITORY PAGE
   ========================================================= */

export default function RepositoryPage() {
  const { owner = "", repo = "" } = useParams();

  const [repository, setRepository] = useState(null);
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState("");
  const [activeTab, setActiveTab] = useState("overview");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [directoryEntries, setDirectoryEntries] =
    useState({});

  const [expandedPaths, setExpandedPaths] =
    useState(new Set());

  const [loadingPaths, setLoadingPaths] =
    useState(new Set());

  const [treeError, setTreeError] = useState("");
  const [selectedPath, setSelectedPath] = useState("");

  const [fileResult, setFileResult] = useState(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState("");

  const [filesOpen, setFilesOpen] = useState(false);

  const [readme, setReadme] = useState(null);
  const [readmeLoading, setReadmeLoading] =
    useState(false);
  const [readmeError, setReadmeError] = useState("");

  /* =======================================================
     LOAD DIRECTORY
     ======================================================= */

  const loadDirectory = useCallback(
    async (path, selectedBranch) => {
      setLoadingPaths(
        (paths) => new Set(paths).add(path)
      );

      setTreeError("");

      try {
        const result =
          await fetchRepositoryContents(
            owner,
            repo,
            path,
            selectedBranch
          );

        if (result.type !== "directory") {
          throw new Error(
            "This path is not a directory."
          );
        }

        setDirectoryEntries((entries) => ({
          ...entries,
          [path]: result.items,
        }));

        return result.items;
      } catch (loadError) {
        setTreeError(
          getProfileErrorMessage(
            loadError,
            "Unable to load this folder."
          )
        );

        return [];
      } finally {
        setLoadingPaths((paths) => {
          const next = new Set(paths);
          next.delete(path);
          return next;
        });
      }
    },
    [owner, repo]
  );

  /* =======================================================
     LOAD README
     ======================================================= */

  const loadReadme = useCallback(
    async (items, selectedBranch) => {
      const candidate = items.find(
        (item) =>
          item.type === "file" &&
          /^readme(?:\..+)?$/i.test(item.name)
      );

      if (!candidate) {
        setReadme(null);
        setReadmeError("");
        return;
      }

      setReadmeLoading(true);
      setReadmeError("");

      try {
        setReadme(
          await fetchRepositoryContents(
            owner,
            repo,
            candidate.path,
            selectedBranch
          )
        );
      } catch (loadError) {
        setReadme(null);

        setReadmeError(
          getProfileErrorMessage(
            loadError,
            "The README could not be loaded."
          )
        );
      } finally {
        setReadmeLoading(false);
      }
    },
    [owner, repo]
  );

  /* =======================================================
     INITIAL LOAD
     ======================================================= */

  useEffect(() => {
    let live = true;

    async function load() {
      setLoading(true);
      setError("");

      setDirectoryEntries({});
      setExpandedPaths(new Set());
      setSelectedPath("");
      setFileResult(null);
      setFileError("");
      setReadme(null);

      try {
        const [
          nextRepository,
          nextBranches,
        ] = await Promise.all([
          fetchRepository(owner, repo),
          fetchBranches(owner, repo),
        ]);

        if (!live) return;

        const initialBranch =
          nextRepository.defaultBranch ||
          nextBranches[0]?.name ||
          "";

        setRepository(nextRepository);
        setBranches(nextBranches);
        setBranch(initialBranch);

        if (initialBranch) {
          const rootItems =
            await loadDirectory(
              "",
              initialBranch
            );

          if (live) {
            await loadReadme(
              rootItems,
              initialBranch
            );
          }
        }
      } catch (loadError) {
        if (live) {
          setError(
            getProfileErrorMessage(
              loadError,
              "Unable to load this repository."
            )
          );
        }
      } finally {
        if (live) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      live = false;
    };
  }, [
    owner,
    repo,
    loadDirectory,
    loadReadme,
  ]);

  /* =======================================================
     CHANGE BRANCH
     ======================================================= */

  async function changeBranch(event) {
    const nextBranch = event.target.value;

    setBranch(nextBranch);
    setDirectoryEntries({});
    setExpandedPaths(new Set());
    setSelectedPath("");
    setFileResult(null);
    setFileError("");
    setReadme(null);

    const rootItems = await loadDirectory(
      "",
      nextBranch
    );

    await loadReadme(
      rootItems,
      nextBranch
    );
  }

  /* =======================================================
     TOGGLE FOLDER
     ======================================================= */

  async function toggleFolder(path) {
    if (expandedPaths.has(path)) {
      setExpandedPaths((paths) => {
        const next = new Set(paths);
        next.delete(path);
        return next;
      });

      return;
    }

    setExpandedPaths(
      (paths) => new Set(paths).add(path)
    );

    if (!directoryEntries[path]) {
      await loadDirectory(path, branch);
    }
  }

  /* =======================================================
     SELECT FILE
     ======================================================= */

  async function selectFile(path) {
    setSelectedPath(path);
    setFileLoading(true);
    setFileError("");
    setFilesOpen(false);

    try {
      setFileResult(
        await fetchRepositoryContents(
          owner,
          repo,
          path,
          branch
        )
      );
    } catch (loadError) {
      setFileResult(null);

      setFileError(
        getProfileErrorMessage(
          loadError,
          "Unable to load this file."
        )
      );
    } finally {
      setFileLoading(false);
    }
  }

  /* =======================================================
     LOADING STATE
     ======================================================= */

  if (loading) {
    return (
      <SiteLayout showFooter={false}>
        <main className="min-h-[calc(100vh-73px)] bg-[#F4F8FC]">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <Skeleton className="h-56 rounded-[28px]" />

            <div className="mt-6 grid gap-5 lg:grid-cols-[300px_1fr]">
              <Skeleton className="h-[60vh] rounded-[24px]" />
              <Skeleton className="h-[60vh] rounded-[24px]" />
            </div>
          </div>
        </main>
      </SiteLayout>
    );
  }

  /* =======================================================
     ERROR STATE
     ======================================================= */

  if (error || !repository) {
    return (
      <SiteLayout showFooter={false}>
        <main className="min-h-[calc(100vh-73px)] bg-[#F4F8FC]">
          <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
            <Link
              to={`/dashboard?user=${encodeURIComponent(
                owner
              )}`}
              className="group inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-blue-700 transition-all duration-200 hover:bg-blue-50 hover:text-blue-900"
            >
              <ArrowLeft
                size={16}
                className="transition-transform duration-200 group-hover:-translate-x-1"
              />

              Back to dashboard
            </Link>

            <div className="mt-5">
              <ErrorState
                title="Repository unavailable"
                message={
                  error ||
                  "Repository not found."
                }
              />
            </div>
          </div>
        </main>
      </SiteLayout>
    );
  }

  const breadcrumbs = selectedPath
    ? selectedPath.split("/")
    : [];

  return (
    <SiteLayout showFooter={false}>
      <main className="min-h-[calc(100vh-73px)] bg-[#F4F8FC]">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">

          {/* =================================================
              BACK BUTTON
          ================================================= */}

          <Link
            to={`/dashboard?user=${encodeURIComponent(
              owner
            )}`}
            className="group inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-blue-700 transition-all duration-200 hover:bg-blue-50 hover:text-blue-900"
          >
            <ArrowLeft
              size={16}
              className="transition-transform duration-200 group-hover:-translate-x-1"
            />

            Back to @{owner}
          </Link>

          {/* =================================================
              REPOSITORY HERO
          ================================================= */}

          <header className="relative mt-4 overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_12px_40px_rgba(15,23,42,0.06)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_18px_50px_rgba(37,99,235,0.08)]">
            {repository.cacheStale ? <p className="mx-6 mt-5 inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Showing cached GitHub data while GitHub is unavailable.</p> : null}

            {/* Decorative glow */}
            <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-blue-100/60 blur-3xl" />

            <div className="relative p-5 sm:p-7">

              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">

                {/* Repository info */}
                <div className="min-w-0">

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-blue-700">
                      {repository.owner}
                    </span>

                    <span className="text-slate-300">
                      /
                    </span>

                    <span className="text-sm font-medium text-slate-500">
                      repository
                    </span>
                  </div>

                  <h1 className="mt-3 break-words text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
                    {repository.name}
                  </h1>

                  <span className={`mt-3 inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${repository.snapshotStatus === "ready" ? "border-emerald-100 bg-emerald-50 text-emerald-700" : repository.snapshotStatus === "failed" ? "border-rose-100 bg-rose-50 text-rose-700" : "border-blue-100 bg-blue-50 text-blue-700"}`}>
                    {repository.snapshotStatus === "ready" ? "Source snapshot cached" : repository.snapshotStatus === "failed" ? "Source snapshot failed" : "Source snapshot syncing"}
                  </span>

                  <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600 sm:text-base">
                    {repository.description ||
                      "No description provided for this repository."}
                  </p>

                </div>

                <div className="flex w-fit flex-wrap gap-2">
                  <a
                    href={repository.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="group inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#10284B] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-[0_8px_20px_rgba(37,99,235,0.22)] active:scale-95"
                  >
                    <span>Open on GitHub</span>
                    <ExternalLink size={15} className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </a>
                  <a
                    href={repositoryDownloadUrl(owner, repo, "", { branch })}
                    className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <Download size={15} /> Download repository
                  </a>
                </div>
              </div>

              {/* Stats */}
              <div className="mt-7 grid gap-2 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">

                <RepositoryStat
                  icon={Star}
                  label="Stars"
                  value={repository.stars}
                  iconClass="text-amber-500"
                />

                <RepositoryStat
                  icon={GitFork}
                  label="Forks"
                  value={repository.forks}
                  iconClass="text-blue-600"
                />

                <RepositoryStat
                  icon={Eye}
                  label="Watchers"
                  value={repository.watchers}
                  iconClass="text-slate-500"
                />

                <RepositoryStat
                  label="Language"
                  value={
                    repository.language ||
                    "Not reported"
                  }
                />

              </div>
            </div>
          </header>

          {/* =================================================
              TABS
          ================================================= */}

          <nav
            className="mt-6 flex overflow-x-auto border-b border-slate-200"
            aria-label="Repository sections"
          >
            {tabs.map(
              ({
                id,
                label,
                icon: Icon,
              }) => {
                const active =
                  activeTab === id;

                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      setActiveTab(id)
                    }
                    className={`group relative inline-flex shrink-0 items-center gap-2 px-4 py-3.5 text-sm font-bold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      active
                        ? "text-blue-700"
                        : "text-slate-500 hover:text-blue-700"
                    }`}
                  >
                    <Icon
                      size={16}
                      className={`transition-transform duration-200 ${
                        active
                          ? "scale-110"
                          : "group-hover:scale-110"
                      }`}
                    />

                    {label}

                    <span
                      className={`absolute bottom-0 left-0 h-0.5 rounded-full bg-blue-700 transition-all duration-300 ${
                        active
                          ? "w-full"
                          : "w-0 group-hover:w-full"
                      }`}
                    />
                  </button>
                );
              }
            )}
          </nav>

          {/* =================================================
              TAB CONTENT
          ================================================= */}

          {activeTab === "overview" && (
            <Overview
              repository={repository}
              readme={readme}
              loading={readmeLoading}
              error={readmeError}
            />
          )}

          {activeTab === "code" && (
            <CodeSection
              owner={owner}
              repo={repo}
              branch={branch}
              branches={branches}
              changeBranch={changeBranch}
              breadcrumbs={breadcrumbs}
              directoryEntries={
                directoryEntries
              }
              loadingPaths={loadingPaths}
              treeError={treeError}
              expandedPaths={expandedPaths}
              selectedPath={selectedPath}
              toggleFolder={toggleFolder}
              selectFile={selectFile}
              fileResult={fileResult}
              fileLoading={fileLoading}
              fileError={fileError}
              filesOpen={filesOpen}
              setFilesOpen={setFilesOpen}
              onViewArchitecture={() => setActiveTab("architecture")}
            />
          )}

          {activeTab === "architecture" && (
            <ArchitecturePanel
              owner={owner}
              repo={repo}
              branch={branch}
              branches={branches}
              onBranchChange={changeBranch}
              onOpenInCode={(path) => {
                setActiveTab("code");
                selectFile(path);
              }}
            />
          )}

          {activeTab === "activity" && (
            <ActivityPanel
              repository={repository}
            />
          )}

          {activeTab === "analysis" && (
            <AnalysisPanel
              repository={repository}
            />
          )}
        </div>
      </main>
    </SiteLayout>
  );
}

/* =========================================================
   REPOSITORY STAT
   ========================================================= */

function RepositoryStat({
  icon: Icon,
  label,
  value,
  iconClass = "text-blue-600",
}) {
  return (
    <div className="group/stat flex items-center gap-3 rounded-xl px-3 py-3 transition-all duration-200 hover:bg-slate-50">
      {Icon && (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 transition-all duration-200 group-hover/stat:bg-blue-50">
          <Icon
            size={16}
            className={`transition-transform duration-200 group-hover/stat:scale-110 ${iconClass}`}
          />
        </div>
      )}

      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
          {label}
        </p>

        <p className="mt-0.5 truncate text-sm font-bold text-slate-800">
          {value}
        </p>
      </div>
    </div>
  );
}

/* =========================================================
   OVERVIEW
   ========================================================= */

function Overview({
  repository,
  readme,
  loading,
  error,
}) {
  const stats = [
    [
      "Default branch",
      repository.defaultBranch || "—",
    ],
    [
      "Open issues",
      repository.openIssues || 0,
    ],
    [
      "Repository size",
      `${repository.size || 0} KB`,
    ],
    [
      "Visibility",
      repository.visibility || "Public",
    ],
  ];

  return (
    <div className="mt-6 space-y-5">

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(([label, value]) => (
          <div
            key={label}
            className="group rounded-[20px] border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-[0_10px_28px_rgba(37,99,235,0.08)]"
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 transition-colors group-hover:text-blue-600">
              {label}
            </p>

            <p className="mt-2 truncate text-lg font-extrabold text-slate-950">
              {value}
            </p>
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
            Documentation
          </p>

          <h2 className="mt-1 text-lg font-extrabold text-slate-950">
            README
          </h2>
        </div>

        <ReadmeViewer
          result={readme}
          loading={loading}
          error={error}
        />
      </section>
    </div>
  );
}

/* =========================================================
   CODE SECTION
   ========================================================= */

function CodeSection(props) {
  const {
    owner,
    repo,
    branch,
    branches,
    changeBranch,
    breadcrumbs,
    directoryEntries,
    loadingPaths,
    treeError,
    expandedPaths,
    selectedPath,
    toggleFolder,
    selectFile,
    fileResult,
    fileLoading,
    fileError,
    filesOpen,
    setFilesOpen,
    onViewArchitecture,
  } = props;
  const storageKey = `devdna:code-mode:${owner}/${repo}`;
  const [viewMode, setViewMode] = useState(() => sessionStorage.getItem(storageKey) || "code");
  const preview = getPreviewEligibility(fileResult);

  useEffect(() => {
    // Candidacy only. The full preview pipeline diagnostic lives in the preview
    // panel itself, where each build stage is reported.
    if (import.meta.env.DEV && fileResult) {
      console.info("Preview candidacy", {
        file: fileResult.file?.path,
        classification: preview.classification,
        label: preview.label,
        reactDetected: preview.reactDetected,
        exports: preview.exports?.map((item) => item.name),
        selectedExport: preview.exportName || "default",
        exportType: preview.exportType,
        mode: preview.mode,
        previewSupported: preview.supported,
        reason: preview.reason || "Frontend UI candidate",
        imports: preview.imports?.length || 0,
      });
    }
  }, [fileResult, preview]);

  function changeViewMode(mode) {
    setViewMode(mode);
    sessionStorage.setItem(storageKey, mode);
  }

  useEffect(() => {
    if (!preview.supported && viewMode !== "code") setViewMode("code");
  }, [preview.supported, viewMode]);

  return (
    <div className="mt-6">

      {/* Code toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">

        {/* Breadcrumbs */}
        <div className="min-h-6 min-w-0 text-sm text-slate-500">
          {breadcrumbs.length ? (
            <div className="flex min-w-0 flex-wrap items-center">
              {breadcrumbs.map(
                (item, index) => (
                  <span
                    key={`${item}-${index}`}
                    className={
                      index ===
                      breadcrumbs.length - 1
                        ? "font-bold text-slate-800"
                        : ""
                    }
                  >
                    {index ? (
                      <span className="mx-1.5 text-slate-300">
                        /
                      </span>
                    ) : null}

                    {item}
                  </span>
                )
              )}
            </div>
          ) : (
            "Select a file to inspect its source"
          )}
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">

          <button
            type="button"
            onClick={() =>
              setFilesOpen(
                (open) => !open
              )
            }
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 active:scale-95 lg:hidden"
          >
            <FolderOpen size={16} />
            Files
          </button>

          <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:border-blue-200">
            <GitBranch
              size={16}
              className="text-blue-700"
            />

            <span className="hidden sm:inline">
              Branch
            </span>

            <select
              value={branch}
              onChange={changeBranch}
              className="max-w-[150px] cursor-pointer bg-transparent text-sm font-semibold text-slate-800 outline-none"
            >
              {branches.map((item) => (
                <option
                  key={item.name}
                  value={item.name}
                >
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {fileResult && !fileLoading && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => changeViewMode("code")} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${viewMode === "code" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>Code</button>
            {preview.supported && <><button type="button" onClick={() => changeViewMode("preview")} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${viewMode === "preview" ? "bg-blue-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}>Preview</button><button type="button" onClick={() => changeViewMode("split")} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${viewMode === "split" ? "bg-blue-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}>Split</button></>}
          </div>
          <a href={repositoryDownloadUrl(owner, repo, "file", { path: selectedPath, branch })} className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold text-slate-600 transition hover:bg-blue-50 hover:text-blue-700"><Download size={15} /> Download</a>
        </div>
      )}

      {/* Code Explorer */}
      <div className="overflow-hidden rounded-[24px] border border-slate-700 bg-[#0D1117] shadow-[0_18px_45px_rgba(15,23,42,0.16)] lg:grid lg:grid-cols-[300px_minmax(0,1fr)]">

        {/* File Explorer */}
        <aside
          className={`${
            filesOpen
              ? "block"
              : "hidden"
          } max-h-[64vh] overflow-auto border-b border-slate-700 bg-[#161B22] p-2 lg:block lg:border-b-0 lg:border-r`}
        >
          <div className="flex items-center justify-between px-2 py-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Explorer
            </p>

            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
              Files
            </span>
          </div>

          <FileTree
            items={
              directoryEntries[""] || []
            }
            loading={loadingPaths.has("")}
            error={treeError}
            expandedPaths={expandedPaths}
            directoryEntries={
              directoryEntries
            }
            loadingPaths={loadingPaths}
            selectedPath={selectedPath}
            onToggleFolder={toggleFolder}
            onSelectFile={selectFile}
            onDownloadFolder={(path) => { window.location.assign(repositoryDownloadUrl(owner, repo, "folder", { path, branch })); }}
          />
        </aside>

        {/* Code Viewer */}
        <div className={`min-w-0 ${viewMode === "split" && preview.supported ? "lg:grid lg:grid-cols-2" : ""}`}>
          {viewMode !== "preview" && <CodeViewer fileResult={fileResult} loading={fileLoading} error={fileError} />}
          {viewMode !== "code" && <LivePreview fileResult={fileResult} owner={owner} repo={repo} branch={branch} onOpenCode={() => changeViewMode("code")} onViewArchitecture={onViewArchitecture} />}
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   ACTIVITY PANEL
   ========================================================= */

function ActivityPanel({ repository }) {
  return (
    <div className="mt-6 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:border-blue-200 hover:shadow-[0_12px_35px_rgba(37,99,235,0.07)]">

      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50">
        <CalendarDays
          className="text-blue-700"
          size={21}
        />
      </div>

      <h2 className="mt-4 text-2xl font-extrabold text-slate-950">
        Repository activity
      </h2>

      <p className="mt-2 text-slate-600">
        Created{" "}
        <strong className="text-slate-800">
          {formatDate(
            repository.createdAt
          )}
        </strong>{" "}
        and last updated{" "}
        <strong className="text-slate-800">
          {formatDate(
            repository.updatedAt
          )}
        </strong>
        .
      </p>

      <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
        <p className="text-sm leading-6 text-slate-600">
          Commit and pull request history is
          not loaded in this explorer, so no
          activity totals are inferred.
        </p>
      </div>
    </div>
  );
}

/* =========================================================
   ANALYSIS PANEL
   ========================================================= */

function AnalysisPanel({ repository }) {
  return (
    <div className="mt-6 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:border-blue-200 hover:shadow-[0_12px_35px_rgba(37,99,235,0.07)]">

      <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
        Repository analysis
      </p>

      <h2 className="mt-2 text-2xl font-extrabold text-slate-950">
        Published repository signals
      </h2>

      <div className="mt-5 rounded-2xl border border-slate-100 bg-[#F8FAFC] p-5">
        <p className="text-xs font-bold uppercase tracking-[0.13em] text-slate-400">
          Primary language
        </p>

        <p className="mt-1 text-lg font-extrabold text-slate-950">
          {repository.language ||
            "Not reported"}
        </p>
      </div>

      {repository.topics?.length ? (
        <div className="mt-5">
          <p className="text-xs font-bold uppercase tracking-[0.13em] text-slate-400">
            Topics
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            {repository.topics.map(
              (topic) => (
                <span
                  key={topic}
                  className="rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-700 transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:bg-blue-100 hover:shadow-sm"
                >
                  #{topic}
                </span>
              )
            )}
          </div>
        </div>
      ) : (
        <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-500">
          No reliable technology topics are
          published for this repository.
        </p>
      )}
    </div>
  );
}
