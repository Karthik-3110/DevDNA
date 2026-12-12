import {
  Activity,
  ArrowUpRight,
  BarChart3,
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
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
} from "recharts";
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

const COLORS = ["#08152F", "#174A91", "#2563EB", "#06BCD4", "#93C5FD"];
const COLOR_MARKERS = ["bg-[#08152F]", "bg-[#174A91]", "bg-[#2563EB]", "bg-[#06BCD4]", "bg-[#93C5FD]"];
const PANEL =
  "rounded-2xl border border-[#d9e5f2] bg-white shadow-[0_4px_18px_rgba(8,21,47,0.045)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_14px_30px_rgba(8,21,47,0.075)] motion-reduce:transition-none";
const EYEBROW = "text-[10px] font-bold uppercase tracking-[0.19em] text-[#174A91]";
const DASHBOARD_SECTIONS = new Set(["overview", "repositories", "activity", "languages"]);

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


export default function DashboardPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const selectedUser = searchParams.get("user") || "octocat";
  const requestedSection = searchParams.get("section");

  const [profile, setProfile] = useState(null);
  const [repositories, setRepositories] = useState([]);
  const [loading, setLoading] = useState(true);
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
    setQuickSearchError("");
    setQuickSearchOpen(false);
    setQuickUsername("");
    navigate(`/dashboard?user=${encodeURIComponent(clean)}`);
  };

  useEffect(() => {
    if (profile?.syncStatus !== "syncing") return undefined;
    let live = true;
    const timer = window.setTimeout(() => {
      fetchProfileCard(selectedUser, { force: true })
        .then((fresh) => {
          if (live && fresh) setProfile(fresh);
        })
        .catch(() => {});
    }, 2500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [profile?.syncStatus, selectedUser]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    setProfile(null);

    fetchProfileCard(selectedUser)
      .then((data) => {
        if (live) setProfile(data);
      })
      .catch((loadError) => {
        if (live) {
          setError(
            getProfileErrorMessage(
              loadError,
              "Unable to load this GitHub profile right now."
            )
          );
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });

    return () => {
      live = false;
    };
  }, [selectedUser]);

  useEffect(() => {
    let live = true;
    setRepositoriesLoading(true);
    setRepositoriesError("");
    setRepositories([]);

    fetchRepositories(selectedUser)
      .then((data) => {
        if (live) setRepositories(Array.isArray(data) ? data : []);
      })
      .catch((loadError) => {
        if (live) {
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
    };
  }, [selectedUser]);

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
        message={error}
        onRetry={() => navigate(0)}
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
            <div className="mb-5 flex flex-col justify-between gap-4 border-b border-[#d9e5f2] pb-5 sm:flex-row sm:items-end">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="h-1 w-7 rounded-full bg-[#06BCD4]" />
                  <p className={EYEBROW}>Developer intelligence</p>
                </div>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#08152f] sm:text-3xl">
                  Developer overview
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Public GitHub profile analysis for{" "}
                  <span className="font-semibold text-blue-700">@{selectedUser}</span>
                </p>
                {profile && (
                  <p className={`mt-3 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${profile.cacheStale ? "border-amber-200 bg-amber-50 text-amber-800" : "border-blue-100 bg-blue-50 text-blue-800"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${profile.cacheStale ? "bg-amber-500" : "bg-blue-500"}`} />
                    {profile.syncStatus === "syncing" ? "Syncing cached GitHub data" : profile.syncStatus === "cached" ? "Cached GitHub data" : profile.syncStatus === "failed" ? "Stale cached data — GitHub sync failed" : profile.syncStatus === "stale" ? "Stale cached GitHub data" : "GitHub data updated"}
                  </p>
                )}
              </div>

              <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:items-end">
                {!quickSearchOpen ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickUsername("");
                      setQuickSearchError("");
                      setQuickSearchOpen(true);
                    }}
                    className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-[#cbd9e9] bg-white px-4 py-2.5 text-sm font-semibold text-[#08152f] transition-colors hover:border-[#2563EB] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4] focus-visible:ring-offset-2"
                  >
                    <Search size={16} aria-hidden="true" />
                    Search another user
                  </button>
                ) : (
                  <form
                    onSubmit={handleQuickSearchSubmit}
                    noValidate
                    className="flex h-11 w-full items-center gap-2 rounded-lg border border-[#cbd9e9] bg-white px-3 transition-colors focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#06BCD4]/20 sm:w-[320px]"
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
                      type="submit"
                      aria-label="Search"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#2563EB] text-white transition-colors hover:bg-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4]"
                    >
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSearchOpen(false);
                        setQuickSearchError("");
                      }}
                      aria-label="Close search"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4]"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </form>
                )}
                {quickSearchOpen && quickSearchError && (
                  <p id="quick-user-search-error" role="alert" className="text-xs font-medium text-red-600">
                    {quickSearchError}
                  </p>
                )}
              </div>
            </div>

            {loading ? <DashboardLoading /> : content}
          </main>
        </div>
      </div>
    </SiteLayout>
  );
}

function DashboardLoading() {
  return (
    <div className="space-y-5">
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
        <DnaPanel profile={profile} open={whyOpen} setOpen={setWhyOpen} />
        <LanguageSummary profile={profile} />
      </div>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className={EYEBROW}>Repository intelligence</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
              Recent repositories
            </h2>
          </div>
          <p className="text-xs font-medium text-slate-400">Latest public projects</p>
        </div>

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
            {recent.map((repository) => (
              <RepositoryCard
                key={repository.id || repository.fullName || repository.name}
                repository={repository}
              />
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
    <section className="group relative overflow-hidden rounded-2xl border border-[#d9e5f2] border-t-2 border-t-[#06BCD4] bg-white p-5 shadow-[0_6px_24px_rgba(8,21,47,0.05)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_14px_32px_rgba(8,21,47,0.08)] sm:p-6">
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#dff6fc] opacity-70 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <div className="h-[76px] w-[76px] shrink-0 rounded-2xl bg-[#08152f] p-[2px] shadow-md shadow-blue-950/10 transition-transform duration-300 group-hover:scale-[1.03]">
            <div className="h-full w-full overflow-hidden rounded-[14px] bg-white">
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
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#dbe9f8] bg-[#F5FAFF] px-2.5 py-1 text-xs font-semibold text-[#08152F] transition-colors hover:border-[#2563EB] hover:text-[#2563EB]"
                  >
                    Website
                    <ExternalLink size={11} />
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
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#dbe9f8] bg-[#F5FAFF] px-2.5 py-1 text-xs font-semibold text-[#08152F] transition-colors hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      {label}
                      <ExternalLink size={11} />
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
            className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg bg-[#08152f] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-[#174A91] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06BCD4] focus-visible:ring-offset-2"
          >
            GitHub profile
            <ExternalLink size={15} />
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
  const accents = [
    "from-[#08152f] to-[#174A91]",
    "from-[#174A91] to-[#2563EB]",
    "from-[#0284c7] to-[#06BCD4]",
    "from-[#2563EB] to-[#06BCD4]",
  ];
  const accent = accents[index % accents.length];

  return (
    <article className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_4px_18px_rgba(15,35,70,0.035)] transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_14px_30px_rgba(37,99,235,0.09)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-5">
      <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-blue-100/70 blur-2xl transition-transform duration-500 group-hover:scale-150" />
      <div className="relative flex items-start justify-between gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${accent} text-white shadow-md shadow-blue-700/15 transition-transform duration-300 group-hover:rotate-3 group-hover:scale-110`}>
          <Icon size={18} />
        </span>
        <span className="rounded-full border border-slate-100 bg-slate-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
          GitHub
        </span>
      </div>
      <p className="relative mt-5 text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500">
        {label}
      </p>
      <p className="relative mt-1 text-2xl font-extrabold tracking-tight text-[#08152f] tabular-nums">
        {formatMetricValue(value)}
      </p>
      <div className="relative mt-4 h-1 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full w-1/3 rounded-full bg-gradient-to-r ${accent} transition-all duration-500 group-hover:w-2/3`} />
      </div>
    </article>
  );
}

function ProgressBar({ value, color = "blue" }) {
  const percentage = Math.max(0, Math.min(100, number(value)));
  const fillClass = color === "cyan" ? "fill-cyan-500" : "fill-blue-600";
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="h-full w-full">
        <rect
          x="0"
          y="0"
          width={percentage}
          height="8"
          rx="4"
          className={`${fillClass} transition-[width] duration-700 ease-out`}
        />
      </svg>
    </div>
  );
}

function DnaPanel({ profile, open, setOpen }) {
  const evidence = Array.isArray(profile.topLanguages)
    ? profile.topLanguages.slice(0, 3)
    : [];

  return (
    <section className={`${PANEL} group relative overflow-hidden p-5 sm:p-6`}>
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-blue-100/60 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="pointer-events-none absolute left-0 top-0 h-1 w-0 bg-gradient-to-r from-[#08152f] via-[#2563EB] to-[#06BCD4] transition-all duration-500 group-hover:w-full" />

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
          {evidence.map((item) => (
            <div key={item.name} className="group/language rounded-xl px-2 py-2 transition-colors duration-200 hover:bg-blue-50/70">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="truncate text-sm font-semibold text-slate-700 transition-colors group-hover/language:text-blue-700">
                  {item.name}
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-blue-700">
                  {number(item.percentage)}%
                </span>
              </div>
              <ProgressBar value={item.percentage} />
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
        <ChevronDown size={16} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      <div
        id="dna-explanation"
        className={`grid transition-all duration-300 ease-out ${open ? "mt-3 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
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
  const activeItem = data.find((item) => item.name === activeLanguage);
  const displayedShare = data.reduce((sum, item) => sum + item.percentage, 0);

  return (
    <section className={`${PANEL} group relative overflow-hidden p-5 sm:p-6`}>
      <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-cyan-100/50 blur-3xl transition-transform duration-700 group-hover:scale-125" />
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
          <div className="relative mt-2 h-52">
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full border border-slate-200 bg-white shadow-[0_6px_20px_rgba(37,99,235,0.08)] transition-transform duration-300 group-hover:scale-105">
                <span className="text-xl font-extrabold tabular-nums text-[#08152f]">
                  {activeItem ? `${activeItem.percentage}%` : `${displayedShare}%`}
                </span>
                <span className="mt-0.5 max-w-[70px] truncate text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {activeItem?.name || "Total"}
                </span>
              </div>
            </div>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="percentage"
                  nameKey="name"
                  innerRadius={58}
                  outerRadius={82}
                  paddingAngle={3}
                  cornerRadius={4}
                  animationBegin={0}
                  animationDuration={850}
                  animationEasing="ease-out"
                  onMouseLeave={() => setActiveLanguage(null)}
                >
                  {data.map((entry, index) => (
                    <Cell
                      key={entry.name}
                      fill={COLORS[index % COLORS.length]}
                      fillOpacity={activeLanguage && activeLanguage !== entry.name ? 0.28 : 1}
                      stroke="#FFFFFF"
                      strokeWidth={activeLanguage === entry.name ? 4 : 2}
                      onMouseEnter={() => setActiveLanguage(entry.name)}
                    />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="relative mt-2 grid gap-2 sm:grid-cols-2">
            {data.map((item, index) => {
              const active = activeLanguage === item.name;
              return (
                <button
                  key={item.name}
                  type="button"
                  onMouseEnter={() => setActiveLanguage(item.name)}
                  onMouseLeave={() => setActiveLanguage(null)}
                  onFocus={() => setActiveLanguage(item.name)}
                  onBlur={() => setActiveLanguage(null)}
                  className={`flex min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${active ? "-translate-y-0.5 border-blue-200 bg-blue-50 shadow-sm" : "border-slate-100 bg-slate-50/80 hover:border-blue-100 hover:bg-blue-50/60"}`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${COLOR_MARKERS[index % COLOR_MARKERS.length]} ${active ? "scale-125" : ""}`} />
                    <span className="truncate text-xs font-medium text-slate-600">{item.name}</span>
                  </span>
                  <span className="shrink-0 text-xs font-bold tabular-nums text-slate-900">{item.percentage}%</span>
                </button>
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
          <div className="bg-[#08152F] px-6 py-6 text-white sm:px-8">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#06BCD4]">
              01 / Repository Explorer
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Explore repositories
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-6 text-blue-100/75">
              Search, filter by language, and sort public repositories to inspect their source code and architecture.
            </p>
          </div>

          <div className="grid grid-cols-2 divide-x divide-[#dbe9f8] bg-[#F5FAFF]">
            <div className="flex flex-col justify-center px-6 py-5">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#2563EB]">
                Showing
              </span>
              <p className="mt-1.5 text-2xl font-semibold tracking-tight text-[#08152F] sm:text-3xl">
                {repositories.length}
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
              <p className="mt-1.5 text-2xl font-semibold tracking-tight text-[#08152F] sm:text-3xl">
                {totalStars.toLocaleString()}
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
            <label className="group/search flex min-w-0 items-center gap-3 rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] px-3.5 transition-colors focus-within:border-[#2563EB] focus-within:bg-white">
              <Search
                size={16}
                className="shrink-0 text-[#2563EB]"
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
                  className="rounded-md p-1 text-slate-400 transition-colors hover:bg-[#dbe9f8] hover:text-[#08152F]"
                >
                  <X size={15} />
                </button>
              )}
            </label>

            <label className="flex items-center gap-2 rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] px-3 transition-colors focus-within:border-[#2563EB] focus-within:bg-white">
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

            <label className="flex items-center gap-2 rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] px-3 transition-colors focus-within:border-[#2563EB] focus-within:bg-white">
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
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#dbe9f8] pt-3">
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
            </div>
          )}
        </div>
      </div>

      {/* Repository Grid */}
      {repositories.length ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {repositories.map((repository) => (
            <RepositoryCard
              key={repository.id || repository.fullName || repository.name}
              repository={repository}
            />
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
          {metrics.map((metric) => (
            <Metric key={metric.label} {...metric} />
          ))}
        </div>
      </div>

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
            {updated.map((repository) => {
              const owner = typeof repository.owner === "string"
                ? repository.owner
                : repository.owner?.login || profile?.username;
              const pushedAt = repository.pushedAt || repository.pushed_at;
              const hasPushDate = Boolean(pushedAt) && !Number.isNaN(new Date(pushedAt).getTime());
              return (
                <li key={repository.id || repository.fullName || repository.name} className="group flex flex-col gap-2 rounded-xl px-3 py-3 transition-colors duration-200 hover:bg-blue-50/60 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    {owner ? (
                      <Link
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
                  <span className="inline-flex w-fit items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-600 group-hover:bg-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                    {repository.language || "Language not detected"}
                  </span>
                </li>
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
    </section>
  );
}

function Metric({ icon: Icon, label, value }) {
  return (
    <div className="group/metric rounded-xl border border-slate-200 bg-slate-50/80 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:bg-blue-50/60 hover:shadow-sm">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-blue-700 shadow-sm ring-1 ring-slate-100 transition-transform duration-200 group-hover/metric:scale-110">
        <Icon size={17} />
      </span>
      <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-extrabold tabular-nums text-[#08152f]">{formatMetricValue(value)}</p>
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
              <li key={item.name}>
                <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-bold text-slate-700">
                    <span className="mr-3 font-mono text-xs text-slate-400">{String(index + 1).padStart(2, "0")}</span>
                    {item.name}
                  </span>
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500">
                    {number(item.percentage)}% <span className="text-slate-300">·</span> {count[item.name] || 0} repos
                  </span>
                </div>
                <ProgressBar value={item.percentage} color={index % 2 ? "cyan" : "blue"} />
              </li>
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
