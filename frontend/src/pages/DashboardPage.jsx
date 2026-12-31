import {mapProfileToCard} from "../lib/githubApi";
import {useSearch} from "../lib/useSearch";
import {useAuth} from "../components/Auth";
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Code2,
  ExternalLink,
  FolderGit2,
  Search,
  SlidersHorizontal,
  Star,
  Users,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import DashboardSidebar from "../components/DashboardSidebar";
import RepositoryCard from "../components/RepositoryCard";
import SiteLayout from "../components/SiteLayout";
import {
  EmptyState,
  ErrorState,
  SectionSkeleton,
  Skeleton,
} from "../components/UIStates";
import { fetchProfileCard, fetchRepositories } from "../lib/githubApi";
import { getProfileErrorMessage } from "../lib/profileErrors";

const LanguagePieChart = lazy(() => import("../components/LanguagePieChart"));

const COLORS = ["#08152F", "#174A91", "#2563EB", "#06BCD4", "#93C5FD"];
const COLOR_MARKERS = ["bg-[#08152F]", "bg-[#174A91]", "bg-[#2563EB]", "bg-[#06BCD4]", "bg-[#93C5FD]"];
const PANEL =
  "rounded-2xl border border-[#d9e5f2] bg-white shadow-[0_4px_18px_rgba(8,21,47,0.045)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_14px_30px_rgba(8,21,47,0.075)] motion-reduce:transition-none";
const EYEBROW = "text-[10px] font-bold uppercase tracking-[0.19em] text-[#174A91]";
const DASHBOARD_SECTIONS = new Set(["overview", "repositories", "activity", "languages"]);

/* ─── Animation helpers (Tailwind utilities only) ─── */
const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return mounted;
}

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

// Counts from the previous value to the new one, so filters don't flicker back to 0.
function CountUp({ value, start = true, duration = 1100 }) {
  const target = number(value);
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

// "Updated" ordering follows the last code push (pushed_at), with the
// metadata timestamp only as a fallback for repositories never pushed to.
const lastPushTime = (repo) => new Date(repo.pushedAt || repo.pushed_at || repo.updatedAt || repo.updated_at || 0).getTime() || 0;

const sorters = {
  updated: (a, b) => lastPushTime(b) - lastPushTime(a),
  oldest: (a, b) => lastPushTime(a) - lastPushTime(b),
  az: (a, b) => (a.name || "").localeCompare(b.name || ""),
  za: (a, b) => (b.name || "").localeCompare(a.name || ""),
  stars: (a, b) => Number(b.stars || b.stargazers_count || 0) - Number(a.stars || a.stargazers_count || 0),
  forks: (a, b) => Number(b.forks || b.forks_count || 0) - Number(a.forks || a.forks_count || 0),
};

function formatDate(value) {
  if (!value) return "Unknown date";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

function number(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function formatMetricValue(value) {
  return number(value).toLocaleString();
}

// Staggered entrance for items in a list or grid (capped so long lists stay snappy).
const stagger = (index, step = 70, max = 10) => Math.min(index, max) * step;

export default function DashboardPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const selectedUser = searchParams.get("user") || "octocat";
  const [retry,setRetry]=useState(0);
  const requestedSection = searchParams.get("section");

  const [profile, setProfile] = useState(null);
  const [repositories, setRepositories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState("Fetching GitHub profile information...");
  const [repositoriesLoading, setRepositoriesLoading] = useState(true);
  const [error, setError] = useState("");
  const [repositoriesError, setRepositoriesError] = useState("");
  const [activeSection, setActiveSection] = useState(() => (
    DASHBOARD_SECTIONS.has(requestedSection) ? requestedSection : "overview"
  ));
  const [repoQuery, setRepoQuery] = useState("");
  const [language, setLanguage] = useState("All");
  const [sort, setSort] = useState("updated");
  const [whyOpen, setWhyOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickUsername, setQuickUsername] = useState("");
  const [quickSearchError, setQuickSearchError] = useState("");
  const quickSearchInputRef = useRef(null);

  useEffect(() => {
    if (!quickSearchOpen) return undefined;
    const focusTimer = window.setTimeout(() => {
      quickSearchInputRef.current?.focus();
    }, 20);
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setQuickSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [quickSearchOpen]);

  const [searching,submit]=useSearch(setQuickSearchError,data=>{
    setQuickSearchOpen(false);
    setQuickUsername("");
    if(selectedUser.toLowerCase()===data.login.toLowerCase()){setProfile(mapProfileToCard(data));setError("");setRetry(n=>n+1)}
  })
  const handleQuickSearchSubmit = (event) => {
    event.preventDefault();
    const clean = quickUsername.trim().replace(/^@/, "");
    if (!clean) {
      setQuickSearchError("Please enter a GitHub username.");
      return;
    }
    if (!/^[a-zA-Z0-9-]+$/.test(clean)) {
      setQuickSearchError("Please enter a valid GitHub username.");
      return;
    }
    submit(clean);
  };

  useEffect(() => {
    if (profile?.syncStatus !== "syncing") return undefined;
    let live = true;
    const timer = window.setTimeout(() => {
      fetchProfileCard(selectedUser, { force: true })
        .then((fresh) => {
          if (live && fresh) setProfile(fresh);
        })
        .catch(() => { });
    }, 2500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [profile?.syncStatus, selectedUser]);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadingMessage("Fetching GitHub profile…");
    const slow=window.setTimeout(()=>{if(live)setLoadingMessage("This is taking a little longer than expected.")},8000);
    setError("");
    setProfile(null);

    fetchProfileCard(selectedUser, {
      signal: controller.signal,
      onStatus: (status) => {
        if (live && status?.message) setLoadingMessage(status.message);
      },
    })
      .then((data) => {
        if (live) setProfile(data);
      })
      .catch((loadError) => {
        if (live && loadError?.name !== "AbortError") {
          setError(
            getProfileErrorMessage(
              loadError,
              "Unable to load this GitHub profile right now."
            )
          );
        }
      })
      .finally(() => {
        window.clearTimeout(slow);
        if (live) setLoading(false);
      });

    return () => {
      live = false;
      window.clearTimeout(slow);
      controller.abort();
    };
  }, [selectedUser,retry]);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setRepositoriesLoading(true);
    setRepositoriesError("");
    setRepositories([]);

    fetchRepositories(selectedUser, { signal: controller.signal })
      .then((data) => {
        if (live) setRepositories(Array.isArray(data) ? data : []);
      })
      .catch((loadError) => {
        if (live && loadError?.name !== "AbortError") {
          setRepositoriesError(
            getProfileErrorMessage(
              loadError,
              "Unable to load repositories right now."
            )
          );
        }
      })
      .finally(() => {
        if (live) setRepositoriesLoading(false);
      });

    return () => {
      live = false;
      controller.abort();
    };
  }, [selectedUser,retry]);

  const languages = useMemo(
    () => [
      "All",
      ...new Set(repositories.map((repo) => repo.language).filter(Boolean)),
    ],
    [repositories]
  );

  const filteredRepositories = useMemo(() => {
    const search = repoQuery.trim().toLowerCase();
    return repositories
      .filter((repo) => {
        const matchesLanguage = language === "All" || repo.language === language;
        const searchable = `${repo.name || ""} ${repo.description || ""}`.toLowerCase();
        return matchesLanguage && searchable.includes(search);
      })
      .sort(sorters[sort] || sorters.updated);
  }, [repositories, language, repoQuery, sort]);

  const repoLanguageCount = useMemo(
    () =>
      repositories.reduce((counts, repo) => {
        if (repo.language) counts[repo.language] = (counts[repo.language] || 0) + 1;
        return counts;
      }, {}),
    [repositories]
  );

  const recent = useMemo(
    () => [...repositories].sort(sorters.updated).slice(0, 3),
    [repositories]
  );

  const changeSection = (section) => {
    if (section === "compare") {
      navigate("/compare");
      return;
    }
    setActiveSection(section);
    setWhyOpen(false);

    // Reset scroll position so the new section starts at the top
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const mainEl = document.getElementById("main-content");
    if (mainEl) mainEl.scrollTop = 0;
  };

  let content;
  if (error) {
    content = (
      <ErrorState
        title="Profile unavailable"
        message={quickSearchError||error}
        onRetry={() => /search/i.test(error)?submit(selectedUser):setRetry(n=>n+1)}
      />
    );
  } else if (activeSection === "overview") {
    content = (
      <Overview
        profile={profile}
        repositoriesLoading={repositoriesLoading}
        repositoriesError={repositoriesError}
        recent={recent}
        whyOpen={whyOpen}
        setWhyOpen={setWhyOpen}
      />
    );
  } else if (activeSection === "repositories") {
    content = (
      <Repositories
        loading={repositoriesLoading}
        error={repositoriesError}
        repositories={filteredRepositories}
        total={repositories.length}
        query={repoQuery}
        setQuery={setRepoQuery}
        language={language}
        setLanguage={setLanguage}
        languages={languages}
        sort={sort}
        setSort={setSort}
      />
    );
  } else if (activeSection === "activity") {
    content = (
      <ActivityPanel
        profile={profile}
        repositories={repositories}
        loading={repositoriesLoading}
      />
    );
  } else {
    content = <LanguagesPanel profile={profile} count={repoLanguageCount} />;
  }

  return (
    <SiteLayout showFooter={false}>
      {/* Break out of SiteLayout's centered content wrapper so the dashboard
          can use the full viewport width and begin directly below the navbar. */}
      <div className="relative left-1/2 -mt-6 w-screen max-w-[100vw] -translate-x-1/2 overflow-x-clip bg-[#f5faff]">
        <div className="flex min-h-[calc(100svh-80px)] w-full flex-col items-start gap-0 lg:flex-row">
          <DashboardSidebar
            activeSection={activeSection}
            onChange={changeSection}
            githubUrl={profile?.profileUrl}
            avatarUrl={profile?.avatar}
            username={profile?.username || selectedUser}
            displayName={profile?.name}
          />

          <main id="main-content" className="w-full min-w-0 flex-1 px-3 py-4 sm:px-5 sm:py-5 lg:px-7 lg:py-6">
            <PageHeader
              profile={profile}
              selectedUser={selectedUser}
              searching={searching} quickSearchOpen={quickSearchOpen}
              setQuickSearchOpen={setQuickSearchOpen}
              quickUsername={quickUsername}
              setQuickUsername={setQuickUsername}
              quickSearchError={quickSearchError}
              setQuickSearchError={setQuickSearchError}
              quickSearchInputRef={quickSearchInputRef}
              onSubmit={handleQuickSearchSubmit}
            />

            {/* key remounts the section so every tab change plays its entrance */}
            {loading ? <DashboardLoading message={loadingMessage} /> : <Enter key={activeSection}>{content}</Enter>}
          </main>
        </div>
      </div>
    </SiteLayout>
  );
}

function PageHeader({
  profile,
  selectedUser,
  searching, quickSearchOpen,
  setQuickSearchOpen,
  quickUsername,
  setQuickUsername,
  quickSearchError,
  setQuickSearchError,
  quickSearchInputRef,
  onSubmit,
}) {
  const syncing = profile?.syncStatus === "syncing";
  const mounted = useMounted();

  return (
    <div className="relative mb-5 flex flex-col justify-between gap-4 border-b border-[#d9e5f2] pb-5 sm:flex-row sm:items-end">
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-[-1px] left-0 h-px origin-left bg-gradient-to-r from-[#06BCD4] via-[#2563EB] to-transparent transition-all duration-[1400ms] ease-out ${mounted ? "w-full" : "w-0"}`}
      />
      <div className="min-w-0">
        <Enter className="flex items-center gap-2">
          <span className={`h-1 rounded-full bg-[#06BCD4] transition-all duration-1000 ease-out ${mounted ? "w-7" : "w-0"}`} />
          <p className={EYEBROW}>Developer intelligence</p>
        </Enter>
        <Enter delay={90}>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#08152f] sm:text-3xl">
            Developer overview
          </h1>
        </Enter>
        <Enter delay={180}>
          <p className="mt-1 text-sm text-slate-500">
            Public GitHub profile analysis for{" "}
            <span className="bg-gradient-to-r from-blue-600 to-cyan-500 bg-clip-text font-semibold text-transparent">@{selectedUser}</span>
          </p>
        </Enter>
        {profile && (
          <Enter delay={270} className="mt-3 inline-block">
            <p
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${profile.cacheStale ? "border-amber-200 bg-amber-50 text-amber-800" : "border-blue-100 bg-blue-50 text-blue-800"}`}
            >
              <span className="relative flex h-1.5 w-1.5">
                {syncing && (
                  <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${profile.cacheStale ? "bg-amber-400" : "bg-blue-400"}`} />
                )}
                <span className={`relative h-1.5 w-1.5 rounded-full ${profile.cacheStale ? "bg-amber-500" : "bg-blue-500"}`} />
              </span>
              {profile.syncStatus === "syncing" ? "Syncing cached GitHub data" : profile.syncStatus === "cached" ? "Cached GitHub data" : profile.syncStatus === "failed" ? "Stale cached data — GitHub sync failed" : profile.syncStatus === "stale" ? "Stale cached GitHub data" : "GitHub data updated"}
            </p>
          </Enter>
        )}
      </div>

      <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:items-end">
        {!quickSearchOpen ? (
          <Enter delay={200} from="translate-y-2" className="w-fit">
            <button
              type="button"
              onClick={() => {
                setQuickUsername("");
                setQuickSearchError("");
                setQuickSearchOpen(true);
              }}
              className="group inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-[#cbd9e9] bg-white px-4 py-2.5 text-sm font-semibold text-[#08152f] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#2563EB] hover:text-[#2563EB] hover:shadow-md active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4] focus-visible:ring-offset-2"
            >
              <Search size={16} aria-hidden="true" className="transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-110" />
              Search another user
            </button>
          </Enter>
        ) : (
          <Enter from="translate-x-3 scale-95" duration="duration-300" className="w-full sm:w-auto">
            <form
              onSubmit={onSubmit}
              noValidate
              className="flex h-11 w-full items-center gap-2 rounded-lg border border-[#cbd9e9] bg-white px-3 shadow-sm transition-all duration-300 focus-within:border-[#2563EB] focus-within:shadow-[0_0_0_4px_rgba(6,188,212,.14)] sm:w-[320px]"
            >
              <Search size={16} className="shrink-0 text-[#2563EB]" aria-hidden="true" />
              <input
                ref={quickSearchInputRef}
                id="quick-user-search-input"
                type="text"
                value={quickUsername}
                onChange={(event) => {
                  setQuickUsername(event.target.value);
                  if (quickSearchError) setQuickSearchError("");
                }}
                placeholder="GitHub username"
                aria-label="Search GitHub username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(quickSearchError)}
                aria-describedby={quickSearchError ? "quick-user-search-error" : undefined}
                className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-[#08152f] outline-none placeholder:text-slate-400 focus:outline-none focus:ring-0"
              />
              <button
                type="submit" disabled={searching} aria-busy={searching}
                aria-label="Search"
                className="group flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#2563EB] text-white transition-all duration-200 hover:bg-[#08152f] active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4]"
              >
                <ArrowUpRight size={15} aria-hidden="true" className="transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickSearchOpen(false);
                  setQuickSearchError("");
                }}
                aria-label="Close search"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-all duration-200 hover:rotate-90 hover:bg-slate-100 hover:text-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </form>
          </Enter>
        )}
        {quickSearchOpen && quickSearchError && (
          <Enter from="-translate-y-1" duration="duration-300">
            <p id="quick-user-search-error" role="alert" className="text-xs font-medium text-red-600">
              {quickSearchError}
            </p>
          </Enter>
        )}
      </div>
    </div>
  );
}

function DashboardLoading({ message = "Fetching GitHub profile information..." }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 rounded-xl border border-[#dbe9f8] bg-white px-4 py-3 text-xs font-semibold text-[#08152f] shadow-sm">
        <span className="h-2 w-2 animate-pulse rounded-full bg-[#2563EB]" aria-hidden="true" />
        <span>{message}</span>
      </div>
      <Skeleton className="h-40 rounded-2xl" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className="h-32 rounded-2xl" />
        ))}
      </div>
      <SectionSkeleton cards={3} />
    </div>
  );
}

function Overview({
  profile,
  repositoriesLoading,
  repositoriesError,
  recent,
  whyOpen,
  setWhyOpen,
}) {
  if (!profile) return null;

  const stats = [
    { icon: FolderGit2, label: "Repositories", value: profile.repos },
    { icon: Users, label: "Followers", value: profile.followers },
    { icon: Users, label: "Following", value: profile.following },
    { icon: Activity, label: "Activity score", value: profile.activityScore },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      <ProfileCard profile={profile} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat, index) => (
          <StatCard key={stat.label} {...stat} index={index} />
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[0.92fr_1.08fr]">
        <Reveal><DnaPanel profile={profile} open={whyOpen} setOpen={setWhyOpen} /></Reveal>
        <Reveal delay={120}><LanguageSummary profile={profile} /></Reveal>
      </div>

      <section>
        <Reveal className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className={EYEBROW}>Repository intelligence</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
              Recent repositories
            </h2>
          </div>
          <p className="text-xs font-medium text-slate-400">Latest public projects</p>
        </Reveal>

        {repositoriesLoading ? (
          <SectionSkeleton cards={3} />
        ) : repositoriesError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
            {repositoriesError}
          </div>
        ) : !recent.length ? (
          <EmptyState
            title="No public repositories found"
            message="This GitHub account does not currently have public repositories."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {recent.map((repository, index) => (
              <Reveal key={repository.id || repository.fullName || repository.name} delay={index * 110} className="h-full">
                <RepositoryCard repository={repository} />
              </Reveal>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ProfileCard({ profile }) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const displayName = profile.name || profile.username || "GitHub developer";

  return (
    <section className="group relative overflow-hidden before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-1/3 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/50 before:to-transparent before:transition-transform before:duration-1000 hover:before:translate-x-[400%] rounded-2xl border border-[#d9e5f2] border-t-2 border-t-[#06BCD4] bg-white p-5 shadow-[0_6px_24px_rgba(8,21,47,0.05)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_14px_32px_rgba(8,21,47,0.08)] sm:p-6">
      <div className="animate-pulse [animation-duration:6s] pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#dff6fc] opacity-70 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-4">
          {/* Avatar with a slowly rotating gradient ring */}
          <div className="relative h-[82px] w-[82px] shrink-0 overflow-hidden rounded-2xl p-[3px] shadow-md shadow-blue-950/10 transition-transform duration-300 group-hover:scale-[1.04]">
            <span
              aria-hidden="true"
              className="absolute -inset-6 animate-spin bg-[conic-gradient(#08152f,#2563eb,#06bcd4,#08152f)] [animation-duration:6s] motion-reduce:animate-none"
            />
            <div className="relative h-full w-full overflow-hidden rounded-[14px] bg-white">
              {profile.avatar && !avatarFailed ? (
                <img
                  src={profile.avatar}
                  alt={`${displayName} avatar`}
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <ProfileInitial name={displayName} />
              )}
            </div>
          </div>

          <div className="min-w-0">
            <p className={EYEBROW}>Developer profile</p>
            <h2 className="mt-1 truncate text-xl font-extrabold tracking-tight text-[#08152f] sm:text-2xl">
              {displayName}
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-500">@{profile.username}</p>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              {profile.bio || "No public bio available for this GitHub profile."}
            </p>
            {(profile.blog || (profile.socialAccounts && profile.socialAccounts.length > 0)) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {profile.blog && (
                  <a
                    href={profile.blog}
                    target="_blank"
                    rel="noreferrer"
                    className="group/link inline-flex items-center gap-1.5 rounded-md border border-[#dbe9f8] bg-[#F5FAFF] px-2.5 py-1 text-xs font-semibold text-[#08152F] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:text-[#2563EB] hover:shadow-sm"
                  >
                    Website
                    <ExternalLink size={11} className="transition-transform duration-200 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
                  </a>
                )}
                {(profile.socialAccounts || []).map((account, idx) => {
                  const label =
                    account.provider === "linkedin" || /linkedin\.com/i.test(account.url)
                      ? "LinkedIn"
                      : account.provider === "twitter" || /twitter\.com|x\.com/i.test(account.url)
                        ? "X / Twitter"
                        : account.provider
                          ? account.provider.charAt(0).toUpperCase() + account.provider.slice(1)
                          : "Social";
                  return (
                    <a
                      key={`${account.url}-${idx}`}
                      href={account.url}
                      target="_blank"
                      rel="noreferrer"
                      className="group/link inline-flex items-center gap-1.5 rounded-md border border-[#dbe9f8] bg-[#F5FAFF] px-2.5 py-1 text-xs font-semibold text-[#08152F] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:text-[#2563EB] hover:shadow-sm"
                    >
                      {label}
                      <ExternalLink size={11} className="transition-transform duration-200 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {profile.profileUrl && (
          <a
            href={profile.profileUrl}
            target="_blank"
            rel="noreferrer"
            className="group/cta inline-flex w-fit shrink-0 items-center gap-2 rounded-lg bg-[#08152f] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#174A91] hover:shadow-lg active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4] focus-visible:ring-offset-2"
          >
            GitHub profile
            <ExternalLink size={15} className="transition-transform duration-300 group-hover/cta:-translate-y-0.5 group-hover/cta:translate-x-0.5" />
          </a>
        )}
      </div>
    </section>
  );
}

function ProfileInitial({ name }) {
  const initials = (name || "GH")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <span className="flex h-full w-full items-center justify-center bg-[#08152f] text-xl font-bold text-white">
      {initials || "GH"}
    </span>
  );
}

function StatCard({ icon: Icon, label, value, index }) {
  const { ref, on: inView, style: enterStyle } = useEntrance(index * 90);
  const accents = [
    "from-[#08152f] to-[#174A91]",
    "from-[#174A91] to-[#2563EB]",
    "from-[#0284c7] to-[#06BCD4]",
    "from-[#2563EB] to-[#06BCD4]",
  ];
  const accent = accents[index % accents.length];

  return (
    <article
      ref={ref}
      style={enterStyle}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_18px_rgba(15,35,70,0.035)] transition-all duration-700 ease-out hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_14px_30px_rgba(37,99,235,0.09)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-5 ${inView ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
    >
      <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-blue-100/70 blur-2xl transition-transform duration-500 group-hover:scale-150" />
      <div className="relative flex items-start justify-between gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${accent} text-white shadow-md shadow-blue-700/15 transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110`}>
          <Icon size={18} />
        </span>
        <span className="rounded-full border border-slate-100 bg-slate-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 transition-colors duration-300 group-hover:border-blue-100 group-hover:bg-blue-50 group-hover:text-blue-600">
          GitHub
        </span>
      </div>
      <p className="relative mt-5 text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">
        {label}
      </p>
      <p className="relative mt-1 text-2xl font-extrabold tracking-tight text-[#08152f] tabular-nums">
        <CountUp value={value} start={inView} />
      </p>
      <div className="relative mt-4 h-1 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${accent} transition-all duration-1000 ease-out group-hover:!w-2/3`}
          style={{ width: inView ? "33%" : "0%" }}
        />
      </div>
    </article>
  );
}

// Bar that fills from 0 to its value once it appears, with a soft moving highlight.
function ProgressBar({ value, color = "blue", delay = 0 }) {
  const percentage = Math.max(0, Math.min(100, number(value)));
  const [width, setWidth] = useState(0);
  const [ref, inView] = useInView();

  useEffect(() => {
    if (!inView) return undefined;
    if (prefersReducedMotion()) {
      setWidth(percentage);
      return undefined;
    }
    const timer = window.setTimeout(() => setWidth(percentage), 150 + delay);
    return () => window.clearTimeout(timer);
  }, [inView, percentage, delay]);

  const fill = color === "cyan" ? "from-cyan-400 to-sky-500" : "from-blue-600 to-cyan-400";
  return (
    <div ref={ref} className="h-2 overflow-hidden rounded-full bg-slate-100">
      <div
        className={`relative h-full overflow-hidden rounded-full bg-gradient-to-r ${fill} transition-[width] duration-1000 ease-out`}
        style={{ width: `${width}%` }}
      >
        <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-gradient-to-r from-transparent via-white/40 to-transparent" />
      </div>
    </div>
  );
}

function DnaPanel({ profile, open, setOpen }) {
  const evidence = Array.isArray(profile.topLanguages)
    ? profile.topLanguages.slice(0, 3)
    : [];

  return (
    <section className={`${PANEL} group relative h-full overflow-hidden p-5 sm:p-6`}>
      <div className="animate-pulse [animation-duration:6s] pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-blue-100/60 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="pointer-events-none absolute left-0 top-0 h-1 w-0 bg-gradient-to-r from-[#08152f] via-[#2563EB] to-[#06BCD4] transition-all duration-700 group-hover:w-full" />

      <div className="relative">
        <p className={EYEBROW}>Developer DNA</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[#08152f] sm:text-2xl">
          {profile.engineeringDNA || "Developer profile"}
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          Top skill: <span className="font-bold text-blue-700">{profile.topSkill || "Not determined"}</span>
        </p>
      </div>

      {evidence.length ? (
        <div className="relative mt-6 space-y-4">
          {evidence.map((item, index) => (
            <div key={item.name} className="group/language rounded-xl px-2 py-2 transition-all duration-200 hover:translate-x-1 hover:bg-blue-50/70">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="truncate text-sm font-semibold text-slate-700 transition-colors group-hover/language:text-blue-700">
                  {item.name}
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-blue-700">
                  {number(item.percentage)}%
                </span>
              </div>
              <ProgressBar value={item.percentage} delay={index * 150} />
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-6 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
          No language evidence is available for this profile yet.
        </p>
      )}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="dna-explanation"
        className="mt-5 inline-flex items-center gap-2 rounded-lg py-1 text-sm font-bold text-blue-700 transition-colors hover:text-[#06BCD4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        How is this classified?
        <ChevronDown size={16} className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      </button>

      <div
        id="dna-explanation"
        className={`grid transition-all duration-500 ease-out ${open ? "mt-3 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
      >
        <div className="overflow-hidden">
          <p className="rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 to-cyan-50/70 p-4 text-sm leading-6 text-slate-600">
            This classification is based on the available repository and language analysis. {evidence.length
              ? `The strongest reported languages are ${evidence.map((item) => `${item.name} (${number(item.percentage)}%)`).join(", ")}.`
              : "No public repository language breakdown was reported."} It should be treated as a summary of available public data, not a complete measure of a developer's abilities.
          </p>
        </div>
      </div>
    </section>
  );
}

function LanguageSummary({ profile }) {
  const data = (Array.isArray(profile.topLanguages) ? profile.topLanguages : [])
    .map((item) => ({ ...item, percentage: number(item.percentage) }))
    .filter((item) => item.name && item.percentage > 0);
  const [activeLanguage, setActiveLanguage] = useState(null);
  const [chartRef, chartInView] = useInView();
  const activeItem = data.find((item) => item.name === activeLanguage);
  const displayedShare = data.reduce((sum, item) => sum + item.percentage, 0);

  return (
    <section className={`${PANEL} group relative h-full overflow-hidden p-5 sm:p-6`}>
      <div className="animate-pulse [animation-duration:6s] pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-cyan-100/50 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="relative flex items-start justify-between gap-4">
        <div>
          <p className={EYEBROW}>Language distribution</p>
          <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[#08152f] sm:text-2xl">
            Technology mix
          </h2>
        </div>
        <span className="shrink-0 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
          {data.length} {data.length === 1 ? "language" : "languages"}
        </span>
      </div>

      {data.length ? (
        <>
          <div ref={chartRef} className="relative mt-2 h-52">
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <div className={`flex h-24 w-24 flex-col items-center justify-center rounded-full border border-slate-200 bg-white shadow-[0_6px_20px_rgba(37,99,235,0.08)] transition-all duration-700 ease-out group-hover:scale-105 ${chartInView ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}>
                <span className="text-xl font-extrabold tabular-nums text-[#08152f]">
                  {activeItem ? `${activeItem.percentage}%` : <><CountUp value={displayedShare} start={chartInView} />%</>}
                </span>
                <span className="mt-0.5 max-w-[70px] truncate text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {activeItem?.name || "Total"}
                </span>
              </div>
            </div>
            {chartInView && (
              <Suspense fallback={<div className="h-full w-full animate-pulse rounded-full bg-slate-100" />}>
                <LanguagePieChart
                  data={data}
                  colors={COLORS}
                  activeLanguage={activeLanguage}
                  onActiveLanguageChange={setActiveLanguage}
                  reducedMotion={prefersReducedMotion()}
                />
              </Suspense>
            )}
          </div>

          <div className="relative mt-2 grid gap-2 sm:grid-cols-2">
            {data.map((item, index) => {
              const active = activeLanguage === item.name;
              return (
                <Enter key={item.name} trigger="view" delay={stagger(index, 80)} className="min-w-0">
                  <button
                    type="button"
                    onMouseEnter={() => setActiveLanguage(item.name)}
                    onMouseLeave={() => setActiveLanguage(null)}
                    onFocus={() => setActiveLanguage(item.name)}
                    onBlur={() => setActiveLanguage(null)}
                    className={`flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${active ? "-translate-y-0.5 border-blue-200 bg-blue-50 shadow-sm" : "border-slate-100 bg-slate-50/80 hover:border-blue-100 hover:bg-blue-50/60"}`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full transition-transform duration-200 ${COLOR_MARKERS[index % COLOR_MARKERS.length]} ${active ? "scale-150" : ""}`} />
                      <span className="truncate text-xs font-medium text-slate-600">{item.name}</span>
                    </span>
                    <span className="shrink-0 text-xs font-bold tabular-nums text-slate-900">{item.percentage}%</span>
                  </button>
                </Enter>
              );
            })}
          </div>
        </>
      ) : (
        <div className="mt-6 flex min-h-52 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
          No language data available
        </div>
      )}
    </section>
  );
}

function Repositories({
  loading,
  error,
  repositories,
  total,
  query,
  setQuery,
  language,
  setLanguage,
  languages,
  sort,
  setSort,
}) {
  if (loading) return <SectionSkeleton cards={6} />;
  if (error) {
    return <ErrorState title="Repositories unavailable" message={error} />;
  }

  const hasFilters = Boolean(query || language !== "All");
  const totalStars = repositories.reduce(
    (sum, repo) => sum + number(repo.stars ?? repo.stargazers_count),
    0
  );

  return (
    <section className="space-y-6">
      {/* Editorial Header + Search Controls */}
      <div className="overflow-hidden rounded-xl border border-[#dbe9f8] bg-white">
        <div className="grid border-b border-[#dbe9f8] lg:grid-cols-[1.2fr_0.8fr]">
          <div className="group relative overflow-hidden bg-[#08152F] px-6 py-6 text-white sm:px-8">
            <div aria-hidden="true" className="animate-pulse [animation-duration:6s] pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-[#2563EB]/25 blur-3xl" />
            <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-0 bg-gradient-to-r from-[#06BCD4] to-[#2563EB] transition-all duration-700 group-hover:w-full" />
            <p className="relative font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#06BCD4]">
              01 / Repository Explorer
            </p>
            <h2 className="relative mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Explore repositories
            </h2>
            <p className="relative mt-1.5 max-w-xl text-sm leading-6 text-blue-100/75">
              Search, filter by language, and sort public repositories to inspect their source code and architecture.
            </p>
          </div>

          <div className="grid grid-cols-2 divide-x divide-[#dbe9f8] bg-[#F5FAFF]">
            <div className="flex flex-col justify-center px-6 py-5">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#2563EB]">
                Showing
              </span>
              <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-[#08152F] sm:text-3xl">
                <CountUp value={repositories.length} duration={700} />
                <span className="ml-1.5 font-mono text-sm font-normal text-slate-400">
                  / {total}
                </span>
              </p>
              <span className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-slate-500">
                Repositories
              </span>
            </div>

            <div className="flex flex-col justify-center px-6 py-5">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#2563EB]">
                Visible Stars
              </span>
              <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-[#08152F] sm:text-3xl">
                <CountUp value={totalStars} duration={900} />
              </p>
              <span className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-slate-500">
                Across results
              </span>
            </div>
          </div>
        </div>

        {/* Search, Language & Sort Toolbar */}
        <div className="p-4 sm:p-5">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_200px_200px]">
            <label className="group/search flex min-w-0 items-center gap-3 rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] px-3.5 transition-all duration-300 focus-within:border-[#2563EB] focus-within:bg-white focus-within:shadow-[0_0_0_4px_rgba(37,99,235,.08)]">
              <Search
                size={16}
                className="shrink-0 text-[#2563EB] transition-transform duration-300 group-focus-within/search:scale-110"
                aria-hidden="true"
              />
              <input
                aria-label="Search repositories"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search repositories by name or description..."
                className="h-11 min-w-0 flex-1 border-0 bg-transparent text-sm text-[#08152F] outline-none ring-0 placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="rounded-md p-1 text-slate-400 transition-all duration-200 hover:rotate-90 hover:bg-[#dbe9f8] hover:text-[#08152F]"
                >
                  <X size={15} />
                </button>
              )}
            </label>

            <label className="flex items-center gap-2 rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] px-3 transition-all duration-300 focus-within:border-[#2563EB] focus-within:bg-white focus-within:shadow-[0_0_0_4px_rgba(37,99,235,.08)]">
              <Code2 size={15} className="shrink-0 text-[#2563EB]" aria-hidden="true" />
              <select
                aria-label="Filter by language"
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
                className="h-11 min-w-0 w-full border-0 bg-transparent text-sm font-medium text-[#08152F] outline-none focus:ring-0"
              >
                {languages.map((item) => (
                  <option key={item} value={item}>
                    {item === "All" ? "All languages" : item}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] px-3 transition-all duration-300 focus-within:border-[#2563EB] focus-within:bg-white focus-within:shadow-[0_0_0_4px_rgba(37,99,235,.08)]">
              <SlidersHorizontal size={15} className="shrink-0 text-[#2563EB]" aria-hidden="true" />
              <select
                aria-label="Sort repositories"
                value={sort}
                onChange={(event) => setSort(event.target.value)}
                className="h-11 min-w-0 w-full border-0 bg-transparent text-sm font-medium text-[#08152F] outline-none focus:ring-0"
              >
                <option value="updated">Recently updated</option>
                <option value="oldest">Oldest updated</option>
                <option value="az">Name A–Z</option>
                <option value="za">Name Z–A</option>
                <option value="stars">Most stars</option>
                <option value="forks">Most forks</option>
              </select>
            </label>
          </div>

          {hasFilters && (
            <Enter from="-translate-y-2" duration="duration-300" className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#dbe9f8] pt-3">
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                Active filter: {language !== "All" ? language : "All languages"}
                {query ? ` · "${query}"` : ""}
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setLanguage("All");
                }}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#2563EB] transition-colors hover:text-[#06BCD4]"
              >
                <X size={13} /> Clear filters
              </button>
            </Enter>
          )}
        </div>
      </div>

      {/* Repository Grid */}
      {repositories.length ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {repositories.map((repository, index) => (
            <Enter
              key={repository.id || repository.fullName || repository.name}
              delay={stagger(index, 60, 9)}
              className="h-full"
            >
              <RepositoryCard repository={repository} />
            </Enter>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No matching repositories"
          message="Try another search term or choose a different language filter."
        />
      )}
    </section>
  );
}

function ActivityPanel({ profile, repositories, loading }) {
 const {isRegistered,prompt}=useAuth(),navigate=useNavigate();
  if (loading) return <SectionSkeleton cards={3} />;

  const updated = [...repositories].sort(sorters.updated).slice(0, 8);
  const totalStars = repositories.reduce(
    (sum, repo) => sum + number(repo.stars ?? repo.stargazers_count),
    0
  );
  const metrics = [
    { icon: FolderGit2, label: "Public repositories", value: profile?.repos ?? repositories.length },
    { icon: Activity, label: "Activity score", value: profile?.activityScore ?? 0 },
    { icon: Star, label: "Repository stars", value: totalStars },
  ];

  return (
    <section className="space-y-5">
      <div className={`${PANEL} p-5 sm:p-6`}>
        <p className={EYEBROW}>Activity overview</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[#08152f] sm:text-2xl">
          Public repository signals
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          A summary of activity information available from public repository metadata.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {metrics.map((metric, index) => (
            <Metric key={metric.label} {...metric} index={index} />
          ))}
        </div>
      </div>

      <Reveal>
        <div className={`${PANEL} p-5 sm:p-6`}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className={EYEBROW}>Repository timeline</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">Recently updated</h3>
            </div>
            <CalendarDays size={20} className="text-blue-600" />
          </div>

          {updated.length ? (
            <ul className="mt-4 divide-y divide-slate-100">
              {updated.map((repository, index) => {
                const owner = typeof repository.owner === "string"
                  ? repository.owner
                  : repository.owner?.login || profile?.username;
                const pushedAt = repository.pushedAt || repository.pushed_at;
                const hasPushDate = Boolean(pushedAt) && !Number.isNaN(new Date(pushedAt).getTime());
                return (
                  <Enter
                    as="li"
                    key={repository.id || repository.fullName || repository.name}
                    trigger="view"
                    delay={stagger(index, 70, 8)}
                    from="translate-y-3"
                  >
                    <div className="group relative flex flex-col gap-2 rounded-xl px-3 py-3 transition-all duration-200 hover:translate-x-1 hover:bg-blue-50/60 sm:flex-row sm:items-center sm:justify-between">
                      <span aria-hidden="true" className="absolute inset-y-2 left-0 w-0.5 origin-top scale-y-0 rounded-full bg-gradient-to-b from-[#2563EB] to-[#06BCD4] transition-transform duration-300 group-hover:scale-y-100" />
                      <div className="min-w-0">
                        {owner ? (
                          <Link onClick={e=>{if(!isRegistered){e.preventDefault();const path="/repository/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repository.name);prompt("repo",()=>navigate(path))}}}
                            to={`/repository/${encodeURIComponent(owner)}/${encodeURIComponent(repository.name)}`}
                            className="truncate text-sm font-bold text-slate-800 transition-colors hover:text-blue-700"
                          >
                            {repository.name}
                          </Link>
                        ) : (
                          <span className="text-sm font-bold text-slate-800">{repository.name}</span>
                        )}
                        <p className="mt-1 text-xs text-slate-500">
                          {hasPushDate ? `Updated ${formatDate(pushedAt)}` : "No commits yet"}
                        </p>
                      </div>
                      <span className="inline-flex w-fit items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors group-hover:bg-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 transition-transform duration-300 group-hover:scale-150" />
                        {repository.language || "Language not detected"}
                      </span>
                    </div>
                  </Enter>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
              No recent public repository updates are available.
            </p>
          )}

          <p className="mt-4 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-400">
            This view uses repository update dates and metadata. It does not claim to show a complete commit, pull request or issue history.
          </p>
        </div>
      </Reveal>
    </section>
  );
}

function Metric({ icon: Icon, label, value, index = 0 }) {
  const { ref, on: inView, style: enterStyle } = useEntrance(index * 100);
  return (
    <div
      ref={ref}
      style={enterStyle}
      className={`group/metric rounded-xl border border-slate-200 bg-slate-50/80 p-4 transition-all duration-700 ease-out hover:-translate-y-0.5 hover:border-blue-200 hover:bg-blue-50/60 hover:shadow-sm motion-reduce:transition-none ${inView ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0"}`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-blue-700 shadow-sm ring-1 ring-slate-100 transition-transform duration-300 group-hover/metric:scale-110 group-hover/metric:rotate-6">
        <Icon size={17} />
      </span>
      <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-extrabold tabular-nums text-[#08152f]">
        <CountUp value={value} start={inView} />
      </p>
    </div>
  );
}

function LanguagesPanel({ profile, count }) {
  if (!profile) return null;
  const languages = Array.isArray(profile.topLanguages) ? profile.topLanguages : [];

  return (
    <section className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
      <LanguageSummary profile={profile} />
      <div className={`${PANEL} p-5 sm:p-6`}>
        <p className={EYEBROW}>Language ranking</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[#08152f] sm:text-2xl">
          Public repository languages
        </h2>
        {languages.length ? (
          <ol className="mt-6 space-y-5">
            {languages.map((item, index) => (
              <Enter as="li" key={item.name} trigger="view" delay={stagger(index, 90)} from="translate-y-3">
                <div className="group/rank rounded-xl px-2 py-1 transition-all duration-200 hover:translate-x-1 hover:bg-blue-50/60">
                  <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-bold text-slate-700 transition-colors group-hover/rank:text-blue-700">
                      <span className="mr-3 font-mono text-xs text-slate-400">{String(index + 1).padStart(2, "0")}</span>
                      {item.name}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500">
                      {number(item.percentage)}% <span className="text-slate-300">·</span> {count[item.name] || 0} repos
                    </span>
                  </div>
                  <ProgressBar value={item.percentage} color={index % 2 ? "cyan" : "blue"} delay={index * 120} />
                </div>
              </Enter>
            ))}
          </ol>
        ) : (
          <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
            No language data available for this profile.
          </div>
        )}
      </div>
    </section>
  );
}
