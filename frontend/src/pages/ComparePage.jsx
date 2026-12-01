import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Code2,
  GitCompareArrows,
  Github,
  Users,
  FolderGit2,
} from "lucide-react";
import SiteLayout from "../components/SiteLayout";
import { fetchProfileCard } from "../lib/githubApi";
import { getProfileErrorMessage } from "../lib/profileErrors";
import { ErrorState, SectionSkeleton } from "../components/UIStates";

const COMPARISON_ROWS = [
  { label: "Repositories", key: "repos" },
  { label: "Followers", key: "followers" },
  { label: "Following", key: "following" },
  { label: "Top skill", key: "topSkill" },
  { label: "Developer type", key: "engineeringDNA" },
  { label: "Activity score", key: "activityScore" },
];

const INPUT_CLASS =
  "w-full min-w-0 rounded-xl border border-[#dbe9f8] bg-white px-4 py-3.5 text-sm text-[#08152f] outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100";

function displayValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return value.label || value.name || "—";
  return value.toLocaleString?.() ?? String(value);
}

function getUsername(user) {
  return user?.username || user?.login || "GitHub user";
}

function getDisplayName(user) {
  return user?.name || getUsername(user);
}

function getAvatar(user) {
  return user?.avatar_url || user?.avatar || user?.profileImage || "https://github.com/identicons/app.png";
}

function getLanguages(user) {
  const source = user?.topLanguages || user?.languages || user?.languageStats || [];

  if (Array.isArray(source)) {
    return source
      .map((item) => {
        if (typeof item === "string") return { name: item, percent: null };
        return {
          name: item.name || item.language || item.label,
          percent: item.percent ?? item.percentage ?? null,
        };
      })
      .filter((item) => item.name)
      .slice(0, 5);
  }

  if (source && typeof source === "object") {
    return Object.entries(source)
      .map(([name, value]) => ({
        name,
        percent: typeof value === "number" ? value : value?.percent ?? value?.percentage ?? null,
      }))
      .slice(0, 5);
  }

  return [];
}

function MetricCard({ icon: Icon, label, value, emphasis = false }) {
  return (
    <div
      className={`min-w-0 rounded-xl border p-4 transition-colors duration-200 ${emphasis
        ? "border-blue-200 bg-[#eff6ff]"
        : "border-[#e1eaf4] bg-[#f8fbff] hover:border-blue-200"
        }`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-blue-700 shadow-sm">
        <Icon size={17} aria-hidden="true" />
      </span>
      <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-500">
        {label}
      </p>
      <p className={`mt-1 break-words text-lg font-semibold ${emphasis ? "text-blue-800" : "text-[#08152f]"}`}>
        {displayValue(value)}
      </p>
    </div>
  );
}

function DeveloperCard({ user }) {
  const username = getUsername(user);
  const languages = getLanguages(user);
  const metrics = [
    { label: "Repositories", value: user.repos ?? user.public_repos ?? user.repositories, icon: FolderGit2 },
    { label: "Followers", value: user.followers, icon: Users },
    { label: "Following", value: user.following, icon: Users },
    { label: "Top skill", value: user.topSkill || user.topLanguage, icon: Code2 },
    { label: "Developer type", value: user.engineeringDNA || user.developerType, icon: GitCompareArrows, emphasis: true },
    { label: "Activity score", value: user.activityScore, icon: Activity },
  ];

  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-[#d9e5f2] bg-white shadow-[0_8px_24px_rgba(15,40,80,0.05)]">
      <div className="flex flex-wrap items-center gap-4 border-b border-[#e4edf6] bg-[#f5faff] p-5 sm:p-6">
        <img
          src={getAvatar(user)}
          alt={`${getDisplayName(user)} avatar`}
          className="h-16 w-16 shrink-0 rounded-xl border-2 border-white object-cover shadow-sm ring-1 ring-[#d9e5f2]"
          onError={(event) => {
            event.currentTarget.src = "https://github.com/identicons/app.png";
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-700">
            GitHub profile · Developer
          </p>
          <h2 className="mt-1 truncate text-xl font-semibold tracking-tight text-[#08152f] sm:text-2xl">
            {getDisplayName(user)}
          </h2>
          <a
            href={user.html_url || `https://github.com/${encodeURIComponent(username)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-sm text-slate-500 transition hover:text-blue-700"
          >
            @{username}
            <ArrowRight size={13} aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:p-5">
        {metrics.map((metric) => (
          <MetricCard key={metric.label} {...metric} />
        ))}
      </div>

      <div className="border-t border-[#e4edf6] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#08152f]">Top languages</h3>
            <p className="mt-1 text-xs text-slate-500">Languages detected across public repositories</p>
          </div>
          {languages.length > 0 && (
            <span className="rounded-full border border-blue-100 bg-[#f5faff] px-3 py-1 text-[10px] font-semibold text-blue-700">
              {languages.length} {languages.length === 1 ? "language" : "languages"}
            </span>
          )}
        </div>

        {languages.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {languages.map((language) => (
              <span
                key={language.name}
                className="inline-flex items-center gap-2 rounded-lg border border-[#e1eaf4] bg-[#f8fbff] px-3 py-2 text-xs text-slate-700"
              >
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                {language.name}
                {language.percent !== null && language.percent !== undefined && (
                  <span className="font-mono text-[10px] text-slate-500">{language.percent}%</span>
                )}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-400">Language information is not available.</p>
        )}
      </div>
    </article>
  );
}

function ComparisonTable({ user1, user2 }) {
  return (
    <section className="mt-7 overflow-hidden rounded-2xl border border-[#d9e5f2] bg-white shadow-[0_8px_24px_rgba(15,40,80,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1eaf4] bg-[#f5faff] px-5 py-4 sm:px-6">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-700">Side-by-side results</p>
          <h2 className="mt-1 text-lg font-semibold text-[#08152f]">Quick comparison</h2>
        </div>
        <GitCompareArrows size={20} className="text-blue-700" aria-hidden="true" />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="bg-white">
            <tr>
              <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:px-6">Metric</th>
              <th className="px-5 py-4 text-xs font-semibold text-[#08152f] sm:px-6">@{getUsername(user1)}</th>
              <th className="px-5 py-4 text-xs font-semibold text-[#08152f] sm:px-6">@{getUsername(user2)}</th>
            </tr>
          </thead>
          <tbody>
            {COMPARISON_ROWS.map(({ label, key }) => (
              <tr key={key} className="border-t border-[#e8eef5] transition-colors hover:bg-[#f8fbff]">
                <td className="px-5 py-4 font-medium text-slate-500 sm:px-6">{label}</td>
                <td className="px-5 py-4 font-semibold text-[#08152f] sm:px-6">{displayValue(user1[key])}</td>
                <td className="px-5 py-4 font-semibold text-[#08152f] sm:px-6">{displayValue(user2[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ComparePage() {
  const [username1, setUsername1] = useState("octocat");
  const [username2, setUsername2] = useState("gaearon");
  const [user1, setUser1] = useState(null);
  const [user2, setUser2] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  async function loadComparison(firstUsername, secondUsername) {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");

    try {
      const [firstProfile, secondProfile] = await Promise.all([
        fetchProfileCard(firstUsername),
        fetchProfileCard(secondUsername),
      ]);

      if (currentRequest !== requestId.current) return;
      setUser1(firstProfile);
      setUser2(secondProfile);
    } catch (loadError) {
      if (currentRequest !== requestId.current) return;
      setError(
        getProfileErrorMessage(
          loadError,
          "Unable to compare GitHub profiles right now."
        )
      );
      setUser1(null);
      setUser2(null);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    loadComparison("octocat", "gaearon");
    return () => {
      requestId.current += 1;
    };
  }, []);

  async function handleCompare(event) {
    event.preventDefault();
    const firstUsername = username1.trim().replace(/^@/, "");
    const secondUsername = username2.trim().replace(/^@/, "");

    if (!firstUsername || !secondUsername) {
      setError("Please enter both GitHub usernames.");
      return;
    }

    if (firstUsername.toLowerCase() === secondUsername.toLowerCase()) {
      setError("Enter two different GitHub usernames to compare.");
      return;
    }

    await loadComparison(firstUsername, secondUsername);
  }

  return (
    <SiteLayout showFooter={false}>
      <main id="main-content" className="min-h-screen bg-[#f5faff] px-4 py-8 text-[#08152f] sm:px-6 sm:py-10 lg:px-8">
        <div className="mx-auto max-w-7xl">
          {/* Page heading */}
          <header className="mb-7 flex flex-col gap-3 border-b border-[#d9e5f2] pb-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-700">
                DevDNA / Profile comparison
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#08152f] sm:text-4xl">
                Compare GitHub profiles
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
                Compare repositories, followers, languages and developer insights side by side.
              </p>
            </div>
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-blue-100 bg-white px-3 py-2 text-xs font-medium text-slate-600">
              <GitCompareArrows size={15} className="text-blue-700" />
              Two profile comparison
            </div>
          </header>

          {/* Comparison form */}
          <section className="rounded-2xl border border-[#17315d] bg-[#08152f] p-5 text-white shadow-[0_12px_32px_rgba(8,21,47,0.12)] sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-400">
                  Choose developers
                </p>
                <h2 className="mt-2 text-xl font-semibold sm:text-2xl">Who would you like to compare?</h2>
              </div>
              <Github size={22} className="text-cyan-300" aria-hidden="true" />
            </div>

            <form onSubmit={handleCompare} className="mt-6 grid items-end gap-3 md:grid-cols-[1fr_auto_1fr_auto]">
              <label className="block min-w-0">
                <span className="mb-2 block font-mono text-[10px] uppercase tracking-[0.13em] text-blue-200">First GitHub username</span>
                <input
                  className="w-full rounded-xl border border-white/15 bg-white px-4 py-3.5 text-sm text-[#08152f] outline-none transition placeholder:text-slate-400 focus:border-cyan-400 focus:ring-4 focus:ring-cyan-400/15"
                  type="text"
                  value={username1}
                  onChange={(event) => setUsername1(event.target.value)}
                  placeholder="First username"
                  autoCapitalize="none"
                  autoComplete="off"
                />
              </label>

              <span className="hidden pb-3 text-xs font-bold text-cyan-400 md:block">VS</span>

              <label className="block min-w-0">
                <span className="mb-2 block font-mono text-[10px] uppercase tracking-[0.13em] text-blue-200">Second GitHub username</span>
                <input
                  className="w-full rounded-xl border border-white/15 bg-white px-4 py-3.5 text-sm text-[#08152f] outline-none transition placeholder:text-slate-400 focus:border-cyan-400 focus:ring-4 focus:ring-cyan-400/15"
                  type="text"
                  value={username2}
                  onChange={(event) => setUsername2(event.target.value)}
                  placeholder="Second username"
                  autoCapitalize="none"
                  autoComplete="off"
                />
              </label>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex min-h-[49px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-cyan-400 hover:text-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-wait disabled:opacity-60"
              >
                {loading ? "Comparing..." : "Compare profiles"}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </form>
            {error && (
              <p role="alert" className="mt-4 rounded-lg border border-red-300/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {error}
              </p>
            )}
          </section>

          {/* Results */}
          {loading && (
            <div className="mt-7">
              <SectionSkeleton cards={2} />
            </div>
          )}

          {!loading && error && (
            <div className="mt-7">
              <ErrorState
                title="Comparison unavailable"
                message={error}
                onRetry={() => loadComparison(username1, username2)}
              />
            </div>
          )}

          {!loading && !error && user1 && user2 && (
            <>
              <div className="mb-5 mt-9 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">
                    Comparison report / 01
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#08152f] sm:text-3xl">
                    Developer overview
                  </h2>
                </div>
                <p className="text-xs text-slate-500">
                  @{getUsername(user1)} <span className="mx-2 text-blue-600">/</span> @{getUsername(user2)}
                </p>
              </div>

              <div className="grid min-w-0 gap-5 xl:grid-cols-2">
                <DeveloperCard user={user1} />
                <DeveloperCard user={user2} />
              </div>

              <ComparisonTable user1={user1} user2={user2} />
            </>
          )}

          {!loading && !error && (!user1 || !user2) && (
            <div className="mt-7 rounded-2xl border border-dashed border-[#cbd9e9] bg-white px-5 py-12 text-center">
              <GitCompareArrows size={28} className="mx-auto text-blue-600" />
              <p className="mt-3 text-sm font-semibold text-[#08152f]">Enter two GitHub usernames to get started.</p>
            </div>
          )}

          <div className="mt-8 flex items-center justify-between border-t border-[#d9e5f2] pt-4 text-[10px] text-slate-400">
            <span className="font-mono uppercase tracking-wider">DevDNA / Public profile comparison</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> GitHub public data</span>
          </div>
        </div>
      </main>
    </SiteLayout>
  );
}
