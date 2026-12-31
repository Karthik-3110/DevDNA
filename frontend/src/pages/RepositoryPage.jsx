import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FolderOpen,
  GitBranch,
  GitFork,
  MessageSquare,
  Network,
  Plus,
  Minus,
  RefreshCw,
  Star,
  Users,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import {useAuth} from "../components/Auth";
import {featureIntent,prepare} from "../lib/intent";
import {downloadSource} from "../lib/githubApi";
const FileTree=lazy(()=>import("../components/FileTree"));
import SiteLayout from "../components/SiteLayout";
import { EmptyState, ErrorState, Skeleton } from "../components/UIStates";
import { safeSessionGetItem, safeSessionSetItem } from "../lib/safeStorage";
import {
  clearGitHubClientCache,
  fetchBranches,warmArchitecture,
  fetchRepository,
  fetchRepositoryActivity,
  fetchRepositoryArchitecture,
  fetchRepositoryContents,
  fetchRepositorySyncStatus,
  repositoryDownloadUrl,
  requestRepositorySync,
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
  {
    id: "chat",
    label: "Chat",
    icon: MessageSquare,
  },
];

// These features carry large, independent dependencies (React Flow, PDF
// export, syntax highlighting and preview tooling). Keep them out of the
// repository route's critical chunk until the corresponding panel is opened.
const CodeViewer = lazy(() => import("../components/CodeViewer"));
const LivePreview = lazy(() => import("../components/LivePreview"));
const ArchitecturePanel = lazy(() => import("../components/ArchitecturePanel"));
const AnalysisPanel = lazy(() => import("../components/AnalysisPanel"));
const ChatPanel = lazy(() => import("../components/ChatPanel"));
const ReadmeViewer = lazy(() => import("../components/ReadmeViewer"));

function FeatureFallback({ className = "min-h-24" }) {
  return <div className={`animate-pulse rounded-2xl bg-slate-100 ${className}`} aria-label="Loading repository feature" />;
}

/* =========================================================
   ANIMATION HELPERS
   ========================================================= */

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function useInView() {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0, rootMargin: "0px 0px -6% 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, inView];
}

function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return mounted;
}

// Tracks whether an element's entrance has finished, so its stagger delay
// never slows later hover transitions.
function useEntrance(delay = 0, trigger = "view") {
  const [ref, inView] = useInView();
  const mounted = useMounted();
  const on = trigger === "view" ? inView : mounted;
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const timer = window.setTimeout(() => setSettled(true), delay + 800);
    return () => window.clearTimeout(timer);
  }, [on, delay]);
  return { ref, on, style: { transitionDelay: on && !settled ? `${delay}ms` : "0ms" } };
}

// Transition-based entrance (Tailwind only): plays on mount or when scrolled into view.
function Enter({
  children,
  delay = 0,
  trigger = "mount",
  as: Tag = "div",
  from = "translate-y-4",
  duration = "duration-700",
  className = "",
}) {
  const { ref, on, style } = useEntrance(delay, trigger);
  return (
    <Tag
      ref={ref}
      style={style}
      className={`transition-all ${duration} ease-out motion-reduce:transition-none ${on ? "translate-x-0 translate-y-0 scale-100 opacity-100" : `${from} opacity-0`} ${className}`}
    >
      {children}
    </Tag>
  );
}

// Fades and slides content in once it scrolls into view.
function Reveal({ children, delay = 0, className = "" }) {
  return (
    <Enter trigger="view" delay={delay} from="translate-y-5" className={className}>
      {children}
    </Enter>
  );
}

// Counts from the previous value to the new one, so changes don't flicker back to 0.
function CountUp({ value, start = true, duration = 1000 }) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [current, setCurrent] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    if (!start) return undefined;
    if (prefersReducedMotion()) {
      setCurrent(target);
      from.current = target;
      return undefined;
    }
    let frame;
    let began;
    const startValue = from.current;
    const tick = (now) => {
      began ??= now;
      const t = Math.min((now - began) / duration, 1);
      const next = Math.round(startValue + (target - startValue) * (1 - Math.pow(1 - t, 3)));
      setCurrent(next);
      from.current = next;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [start, target, duration]);

  return (
    <>
      <span aria-hidden="true">{current.toLocaleString()}</span>
      <span className="sr-only">{target.toLocaleString()}</span>
    </>
  );
}

// Staggered entrance for items in a list or grid (capped so long lists stay snappy).
const stagger = (index, step = 60, max = 10) => Math.min(index, max) * step;

const formatDate = (value) => {
  if (!value) return "Unknown";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unknown";
  // Date-only values (commit dates) are formatted in UTC so they always match
  // the GitHub timestamp's calendar date, regardless of viewer timezone.
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(parsed);
};

const SYNC_ACTIVE_STATUSES = new Set(["queued", "checking", "syncing"]);

const SYNC_FAILURE_STATUSES = new Set([
  "failed",
  "unauthorized",
  "not_found",
  "rate_limited",
  "network_error",
  "temporarily_unavailable",
  "internal_error",
]);

function capitalize(text) {
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text;
}

// Short, accurate reason for a failed refresh, supplied by the backend
// (never raw upstream/internal error text). Null when there is no failure.
function syncFailureReason(info) {
  if (!info || !SYNC_FAILURE_STATUSES.has(info.syncStatus)) return "";
  if (info.errorMessage) return info.errorMessage;
  switch (info.errorCode) {
    case "authentication_failed":
      return "GitHub authentication failed";
    case "access_denied":
      return "Access to this repository was denied";
    case "rate_limited":
      return "GitHub rate limit reached";
    case "timeout":
      return "GitHub request timed out";
    case "network_error":
      return "Network connection to GitHub failed";
    case "temporarily_unavailable":
      return "GitHub is temporarily unavailable";
    case "not_found":
      return "Repository not found on GitHub";
    case "internal_error":
      return "Repository update failed due to an internal error";
    default:
      break;
  }
  switch (info.syncStatus) {
    case "not_found":
      return "Repository not found on GitHub";
    case "unauthorized":
      return "Authorisation required";
    case "internal_error":
      return "Repository update failed due to an internal error";
    default:
      return "Update failed";
  }
}

function syncStatusLabel(status, info = null) {
  switch (status) {
    case "queued":
    case "checking":
      return "Checking for updates...";
    case "syncing":
      return "Updating repository";
    case "ready":
      return "Up to date";
    case "idle":
      return "Cached repository";
    default: {
      if (SYNC_FAILURE_STATUSES.has(status)) {
        return `${capitalize(syncFailureReason({ ...(info || {}), syncStatus: status }))} — showing cached data`;
      }
      return "Cached repository";
    }
  }
}

function syncStatusClasses(status) {
  if (status === "failed" || status === "not_found" || status === "rate_limited" || status === "network_error" || status === "temporarily_unavailable" || status === "internal_error") {
    return "border-rose-100 bg-rose-50 text-rose-700";
  }
  if (status === "unauthorized" || status === "partially_updated") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (SYNC_ACTIVE_STATUSES.has(status)) {
    return "border-blue-100 bg-blue-50 text-blue-700";
  }
  if (status === "ready") {
    return "border-emerald-100 bg-emerald-50 text-emerald-700";
  }
  return "border-slate-200 bg-slate-50 text-slate-600";
}

function firstFailedResourceReason(resources) {
  for (const resource of Object.values(resources || {})) {
    if (SYNC_FAILURE_STATUSES.has(resource?.syncStatus) && resource.errorMessage) {
      return resource.errorMessage;
    }
  }
  return "";
}

// Top-level status rolls up metadata, snapshot, activity and branches; the
// snapshot alone never decides it. Falls back to the snapshot-level label
// when the backend provides no rollup (older cached responses).
function overallStatusLabel(overall, activeStatus, syncError, resources) {
  switch (overall) {
    case "up_to_date":
      return "Up to date";
    case "updating":
      if (activeStatus === "syncing") return "Updating repository";
      if (activeStatus === "queued" || activeStatus === "checking") return "Checking for updates";
      return "Updating";
    case "partially_updated":
      return "Partially updated — showing cached data";
    case "cached":
      return "Cached data";
    case "update_failed": {
      const reason = syncFailureReason(syncError) || firstFailedResourceReason(resources);
      return reason ? `${capitalize(reason)} — showing cached data` : "Update failed — showing cached data";
    }
    default:
      return syncStatusLabel(activeStatus, syncError);
  }
}

const OVERALL_BADGE_CLASS_STATUS = {
  up_to_date: "ready",
  updating: "syncing",
  partially_updated: "partially_updated",
  cached: "idle",
  update_failed: "failed",
};

/* =========================================================
   REPOSITORY PAGE
   ========================================================= */

export default function RepositoryPage() {
  const {owner,repo}=useParams();
  return <RepositoryView key={owner+"/"+repo} owner={owner} repo={repo}/>;
}
function RepositoryView({owner,repo}){
  const {isRegistered,currentUser,prompt}=useAuth();
  const uid=currentUser?.uid;
  const [repository, setRepository] = useState(null);
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState("");
  const [activeTab, setActiveTab] = useState("overview");

  useEffect(() => {
    if (activeTab === "chat") {
      document.title = "DevDNA | Repository Chat";
    } else if (owner && repo) {
      document.title = `DevDNA | ${owner}/${repo}`;
    } else {
      document.title = "DevDNA";
    }
  }, [activeTab, owner, repo]);

  const [loading, setLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState("Retrieving repository details…");
  const [error, setError] = useState("");

  const [syncInfo, setSyncInfo] = useState(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [pollNonce, setPollNonce] = useState(0);
  const [justUpdatedAt, setJustUpdatedAt] = useState(0);
  const branchRef = useRef("");
  const speculation=useRef()
  const stopWarm=()=>{clearTimeout(speculation.current?.timer);speculation.current?.controller.abort()}
  useEffect(()=>stopWarm,[owner,repo,branch])
  function warmTab(id){
    stopWarm()
    const controller=new AbortController()
    const timer=setTimeout(()=>{
     featureIntent(id)
     if(id==="architecture")prepare(()=>warmArchitecture(owner,repo,branch,controller.signal))
    },180)
    speculation.current={controller,timer}
  }

  const repositoryKeyRef = useRef("");
  const lastReloadedCommitRef = useRef("");
  const activeCommitShaRef = useRef("");
  const manualRefreshRef = useRef(false);
  const selectedPathRef = useRef("");

  const [directoryEntries, setDirectoryEntries] =
    useState({});

  const [expandedPaths, setExpandedPaths] =
    useState(new Set());

  const [loadingPaths, setLoadingPaths] =
    useState(new Set());

  const [treeError, setTreeError] = useState("");
  const [selectedPath, setSelectedPath] = useState("");

  const [fileCache, setFileCache] = useState({});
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

        if(branchRef.current!==selectedBranch)return [];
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
        const result=await fetchRepositoryContents(
            owner,
            repo,
            candidate.path,
            selectedBranch
          );
        if(branchRef.current===selectedBranch)setReadme(result);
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
    const slow=window.setTimeout(()=>{if(live)setLoadingMessage("This is taking a little longer than expected.")},8000);

    async function load() {
      setLoading(true);
      setLoadingMessage("Retrieving repository details…");
      setError("");

      setDirectoryEntries({});
      setExpandedPaths(new Set());
      setSelectedPath("");
      setFileResult(null);
      setFileError("");
      setReadme(null);

      try {

        const nextRepository=await fetchRepository(owner,repo,{open:true});
        if(!live)return;
        const branchesTask=fetchBranches(owner,repo).catch(()=>[]);
        const nextBranches=nextRepository.defaultBranch?[]:await branchesTask;
        if (!live) return;

        const repositoryKey = `${owner}/${repo}`.toLowerCase();
        const sameRepository = repositoryKeyRef.current === repositoryKey;
        repositoryKeyRef.current = repositoryKey;
        const currentBranch = sameRepository ? branchRef.current : "";
        const initialBranch =
          currentBranch ||
          nextRepository.defaultBranch ||
          nextBranches[0]?.name ||
          "";

        setRepository(nextRepository);
        activeCommitShaRef.current = nextRepository?.activeCommitSHA || "";
        setSyncInfo(nextRepository.sync || null);
        setBranches(nextBranches);
        branchesTask.then(items=>{if(live)setBranches(items)});
        setLoading(false);
        setBranch(initialBranch);
        branchRef.current = initialBranch;

        if (initialBranch) {
          // Load root directory first, then README; architecture analysis
          // loads on demand when the Architecture tab is opened.
          const rootItems = await loadDirectory("", initialBranch);
          if (live&&branchRef.current===initialBranch) {
            await loadReadme(
              rootItems,
              initialBranch
            );
          }
        }
      } catch (loadError) {
        if (live && loadError?.name !== "AbortError") {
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
      window.clearTimeout(slow);
    };
  }, [
    owner,
    repo,
    loadDirectory,
    loadReadme,
  ]);

  // Keep refs in sync so silent background refreshes can read the latest
  // branch, commit SHA, and selected file without re-triggering effects.
  useEffect(() => {
    activeCommitShaRef.current = repository?.activeCommitSHA || "";
  }, [repository?.activeCommitSHA]);

  useEffect(() => {
    selectedPathRef.current = selectedPath;
  }, [selectedPath]);

  const silentRefreshBranchData = useCallback(
    async ({ commitChanged = false } = {}) => {
      const currentBranch = branchRef.current;
      clearGitHubClientCache(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
      try {
        const [nextRepository, nextBranches] = await Promise.all([
          fetchRepository(owner, repo, { force: true }),
          fetchBranches(owner, repo, { force: true }),
        ]);
        setRepository(nextRepository);
        activeCommitShaRef.current = nextRepository?.activeCommitSHA || "";
        setBranches(nextBranches);

        if (commitChanged && currentBranch) {
          setFileCache({});
          const rootItems = await loadDirectory("", currentBranch);
          await loadReadme(rootItems, currentBranch);
          const openPath = selectedPathRef.current;
          if (openPath) {
            const nextFile = await fetchRepositoryContents(owner, repo, openPath, currentBranch, { force: true }).catch(() => null);
            if (nextFile) {
              setFileResult(nextFile);
              setFileCache({ [`${currentBranch}:${openPath}`]: nextFile });
            }
          }
        }
      } catch {
        // Keep existing cached repository data visible if a silent refresh fails.
      }
    },
    [owner, repo, loadDirectory, loadReadme]
  );

  /* =======================================================
     CHANGE BRANCH
     ======================================================= */

  async function changeBranch(event) {
    const nextBranch = event.target.value;

    setBranch(nextBranch);
    branchRef.current = nextBranch;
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

    if(branchRef.current!==nextBranch)return;
    await loadReadme(
      rootItems,
      nextBranch
    );
  }

  /* =======================================================
     SYNC STATUS POLLING + MANUAL REFRESH
     ======================================================= */

  useEffect(() => {
    if (!owner || !repo || !branch) return undefined;
    let cancelled = false;
    let timer = null;
    let sequence = 0;
    let failures = 0;
    let probes = 0;
    let wasActive = SYNC_ACTIVE_STATUSES.has(syncInfo?.syncStatus) || syncInfo?.overallStatus === "updating";
    let justTimer = null;

    const scheduleNext = (delay) => {
      if (cancelled) return;
      timer = window.setTimeout(poll, delay);
    };

    async function poll() {
      if (cancelled) return;
      const mySequence = (sequence += 1);
      try {
        const status = await fetchRepositorySyncStatus(owner, repo, branch);
        // Ignore responses superseded by a newer poll.
        if (cancelled || mySequence !== sequence) return;
        failures = 0;
        setSyncInfo((previous) => ({ ...(previous || {}), ...status }));

        const active =
          SYNC_ACTIVE_STATUSES.has(status.syncStatus) || status.overallStatus === "updating";

        if (active) {
          wasActive = true;
          scheduleNext(2_000);
          return;
        }

        // Terminal state reached.
        const newActiveCommit = status.activeCommitSHA || "";
        const displayedCommit = activeCommitShaRef.current || "";
        const commitChanged = Boolean(
          status.syncStatus === "ready" &&
          newActiveCommit &&
          newActiveCommit !== displayedCommit &&
          lastReloadedCommitRef.current !== newActiveCommit
        );
        if (commitChanged) lastReloadedCommitRef.current = newActiveCommit;

        if (wasActive || commitChanged) {
          // Only reload repository data when commits actually changed or the
          // user explicitly triggered a manual refresh. Unchanged SHA checks
          // finish silently without resetting UI state or showing "Updated just now".
          wasActive = false;
          const isManual = manualRefreshRef.current;
          manualRefreshRef.current = false;

          if (!commitChanged && !isManual) {
            return;
          }

          if (status.syncStatus === "ready" && commitChanged) {
            setJustUpdatedAt(Date.now());
            if (justTimer) window.clearTimeout(justTimer);
            justTimer = window.setTimeout(() => setJustUpdatedAt(0), 10_000);
          }
          void silentRefreshBranchData({ commitChanged });
          return;
        }

        // Not active and nothing was running: probe once more shortly (the
        // on-open check may have been queued after this effect started),
        // then stop polling entirely. Manual refresh restarts via pollNonce.
        probes += 1;
        if (probes < 2) scheduleNext(4_000);
      } catch {
        if (cancelled || mySequence !== sequence) return;
        if(++failures>=4)return;
        scheduleNext(Math.min(30_000, 2_000 * 2 ** failures));
      }
    }

    scheduleNext(
      SYNC_ACTIVE_STATUSES.has(syncInfo?.syncStatus) || syncInfo?.overallStatus === "updating" ? 500 : 1_000,
    );
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      if (justTimer) window.clearTimeout(justTimer);
    };
    // syncInfo.status is intentionally read only to pick the first delay; the
    // effect must not restart every time the poll updates the status.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, repo, branch, pollNonce, silentRefreshBranchData]);

  async function handleRefresh() {
    if (syncBusy) return;
    setSyncBusy(true);
    manualRefreshRef.current = true;
    try {
      const result = await requestRepositorySync(owner, repo, branch);
      setSyncInfo((previous) => ({
        ...(previous || {}),
        ...result,
        syncStatus: result.syncStatus || (result.queued || result.running ? "queued" : "ready"),
      }));
    } catch (refreshError) {
      manualRefreshRef.current = false;
      const codeToStatus = {
        authentication_failed: "unauthorized",
        access_denied: "unauthorized",
        not_found: "not_found",
        rate_limited: "rate_limited",
        network_error: "network_error",
        timeout: "network_error",
        temporarily_unavailable: "temporarily_unavailable",
        internal_error: "internal_error",
      };
      setSyncInfo((previous) => ({
        ...(previous || {}),
        syncStatus: codeToStatus[refreshError.errorCode] || "failed",
        errorCode: refreshError.errorCode || "failed",
        errorMessage: refreshError.errorMessage || refreshError.message || "Unable to start repository refresh",
        lastError: refreshError.message || "Unable to start repository refresh",
      }));
    } finally {
      setSyncBusy(false);
      // Restart the status poll immediately with the queued state.
      setPollNonce((value) => value + 1);
    }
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

  const fileSequence=useRef(0);
  async function selectFile(path) {
    const sequence=++fileSequence.current;
    setSelectedPath(path);
    setFilesOpen(false);

    const cacheKey = `${branch}:${path}`;
    if (fileCache[cacheKey]) {
      setFileResult(fileCache[cacheKey]);
      setFileLoading(false);
      setFileError("");
      return;
    }

    setFileLoading(true);
    setFileError("");

    try {
      const result = await fetchRepositoryContents(
        owner,
        repo,
        path,
        branch
      );
      if(sequence!==fileSequence.current||branchRef.current!==branch)return;
      setFileResult(result);
      setFileCache((prev) => ({
        ...prev,
        [cacheKey]: result,
      }));
    } catch (loadError) {
      if(sequence!==fileSequence.current||branchRef.current!==branch)return;
      setFileResult(null);

      setFileError(
        getProfileErrorMessage(
          loadError,
          "Unable to load this file."
        )
      );
    } finally {
      if(sequence===fileSequence.current)setFileLoading(false);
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
            <div className="mb-4 flex items-center gap-3 rounded-xl border border-[#dbe9f8] bg-white px-4 py-3 text-xs font-semibold text-[#08152f] shadow-sm">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#2563EB]" aria-hidden="true" />
              <span>{loadingMessage}</span>
            </div>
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

            <Enter className="mt-5">
              <ErrorState
                title="Repository unavailable" onRetry={()=>setRetryOpen(v=>v+1)}
                message={
                  error ||
                  "Repository not found."
                }
              />
            </Enter>
          </div>
        </main>
      </SiteLayout>
    );
  }

  const breadcrumbs = selectedPath
    ? selectedPath.split("/")
    : [];

  const activeSyncStatus = syncInfo?.syncStatus || repository.syncStatus || "idle";
  const overallStatus = syncInfo?.overallStatus || repository.overallStatus || "";
  const syncResources = syncInfo?.resources || repository.resources || null;
  const isSyncActive = SYNC_ACTIVE_STATUSES.has(activeSyncStatus) || overallStatus === "updating" || syncBusy;
  const lastSyncedAt = syncInfo?.lastSyncedAt || repository.lastSyncedAt || null;
  const syncError = {
    syncStatus: activeSyncStatus,
    errorCode: syncInfo?.errorCode || repository.errorCode || "",
    errorMessage: syncInfo?.errorMessage || syncInfo?.lastError || repository.errorMessage || repository.lastError || "",
  };
  const failureReason = syncFailureReason(syncError) || firstFailedResourceReason(syncResources);
  const snapshotProgress = syncResources?.snapshot?.progress || syncInfo?.progress || null;
  const fileProgressText =
    overallStatus === "updating" &&
      snapshotProgress?.stage === "downloading files" &&
      Number(snapshotProgress.total) > 0
      ? `Updating files (${Number(snapshotProgress.current || 0)}/${Number(snapshotProgress.total)})`
      : "";
  const badgeText = fileProgressText
    ? fileProgressText
    : justUpdatedAt && Date.now() - justUpdatedAt < 10_000 && overallStatus !== "update_failed"
      ? "Updated just now"
      : overallStatus
        ? overallStatusLabel(overallStatus, activeSyncStatus, syncError, syncResources)
        : syncStatusLabel(activeSyncStatus, syncError);
  const badgeClassStatus = overallStatus
    ? OVERALL_BADGE_CLASS_STATUS[overallStatus] || activeSyncStatus
    : activeSyncStatus;
  const cacheNotice = failureReason
    ? `Showing cached data — ${failureReason.charAt(0).toLowerCase()}${failureReason.slice(1)}.`
    : isSyncActive
      ? "Showing cached GitHub data while updates are checked."
      : "Showing cached GitHub data that may be out of date.";

  return (
    <SiteLayout showFooter={false}>
      <main className="min-h-[calc(100vh-73px)] bg-[#F4F8FC]">
        <div className="mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8 lg:px-8">

          {/* =================================================
              BACK BUTTON
          ================================================= */}

          <Enter from="-translate-x-3" className="w-fit">
            <Link
              to={`/dashboard?user=${encodeURIComponent(owner)}&section=repositories`}
              className="group inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-blue-700 transition-all duration-200 hover:bg-blue-50 hover:text-blue-900"
            >
              <ArrowLeft
                size={16}
                className="transition-transform duration-200 group-hover:-translate-x-1"
              />

              Back to repositories
            </Link>
          </Enter>

          {/* =================================================
              REPOSITORY HERO
          ================================================= */}

          <Enter delay={80} className="mt-4">
            <header className="relative overflow-hidden rounded-xl border border-[#dbe9f8] bg-white transition-shadow duration-300 hover:shadow-[0_14px_34px_rgba(8,21,47,0.07)]">
              {/* Animated accent line + drifting glow */}
              <span aria-hidden="true" className="animate-pulse [animation-duration:3s] pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#2563EB] via-[#06BCD4] to-[#2563EB]" />
              <div aria-hidden="true" className="animate-pulse [animation-duration:6s] pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#dff6fc] opacity-70 blur-3xl" />

              {repository.cacheStale && overallStatus !== "up_to_date" ? <p className="relative mx-6 mt-5 inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">{cacheNotice}</p> : null}

              <div className="relative p-4 sm:p-7">

                <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">

                  {/* Repository info */}
                  <div className="min-w-0">

                    <Enter delay={160} className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-blue-700">
                        {repository.owner}
                      </span>

                      <span className="text-slate-300">
                        /
                      </span>

                      <span className="text-sm font-medium text-slate-500">
                        repository
                      </span>
                    </Enter>

                    <Enter as="h1" delay={230} className="mt-3 break-words text-2xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
                      {repository.name}
                    </Enter>

                    <Enter delay={300} className="mt-3 flex flex-wrap items-center gap-2">
                      <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${repository.snapshotStatus === "ready" ? "border-emerald-100 bg-emerald-50 text-emerald-700" : repository.snapshotStatus === "failed" ? "border-rose-100 bg-rose-50 text-rose-700" : "border-blue-100 bg-blue-50 text-blue-700"}`}>
                        {repository.snapshotStatus === "ready" ? "Source snapshot cached" : repository.snapshotStatus === "failed" ? "Source snapshot failed" : "Source snapshot syncing"}
                      </span>

                      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors duration-500 ${syncStatusClasses(badgeClassStatus)}`}>
                        <span className="relative flex h-1.5 w-1.5">
                          {isSyncActive && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />}
                          <span className={`relative h-1.5 w-1.5 rounded-full bg-current ${isSyncActive ? "animate-pulse" : ""}`} />
                        </span>
                        {badgeText}
                      </span>

                      {lastSyncedAt ? (
                        <span className="text-xs font-medium text-slate-500">
                          Last synced {formatDateTime(lastSyncedAt)}
                        </span>
                      ) : null}

                      <button
                        type="button"
                        onClick={handleRefresh}
                        disabled={isSyncActive}
                        title="Queue a synchronization check for this repository"
                        className="group/refresh inline-flex items-center gap-1.5 rounded-lg border border-[#dbe9f8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#08152F] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:bg-[#F5FAFF] hover:text-[#2563EB] hover:shadow-sm active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
                      >
                        <RefreshCw size={13} className={isSyncActive ? "animate-spin" : "transition-transform duration-500 group-hover/refresh:rotate-180"} />
                        {isSyncActive ? "Refreshing…" : "Refresh"}
                      </button>
                    </Enter>

                    <Enter as="p" delay={370} className="mt-3 max-w-3xl text-sm leading-7 text-slate-600 sm:text-base">
                      {repository.description ||
                        "No description provided for this repository."}
                    </Enter>

                  </div>

                  <Enter delay={420} className="flex w-full flex-wrap gap-2 sm:w-fit">
                    <a
                      href={repository.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="group relative inline-flex flex-1 items-center justify-center gap-2 overflow-hidden rounded-lg bg-[#2563EB] before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-1/3 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/40 before:to-transparent before:transition-transform before:duration-700 hover:before:translate-x-[400%] px-3.5 py-2.5 text-sm font-semibold text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#06BCD4] hover:text-[#08152F] hover:shadow-lg active:scale-95 sm:flex-none sm:px-4"
                    >
                      <span>Open on GitHub</span>
                      <ExternalLink size={15} className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </a>
                    <a
                      href="#" onClick={e=>{e.preventDefault();downloadSource(repositoryDownloadUrl(owner,repo,"",{branch}),repo+".zip")}}
                      className="group inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-[#dbe9f8] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#08152F] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#2563EB] hover:bg-[#F5FAFF] hover:text-[#2563EB] hover:shadow-md active:scale-95 sm:flex-none sm:px-4"
                    >
                      <Download size={15} className="transition-transform duration-200 group-hover:translate-y-0.5" /> Download repository
                    </a>
                  </Enter>
                </div>

                {/* Stats */}
                <div className="mt-7 grid gap-2 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">

                  <RepositoryStat
                    icon={Star}
                    label={repository.stars === 1 ? "Star" : "Stars"}
                    value={repository.stars}
                    iconClass="text-amber-500"
                    index={0}
                  />

                  <RepositoryStat
                    icon={GitFork}
                    label={repository.forks === 1 ? "Fork" : "Forks"}
                    value={repository.forks}
                    iconClass="text-blue-600"
                    index={1}
                  />

                  <RepositoryStat
                    icon={Eye}
                    label={repository.watchers === 1 ? "Watcher" : "Watchers"}
                    value={repository.watchers}
                    iconClass="text-slate-500"
                    index={2}
                  />

                  <RepositoryStat
                    label="Language"
                    value={
                      repository.language ||
                      "Not reported"
                    }
                    index={3}
                  />

                </div>
              </div>
            </header>
          </Enter>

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
                    onMouseEnter={()=>warmTab(id)} onFocus={()=>warmTab(id)} onMouseLeave={stopWarm} onBlur={stopWarm} onPointerDown={stopWarm}
                    onClick={()=>id==="chat"&&!isRegistered?prompt("chat",()=>setActiveTab(id)):setActiveTab(id)}
                    className={`group relative inline-flex shrink-0 items-center gap-2 px-4 py-3.5 text-sm font-semibold transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${active
                        ? "text-[#08152F]"
                        : "text-slate-500 hover:text-[#2563EB]"
                      }`}
                  >
                    <Icon
                      size={16}
                      className={`transition-all duration-300 ${active
                          ? "scale-110 text-[#2563EB]"
                          : "text-slate-400 group-hover:-rotate-6 group-hover:scale-110 group-hover:text-[#2563EB]"
                        }`}
                    />

                    {label}

                    <span
                      className={`absolute bottom-0 left-0 h-[2px] bg-[#06BCD4] transition-all duration-300 ${active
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
              TAB CONTENT (key remounts so every tab change plays its entrance)
          ================================================= */}

          <Enter key={activeTab}>
            {activeTab === "overview" && (
              <Overview key={uid}
                owner={owner}
                repo={repo}
                branch={branch}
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
              <Suspense fallback={<FeatureFallback className="min-h-[520px]" />}>
                <ArchitecturePanel key={[uid,owner,repo,branch,repository?.activeCommitSHA].join(":")}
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
              </Suspense>
            )}

            {activeTab === "activity" && (
              <ActivityPanel
                owner={owner}
                repo={repo}
                repository={repository}
                branch={branch}
                branches={branches}
              />
            )}

            {activeTab === "analysis" && (
              <Suspense fallback={<FeatureFallback className="min-h-[420px]" />}>
                <AnalysisPanel
                  owner={owner}
                  repo={repo}
                  branch={branch}
                  branches={branches}
                  repository={repository}
                  readme={readme}
                  directoryEntries={directoryEntries}
                  onViewArchitecture={() => setActiveTab("architecture")}
                  onViewCode={(path) => {
                    setActiveTab("code");
                    // Fixed: this previously called an undefined handleSelectFile.
                    if (path) selectFile(path);
                  }}
                />
              </Suspense>
            )}

            {activeTab === "chat" && isRegistered && (
              <Suspense fallback={<FeatureFallback className="min-h-[420px]" />}>
                <ChatPanel key={uid+branch}
                  owner={owner}
                  repo={repo}
                  branch={branch}
                  onViewCode={(path) => {
                    setActiveTab("code");
                    if (path) selectFile(path);
                  }}
                />
              </Suspense>
            )}
          </Enter>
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
  index = 0,
}) {
  const { ref, on: inView, style: enterStyle } = useEntrance(500 + index * 90);
  const isNumber = typeof value === "number";

  return (
    <div
      ref={ref}
      style={enterStyle}
      className={`group/stat flex items-center gap-3 rounded-xl px-3 py-3 transition-all duration-700 ease-out hover:-translate-y-0.5 hover:bg-slate-50 hover:shadow-sm motion-reduce:transition-none ${inView ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"}`}
    >
      {Icon && (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 transition-all duration-200 group-hover/stat:bg-blue-50">
          <Icon
            size={16}
            className={`transition-transform duration-300 group-hover/stat:rotate-12 group-hover/stat:scale-125 ${iconClass}`}
          />
        </div>
      )}

      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
          {label}
        </p>

        <p className="mt-0.5 truncate text-sm font-bold tabular-nums text-slate-800">
          {value === null || value === undefined
            ? "—"
            : isNumber
              ? <CountUp value={value} start={inView} />
              : value}
        </p>
      </div>
    </div>
  );
}

/* =========================================================
   OVERVIEW
   ========================================================= */

function Overview({
  owner,
  repo,
  branch,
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
      repository.size >= 1024
        ? `${(repository.size / 1024).toFixed(1)} MB`
        : `${repository.size || 0} KB`,
    ],
    [
      "Visibility",
      repository.visibility ? capitalize(repository.visibility) : "Public",
    ],
  ];

  return (
    <div className="mt-6 space-y-5">

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(([label, value], index) => (
          <Reveal key={label} delay={index * 90} className="h-full">
            <div className="group relative h-full overflow-hidden rounded-[20px] border border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_10px_28px_rgba(37,99,235,0.1)]">
              <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-gradient-to-r from-[#2563EB] to-[#06BCD4] transition-transform duration-500 group-hover:scale-x-100" />
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 transition-colors group-hover:text-blue-600">
                {label}
              </p>

              <p className="mt-2 truncate text-lg font-extrabold tabular-nums text-slate-950">
                {value}
              </p>
            </div>
          </Reveal>
        ))}
      </div>

      <Reveal delay={150}>
        <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm transition-shadow duration-300 hover:shadow-[0_14px_34px_rgba(8,21,47,0.07)]">
          <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
              Documentation
            </p>

            <h2 className="mt-1 text-lg font-extrabold text-slate-950">
              README
            </h2>
          </div>

          <Suspense fallback={<FeatureFallback className="h-48" />}>
            <ReadmeViewer key={branch}
              result={readme}
              loading={loading}
              error={error}
              owner={owner}
              repo={repo}
              branch={branch}
              commitSha={repository?.activeCommitSHA || branch}
            />
          </Suspense>
        </section>
      </Reveal>
    </div>
  );
}

/* =========================================================
   CODE SECTION — fixed-height IDE workspace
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
  const [viewMode, setViewMode] = useState(() => {
    const saved = safeSessionGetItem(storageKey);
    return ["code", "preview", "split"].includes(saved) ? saved : "code";
  });

  const {isRegistered,prompt}=useAuth();
  const [capability,setCapability]=useState(null);
  useEffect(()=>{
    let live=true;
    if(/\.[cm]?[jt]sx?$/i.test(fileResult?.file?.path||fileResult?.path||""))import("../lib/previewCapability").then(m=>{if(live)setCapability({fileResult,...m.getPreviewCapability(fileResult)})});
    return ()=>{live=false}
  },[fileResult]);
  const preview=capability?.fileResult===fileResult&&capability?capability:{supported:false};

  useEffect(() => {
    if ((!isRegistered||capability?.fileResult===fileResult&&!preview.supported) && viewMode !== "code") {
      setViewMode("code");
    }
  }, [preview.supported,viewMode,isRegistered,capability,fileResult]);

  useEffect(() => {
    safeSessionSetItem(storageKey, viewMode);
  }, [storageKey, viewMode]);

  function changeViewMode(mode) {
    if(mode!=="code"&&!isRegistered)return prompt("preview",()=>setViewMode(mode));
    setViewMode(mode);
  }

  const downloadFileUrl = selectedPath
    ? repositoryDownloadUrl(owner, repo, "file", {
      path: selectedPath,
      branch,
    })
    : null;

  const showCode = viewMode === "code" || viewMode === "split";
  const showPreview = isRegistered && preview.supported && (viewMode === "preview" || viewMode === "split");

  return (
    <section className="mt-6 min-w-0">
      {/* Workspace controls */}
      <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-h-6 min-w-0 flex-1 text-sm text-slate-500">
          {breadcrumbs.length ? (
            <div className="flex min-w-0 flex-wrap items-center gap-y-1">
              {breadcrumbs.map((item, index) => (
                <span
                  key={`${item}-${index}`}
                  className={`${index === breadcrumbs.length - 1 ? "font-bold text-slate-800" : "text-slate-500"}`}
                >
                  {index > 0 && <span className="mx-1.5 text-slate-300">/</span>}
                  {item}
                </span>
              ))}
            </div>
          ) : (
            "Select a file to inspect its source"
          )}
        </div>

        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => setFilesOpen((open) => !open)}
            aria-expanded={filesOpen}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 active:scale-95 sm:flex-none lg:hidden"
          >
            <FolderOpen size={16} />
            {filesOpen ? "Hide files" : "Files"}
          </button>

          <label className="inline-flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:border-blue-200 focus-within:border-blue-400 focus-within:shadow-[0_0_0_4px_rgba(37,99,235,.08)] sm:flex-none">
            <GitBranch size={16} className="text-blue-700" />
            <span className="hidden sm:inline">Branch</span>
            <select
              value={branch}
              onChange={changeBranch}
              className="min-w-0 flex-1 cursor-pointer bg-transparent text-sm font-semibold text-slate-800 outline-none sm:max-w-[150px]"
            >
              {branches.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Code / Preview / Split and download toolbar */}
      {fileResult && !fileLoading && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => changeViewMode("code")}
              aria-pressed={viewMode === "code"}
              className={`rounded-lg px-3 py-1.5 text-sm font-bold transition-all duration-200 active:scale-95 ${viewMode === "code" ? "bg-slate-900 text-white shadow-md" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Code
            </button>

            {preview.supported && (
              <>
                <button
                  type="button"
                  onMouseEnter={()=>isRegistered&&featureIntent("preview")} onClick={() => changeViewMode("preview")}
                  aria-pressed={viewMode === "preview"}
                  className={`rounded-lg px-3 py-1.5 text-sm font-bold transition-all duration-200 active:scale-95 ${viewMode === "preview" ? "bg-blue-700 text-white shadow-md" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  Preview
                </button>

                <button
                  type="button"
                  onClick={() => changeViewMode("split")}
                  aria-pressed={viewMode === "split"}
                  className={`rounded-lg px-3 py-1.5 text-sm font-bold transition-all duration-200 active:scale-95 ${viewMode === "split" ? "bg-blue-700 text-white shadow-md" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  Split
                </button>
              </>
            )}
          </div>

          {downloadFileUrl && (
            <a
              href="#" onClick={e=>{e.preventDefault();downloadSource(downloadFileUrl,selectedPath.split("/").pop())}}
              className="group inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold text-slate-600 transition-all duration-200 hover:bg-blue-50 hover:text-blue-700 active:scale-95"
            >
              <Download size={15} className="transition-transform duration-200 group-hover:translate-y-0.5" /> Download
            </a>
          )}
        </div>
      )}

      {/* Fixed-height IDE workspace. All panes scroll internally. */}
      <div className="flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white shadow-[0_18px_45px_rgba(15,23,42,0.12)] sm:rounded-[24px] lg:grid lg:h-[72vh] lg:min-h-[520px] lg:max-h-[760px] lg:grid-cols-[300px_minmax(0,1fr)] lg:items-stretch">
        {/* File explorer: dark background continues to the bottom of the pane. */}
        <aside
          className={`${filesOpen ? "flex" : "hidden"} h-[34vh] min-h-[220px] max-h-[320px] min-w-0 flex-col overflow-hidden border-b border-slate-700 bg-[#161b22] lg:flex lg:h-full lg:min-h-0 lg:max-h-none lg:border-b-0 lg:border-r`}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/5 px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Explorer
            </p>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
              Files
            </span>
          </div>

          {/* Scroll the tree only; keep the explorer header fixed. */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#161b22] p-2 [scrollbar-color:#475569_#161b22] [scrollbar-width:thin]">
            <Suspense fallback={<FeatureFallback/>}><FileTree
              items={directoryEntries[""] || []}
              loading={loadingPaths.has("")}
              error={treeError}
              expandedPaths={expandedPaths}
              directoryEntries={directoryEntries}
              loadingPaths={loadingPaths}
              selectedPath={selectedPath}
              onToggleFolder={toggleFolder}
              onSelectFile={selectFile}
              onDownloadFolder={(path) => {
                downloadSource(
                  repositoryDownloadUrl(owner, repo, "folder", { path, branch }),path.split("/").pop()+".zip"
                );
              }}
            /></Suspense>
          </div>
        </aside>

        {/* Right workspace column. key replays a quick fade whenever the file changes. */}
        <div className="h-[62svh] min-h-[360px] max-h-[620px] min-w-0 overflow-hidden bg-white sm:h-[72vh] sm:min-h-[520px] sm:max-h-[760px] lg:h-full lg:min-h-0 lg:max-h-none">
          <Suspense fallback={<FeatureFallback className="h-full min-h-[360px] rounded-none" />}>
            <Enter key={`${selectedPath}:${viewMode}`} duration="duration-300" from="scale-[0.985]" className="h-full">
            {viewMode === "split" && showCode && showPreview ? (
              <div className="grid h-full min-h-0 min-w-0 grid-cols-1 overflow-hidden lg:grid-cols-2">
                <div className="h-[50%] min-h-0 min-w-0 overflow-hidden lg:h-full">
                  <CodeViewer
                    fileResult={fileResult}
                    loading={fileLoading}
                    error={fileError}
                    fillHeight
                  />
                </div>

                <div className="h-[50%] min-h-0 min-w-0 overflow-hidden border-t border-slate-200 lg:h-full lg:border-l lg:border-t-0">
                  <LivePreview
                    fileResult={fileResult}
                    owner={owner}
                    repo={repo}
                    branch={branch}
                    onOpenCode={() => changeViewMode("code")}
                    onViewArchitecture={onViewArchitecture}
                    fillHeight
                  />
                </div>
              </div>
            ) : showPreview ? (
              <LivePreview
                fileResult={fileResult}
                owner={owner}
                repo={repo}
                branch={branch}
                onOpenCode={() => changeViewMode("code")}
                onViewArchitecture={onViewArchitecture}
                fillHeight
              />
            ) : (
              <CodeViewer
                fileResult={fileResult}
                loading={fileLoading}
                error={fileError}
                fillHeight
              />
            )}
            </Enter>
          </Suspense>
        </div>
      </div>
    </section>
  );
}

/* =========================================================
   ACTIVITY PANEL
   ========================================================= */

function inputDate(daysAgo = 0) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function formatDateTime(value) {
  if (!value) return "Unknown";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

function activityDay(value) {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

function buildHeatmap(days, since, until) {
  const counts = new Map(days.map((day) => [day.date, day.count]));
  const end = activityDay(until) || new Date();
  const start = activityDay(since) || new Date(end.getTime() - 364 * 24 * 60 * 60 * 1000);
  const first = new Date(start);
  first.setUTCDate(first.getUTCDate() - first.getUTCDay());
  const cells = [];
  for (const date = new Date(first); date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10);
    cells.push({ date: key, count: date < start ? null : (counts.get(key) || 0) });
  }
  return cells;
}

function ActivityPanel({ owner, repo, repository, branch, branches }) {
  const [form, setForm] = useState(() => ({ branch: branch || "", contributor: "", since: inputDate(364), until: inputDate() }));
  const [filters, setFilters] = useState(() => ({ branch: branch || "", contributor: "", since: inputDate(364), until: inputDate(), page: 1 }));
  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState("Retrieving repository details…");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [expanded, setExpanded] = useState(new Set());

  useEffect(() => {
    setForm((current) => current.branch ? current : { ...current, branch: branch || "" });
    setFilters((current) => current.branch ? current : { ...current, branch: branch || "" });
  }, [branch]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchRepositoryActivity(owner, repo, filters, { signal: controller.signal })
      .then((result) => {
        setActivity(result);
        setExpanded(new Set());
      })
      .catch((loadError) => {
        if (loadError.name !== "AbortError") setError(getProfileErrorMessage(loadError, "Unable to load repository activity."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [owner, repo, filters, reloadKey]);

  const applyFilters = (event) => {
    event.preventDefault();
    setFilters({ ...form, page: 1 });
  };

  const resetFilters = () => {
    const next = { branch: branch || "", contributor: "", since: inputDate(364), until: inputDate() };
    setForm(next);
    setFilters({ ...next, page: 1 });
  };

  const setPage = (page) => setFilters((current) => ({ ...current, page }));
  const toggleCommit = (sha) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(sha)) next.delete(sha); else next.add(sha);
    return next;
  });

  const summary = activity?.summary;
  const heatmap = buildHeatmap(activity?.days || [], filters.since, filters.until);
  const maxDayCount = Math.max(1, ...(activity?.days || []).map((day) => day.count));
  const groupedCommits = (activity?.commits || []).reduce((groups, commit) => {
    const key = commit.date ? commit.date.slice(0, 10) : "Unknown date";
    (groups[key] ||= []).push(commit);
    return groups;
  }, {});

  // Activity freshness comes from its own tracked sync record, never from
  // the snapshot timestamp, and an empty successful result is distinguished
  // from a failed retrieval.
  const activitySync = activity?.sync || null;
  const activitySyncStatus = activitySync?.syncStatus || "";
  const activityIsStale = activitySync ? activitySync.isStale : Boolean(activity?.cache?.stale);
  let activityChip = null;
  if (activity) {
    if (SYNC_FAILURE_STATUSES.has(activitySyncStatus)) {
      const reason = activitySync?.errorMessage || activitySync?.lastError || "";
      activityChip = {
        text: reason ? `${capitalize(reason)} — showing cached data` : "Activity update failed — showing cached data",
        classes: "border-rose-100 bg-rose-50 text-rose-700",
      };
    } else if (SYNC_ACTIVE_STATUSES.has(activitySyncStatus)) {
      activityChip = { text: "Checking for new activity", classes: "border-blue-100 bg-blue-50 text-blue-700", pulse: true };
    } else if (activitySync?.lastSuccessfulSyncAt && !activityIsStale) {
      if (!activity.commits?.length && activity.summary?.totalCommits === 0) {
        activityChip = { text: "No repository activity found", classes: "border-slate-200 bg-slate-50 text-slate-600" };
      } else {
        const updatedAt = new Date(activitySync.lastSuccessfulSyncAt).getTime();
        const justNow = Number.isFinite(updatedAt) && Date.now() - updatedAt < 60_000;
        activityChip = {
          text: justNow ? "Activity updated just now" : `Activity updated on ${formatDate(activitySync.lastSuccessfulSyncAt)}`,
          classes: "border-emerald-100 bg-emerald-50 text-emerald-700",
        };
      }
    } else if (activityIsStale) {
      activityChip = { text: "Showing cached activity — refresh pending", classes: "border-amber-200 bg-amber-50 text-amber-800" };
    }
  }

  return (
    <section className="mt-6 space-y-6">
      <div className="relative overflow-hidden rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm transition-shadow duration-300 hover:shadow-[0_14px_34px_rgba(8,21,47,0.07)] sm:p-6">
        <div aria-hidden="true" className="animate-pulse [animation-duration:6s] pointer-events-none absolute -right-20 -top-24 h-52 w-52 rounded-full bg-blue-100/60 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 transition-transform duration-300 hover:rotate-6 hover:scale-110"><CalendarDays className="text-blue-700" size={21} /></div>
            <h2 className="mt-4 text-2xl font-extrabold text-slate-950">Repository activity</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">Commit history from GitHub for {repository.fullName || `${owner}/${repo}`}.</p>
          </div>
          {activityChip ? (
            <span className={`inline-flex items-center gap-1.5 self-start rounded-full border px-3 py-1.5 text-xs font-semibold ${activityChip.classes}`}>
              {activityChip.pulse ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /> : null}
              {activityChip.text}
            </span>
          ) : null}
        </div>

        <form onSubmit={applyFilters} className="relative mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-end">
          <label className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Branch
            <select value={form.branch} onChange={(event) => setForm({ ...form, branch: event.target.value })} className="mt-1.5 h-10 w-full min-w-48 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 outline-none transition-all duration-200 hover:border-blue-200 focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
              <option value="">Default branch</option>
              {branches.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Contributor
            <select value={form.contributor} onChange={(event) => setForm({ ...form, contributor: event.target.value })} className="mt-1.5 h-10 w-full min-w-48 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 outline-none transition-all duration-200 hover:border-blue-200 focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
              <option value="">All contributors</option>
              {(activity?.contributors || []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="submit" className="h-10 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-800 hover:shadow-md active:scale-95">Apply</button>
            <button type="button" onClick={resetFilters} className="h-10 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-600 transition-all duration-200 hover:-translate-y-0.5 hover:bg-slate-50 active:scale-95">Reset</button>
          </div>
        </form>
      </div>

      {loading && !activity ? <ActivitySkeleton /> : null}
      {error ? <ErrorState title="Activity unavailable" message={error} onRetry={() => setReloadKey((key) => key + 1)} /> : null}

      {activity && !error ? <>
        <p className="rounded-2xl border border-blue-100 bg-blue-50/60 px-5 py-4 text-sm leading-6 text-slate-700">A live view of the last 12 months of commits on {filters.branch || "the default branch"}{filters.contributor ? ` by ${filters.contributor}` : ""}.</p>
        {activity.historyTruncated ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">GitHub returned the first 5,000 commits for this filter. Apply a branch or contributor filter for complete totals.</p> : null}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <ActivityStat icon={FileCode2} label="Total commits" value={summary.totalCommits} index={0} />
          <ActivityStat icon={CalendarDays} label="Active days" value={summary.activeDays} index={1} />
          <ActivityStat icon={Users} label="Contributors" value={summary.contributors} index={2} />
          <ActivityStat icon={GitBranch} label="Last commit" value={summary.lastCommit ? formatDate(summary.lastCommit) : "None"} small index={3} />
        </div>

        <Reveal>
          <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm transition-shadow duration-300 hover:shadow-[0_14px_34px_rgba(8,21,47,0.07)] sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-slate-950">Contribution activity</h3>
                <p className="mt-1 text-sm text-slate-500">{summary.totalCommits.toLocaleString()} commits across {summary.activeDays.toLocaleString()} active days.</p>
              </div>
              <div className="flex items-center gap-1 text-xs text-slate-500">
                <span>Less</span>
                {[0, 1, 2, 3, 4].map((level) => <span key={level} className={`h-3 w-3 rounded-sm ${heatmapClass(level)}`} />)}
                <span>More</span>
              </div>
            </div>
            <div className="mt-5 overflow-x-auto pb-1">
              <Heatmap cells={heatmap} maxDayCount={maxDayCount} />
            </div>
          </div>
        </Reveal>

        {!activity.commits.length ? <EmptyState title="No commits found" message="Try a different branch or contributor." /> : (
          <Reveal>
            <div className="flex h-[560px] flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm sm:h-[680px]">
              <div className="shrink-0 border-b border-slate-100 px-5 py-5 sm:px-6">
                <h3 className="text-lg font-extrabold text-slate-950">Commits</h3>
                <p className="mt-1 text-sm text-slate-500">Newest first. Expand a commit to review its changed files.</p>
              </div>
              <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                {Object.entries(groupedCommits).map(([date, commits], groupIndex) => (
                  <Enter key={date} trigger="view" delay={stagger(groupIndex, 80, 6)} className="px-5 py-5 sm:px-6">
                    <h4 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-slate-500">{date === "Unknown date" ? date : formatDate(date)}</h4>
                    <div className="space-y-3">
                      {commits.map((commit) => <CommitRow key={commit.sha} commit={commit} open={expanded.has(commit.sha)} onToggle={() => toggleCommit(commit.sha)} />)}
                    </div>
                  </Enter>
                ))}
              </div>
              {activity.pagination.totalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4 sm:px-6">
                  <span className="text-sm text-slate-500">Page {activity.pagination.page} of {activity.pagination.totalPages}</span>
                  <div className="flex gap-2">
                    <button type="button" disabled={!activity.pagination.hasPreviousPage || loading} onClick={() => setPage(filters.page - 1)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 transition-all duration-200 hover:-translate-x-0.5 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-x-0 disabled:hover:border-slate-200 disabled:hover:bg-transparent disabled:hover:text-slate-700">Previous</button>
                    <button type="button" disabled={!activity.pagination.hasNextPage || loading} onClick={() => setPage(filters.page + 1)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 transition-all duration-200 hover:translate-x-0.5 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-x-0 disabled:hover:border-slate-200 disabled:hover:bg-transparent disabled:hover:text-slate-700">Next</button>
                  </div>
                </div>
              ) : null}
            </div>
          </Reveal>
        )}
      </> : null}
    </section>
  );
}

function heatmapClass(level) {
  return ["bg-slate-100", "bg-emerald-200", "bg-emerald-300", "bg-emerald-500", "bg-emerald-700"][Math.max(0, Math.min(4, level))];
}

function Heatmap({ cells, maxDayCount }) {
  const [ref, inView] = useInView();
  const [settled, setSettled] = useState(false);

  // Drop the wave delay once it has played so hover scaling stays instant.
  useEffect(() => {
    if (!inView) return undefined;
    const timer = window.setTimeout(() => setSettled(true), 1600);
    return () => window.clearTimeout(timer);
  }, [inView]);

  return (
    <div ref={ref} className="grid min-w-[720px] w-full grid-flow-col grid-rows-7 auto-cols-fr gap-1.5" aria-label="GitHub-style commit heatmap">
      {cells.map((cell, index) => (
        <span
          key={cell.date}
          title={cell.count === null ? "Outside selected range" : `${cell.count} commit${cell.count === 1 ? "" : "s"} on ${formatDate(cell.date)}`}
          style={cell.count === null || settled ? undefined : { transitionDelay: `${Math.min(Math.floor(index / 7) * 12, 700)}ms` }}
          className={`aspect-square w-full rounded-[4px] ${cell.count === null
              ? "bg-transparent"
              : `transition-all duration-500 hover:z-10 hover:scale-150 hover:shadow-md motion-reduce:transition-none ${inView ? "scale-100 opacity-100" : "scale-[0.3] opacity-0"} ${heatmapClass(Math.ceil((cell.count / maxDayCount) * 4))}`
            }`}
        />
      ))}
    </div>
  );
}

function ActivityStat({ icon: Icon, label, value, small = false, index = 0 }) {
  const { ref, on: inView, style: enterStyle } = useEntrance(index * 90);
  const isNumber = typeof value === "number";
  return (
    <div
      ref={ref}
      style={enterStyle}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-700 ease-out hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_10px_28px_rgba(37,99,235,0.1)] motion-reduce:transition-none ${inView ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0"}`}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-gradient-to-r from-[#2563EB] to-[#06BCD4] transition-transform duration-500 group-hover:scale-x-100" />
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110"><Icon size={18} /></span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">{label}</p>
          <p className={`mt-0.5 truncate font-extrabold tabular-nums text-slate-950 ${small ? "text-base" : "text-2xl"}`}>
            {isNumber ? <CountUp value={value} start={inView} /> : value}
          </p>
        </div>
      </div>
    </div>
  );
}

function ActivitySkeleton() {
  return <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-24 rounded-2xl" />)}</div><Skeleton className="h-48 rounded-[24px]" /><Skeleton className="h-80 rounded-[24px]" /></>;
}

function CommitRow({ commit, open, onToggle }) {
  return (
    <article className={`group rounded-xl border bg-slate-50/60 p-4 transition-all duration-200 hover:border-blue-200 hover:bg-white hover:shadow-sm ${open ? "border-blue-200 bg-white shadow-sm" : "border-slate-200"}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="break-words font-semibold text-slate-900">{commit.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            {commit.author.avatarUrl ? <img src={commit.author.avatarUrl} alt="" className="h-5 w-5 rounded-full transition-transform duration-200 group-hover:scale-125" /> : null}
            <span>{commit.author.name}</span>
            <span>{formatDateTime(commit.date)}</span>
            <code className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-slate-700">{commit.shortSha}</code>
          </div>
        </div>
        <button type="button" onClick={onToggle} aria-expanded={open} className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition-all duration-200 hover:border-blue-200 hover:text-blue-700 active:scale-95">
          {open ? <>Hide details <ChevronUp size={15} /></> : <>View changes <ChevronDown size={15} /></>}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
        <span className="text-slate-600">{commit.changedFiles} file{commit.changedFiles === 1 ? "" : "s"} changed</span>
        <span className="inline-flex items-center gap-1 text-emerald-700"><Plus size={13} />{commit.additions}</span>
        <span className="inline-flex items-center gap-1 text-rose-700"><Minus size={13} />{commit.deletions}</span>
      </div>
      {open ? (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white">
            {commit.files.length ? commit.files.map((file, index) => (
              <div key={file.filename} className="flex items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 text-xs transition-colors last:border-0 hover:bg-blue-50/50">
                <code className="min-w-0 break-all text-slate-700">{file.filename}</code>
                <span className="shrink-0 text-slate-500">+{file.additions} −{file.deletions}</span>
              </div>
            )) : <p className="px-3 py-3 text-sm text-slate-500">No changed file details are available from GitHub.</p>}
          </div>
          {commit.htmlUrl ? (
            <a href={commit.htmlUrl} target="_blank" rel="noreferrer" className="group/link mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-blue-700 transition-colors hover:text-blue-900">
              View commit on GitHub <ExternalLink size={14} className="transition-transform duration-200 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
            </a>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
