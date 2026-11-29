import {
  Activity,
  BarChart3,
  CalendarDays,
  ChevronDown,
  Code2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Search,
  SlidersHorizontal,
  Star,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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

const COLORS = ["#174A91", "#2563EB", "#4388F5", "#75AEFA", "#A8CEFF"];
const COLOR_MARKERS = ["bg-[#174A91]", "bg-[#2563EB]", "bg-[#4388F5]", "bg-[#75AEFA]", "bg-[#A8CEFF]"];
const PANEL =
  "rounded-2xl border border-slate-200/90 bg-white shadow-[0_5px_24px_rgba(15,35,70,0.045)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_16px_36px_rgba(37,99,235,0.08)] motion-reduce:transition-none";
const EYEBROW = "text-[10px] font-bold uppercase tracking-[0.19em] text-blue-700";
const DASHBOARD_SECTIONS = new Set(["overview", "repositories", "activity"]);

const sorters = {
  updated: (a, b) => new Date(b.updatedAt || b.updated_at || 0) - new Date(a.updatedAt || a.updated_at || 0),
  oldest: (a, b) => new Date(a.updatedAt || a.updated_at || 0) - new Date(b.updatedAt || b.updated_at || 0),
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
      <div className="min-h-[calc(100vh-80px)] bg-[radial-gradient(ellipse_at_top_left,_rgba(219,234,254,0.65),_transparent_38%),linear-gradient(180deg,#f7faff_0%,#f2f6fc_100%)]">
        <div className="mx-auto flex max-w-[1600px] flex-col items-start gap-5 px-3 pt-2 pb-5 sm:px-5 sm:pt-3 lg:flex-row lg:gap-7 lg:px-6 lg:pt-4 lg:pb-7">
          <DashboardSidebar
            activeSection={activeSection}
            onChange={changeSection}
            githubUrl={profile?.profileUrl}
            avatarUrl={profile?.avatar}
            username={profile?.username || selectedUser}
            displayName={profile?.name}
          />

          <main id="main-content" className="w-full min-w-0 flex-1">
            <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-6 rounded-full bg-gradient-to-r from-blue-600 to-indigo-500" />
                  <p className={EYEBROW}>Developer intelligence</p>
                </div>
                <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                  Developer dashboard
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

              <button
                type="button"
                onClick={() => navigate("/")}
                className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:text-blue-700 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                <Search size={16} />
                Search another user
              </button>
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
    <section className="group relative overflow-hidden rounded-2xl border border-blue-100/90 bg-white p-5 shadow-[0_8px_30px_rgba(15,35,70,0.045)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_16px_38px_rgba(37,99,235,0.09)] sm:p-6">
      <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-gradient-to-br from-blue-100/80 to-indigo-100/40 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <div className="h-[76px] w-[76px] shrink-0 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 p-[2px] shadow-lg shadow-blue-700/15 transition-transform duration-300 group-hover:rotate-2 group-hover:scale-[1.03]">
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
            <h2 className="mt-1 truncate text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {displayName}
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-500">@{profile.username}</p>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              {profile.bio || "No public bio available for this GitHub profile."}
            </p>
          </div>
        </div>

        {profile.profileUrl && (
          <a
            href={profile.profileUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#174A91] to-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-700/15 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-blue-700/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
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
    <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#10265d] to-indigo-700 text-xl font-extrabold text-white">
      {initials || "GH"}
    </span>
  );
}

function StatCard({ icon: Icon, label, value, index }) {
  const accents = [
    "from-blue-600 to-sky-400",
    "from-indigo-600 to-blue-500",
    "from-sky-600 to-cyan-400",
    "from-[#174A91] to-indigo-500",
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
      <p className="relative mt-1 text-2xl font-extrabold tracking-tight text-slate-950 tabular-nums">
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
  const fillClass = color === "indigo" ? "fill-indigo-600" : "fill-blue-600";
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
      <div className="pointer-events-none absolute left-0 top-0 h-1 w-0 bg-gradient-to-r from-blue-700 via-indigo-500 to-sky-400 transition-all duration-500 group-hover:w-full" />

      <div className="relative">
        <p className={EYEBROW}>Developer DNA</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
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
        className="mt-5 inline-flex items-center gap-2 rounded-lg py-1 text-sm font-bold text-blue-700 transition-colors hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        How is this classified?
        <ChevronDown size={16} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      <div
        id="dna-explanation"
        className={`grid transition-all duration-300 ease-out ${open ? "mt-3 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
      >
        <div className="overflow-hidden">
          <p className="rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 to-indigo-50/60 p-4 text-sm leading-6 text-slate-600">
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
      <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-indigo-100/60 blur-3xl transition-transform duration-700 group-hover:scale-125" />
      <div className="relative flex items-start justify-between gap-4">
        <div>
          <p className={EYEBROW}>Language distribution</p>
          <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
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
                <span className="text-xl font-extrabold tabular-nums text-slate-950">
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

  return (
    <section>
      <div className={`${PANEL} mb-5 p-4`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className={EYEBROW}>Repository explorer</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">Find a project</h2>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
            {repositories.length} of {total} repositories
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_190px_190px]">
          <label className="group/search flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 transition-all duration-200 focus-within:border-blue-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-blue-500/10">
            <Search size={17} className="shrink-0 text-slate-400 transition-colors group-focus-within/search:text-blue-600" />
            <input
              aria-label="Search repositories"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by repository or description..."
              className="h-11 min-w-0 flex-1 border-0 bg-transparent text-sm text-slate-800 outline-none ring-0 placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
              >
                <X size={15} />
              </button>
            )}
          </label>

          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-500/10">
            <Code2 size={15} className="shrink-0 text-blue-600" />
            <select
              aria-label="Filter by language"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              className="h-11 min-w-0 w-full border-0 bg-transparent text-sm font-medium text-slate-700 outline-none focus:ring-0"
            >
              {languages.map((item) => (
                <option key={item} value={item}>{item === "All" ? "All languages" : item}</option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-500/10">
            <SlidersHorizontal size={15} className="shrink-0 text-blue-600" />
            <select
              aria-label="Sort repositories"
              value={sort}
              onChange={(event) => setSort(event.target.value)}
              className="h-11 min-w-0 w-full border-0 bg-transparent text-sm font-medium text-slate-700 outline-none focus:ring-0"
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
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setLanguage("All");
            }}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 transition-colors hover:text-indigo-700"
          >
            <X size={13} /> Clear filters
          </button>
        )}
      </div>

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
    { icon: FolderGit2, label: "Public repositories", value: profile?.repos || repositories.length },
    { icon: Activity, label: "Activity score", value: profile?.activityScore || 0 },
    { icon: Star, label: "Repository stars", value: totalStars },
  ];

  return (
    <section className="space-y-5">
      <div className={`${PANEL} p-5 sm:p-6`}>
        <p className={EYEBROW}>Activity overview</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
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
                      Updated {formatDate(repository.updatedAt || repository.updated_at)}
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
      <p className="mt-1 text-xl font-extrabold tabular-nums text-slate-950">{formatMetricValue(value)}</p>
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
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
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
                <ProgressBar value={item.percentage} color={index % 2 ? "indigo" : "blue"} />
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
