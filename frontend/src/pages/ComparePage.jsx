import { useEffect, useRef, useState } from "react";
import { Activity, ArrowRight, Code2, GitCompareArrows, Github, Loader2, Users, FolderGit2 } from "lucide-react";
import SiteLayout from "../components/SiteLayout";
import {useAuth} from "../components/Auth";
import { compareProfiles } from "../lib/githubApi";
import { getProfileErrorMessage } from "../lib/profileErrors";
import { ErrorState, Skeleton } from "../components/UIStates";

const COMPARISON_ROWS = [
  { label: "Repositories", key: "repos" },
  { label: "Followers", key: "followers" },
  { label: "Following", key: "following" },
  { label: "Top skill", key: "topSkill" },
  { label: "Developer type", key: "engineeringDNA" },
  { label: "Activity score", key: "activityScore" },
];

const INPUT_WRAP =
  "flex min-w-0 items-center border border-[#293d63] bg-[#0c1b38] transition-all duration-300 focus-within:border-cyan-400 focus-within:shadow-[0_0_0_4px_rgba(34,211,238,.14)]";

const EYEBROW = "font-mono text-[10px] font-semibold uppercase tracking-[0.17em] text-blue-600";

const AVATAR_FALLBACK = "https://github.com/identicons/app.png";

function displayValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return value.label || value.name || "—";
  return value.toLocaleString?.() ?? String(value);
}

const getUsername = (user) => user?.username || user?.login || "GitHub user";
const getDisplayName = (user) => user?.name || getUsername(user);
const getAvatar = (user) => user?.avatar_url || user?.avatar || user?.profileImage || AVATAR_FALLBACK;

function getLanguages(user) {
  const source = user?.topLanguages || user?.languages || user?.languageStats || [];
  if (Array.isArray(source)) {
    return source
      .map((item) =>
        typeof item === "string"
          ? { name: item, percent: null }
          : { name: item.name || item.language || item.label, percent: item.percent ?? item.percentage ?? null }
      )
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

/* Fades content up once it scrolls into view */
function Reveal({ children, className = "", delay = "delay-0" }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setShown(true);
      observer.disconnect();
    }, { threshold: 0.08 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`min-w-0 transition-all duration-700 ease-out motion-reduce:transition-none ${delay} ${shown ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0"
        } ${className}`}
    >
      {typeof children === "function" ? children(shown) : children}
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, emphasis = false }) {
  return (
    <div
      className={`group min-w-0 border p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-blue-400 motion-reduce:transform-none ${emphasis ? "border-blue-200 bg-[#eff6ff]" : "border-[#e1eaf4] bg-[#f8fbff]"
        }`}
    >
      <span className="flex h-9 w-9 items-center justify-center bg-white text-blue-700 shadow-sm transition-colors duration-300 group-hover:bg-blue-600 group-hover:text-white">
        <Icon size={17} aria-hidden="true" />
      </span>
      <p className="mt-4 font-mono text-[9px] uppercase tracking-[0.13em] text-slate-500">{label}</p>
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
    <article className="h-full min-w-0 overflow-hidden border border-[#d9e5f2] bg-white transition-shadow duration-500 hover:shadow-[0_18px_40px_-20px_rgba(37,99,235,.4)]">
      <div className="flex flex-wrap items-center gap-4 border-b border-[#e4edf6] bg-[#f5faff] p-5 sm:p-6">
        <img
          src={getAvatar(user)}
          alt={`${getDisplayName(user)} avatar`}
          className="h-16 w-16 shrink-0 rounded-full border-2 border-white object-cover ring-2 ring-blue-200"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = AVATAR_FALLBACK;
          }}
        />
        <div className="min-w-0 flex-1">
          <p className={EYEBROW}>GitHub profile</p>
          <h2 className="mt-1 truncate text-xl font-semibold tracking-tight text-[#08152f] sm:text-2xl">
            {getDisplayName(user)}
          </h2>
          <a
            href={user.html_url || `https://github.com/${encodeURIComponent(username)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group mt-1 inline-flex items-center gap-1 text-sm text-slate-500 transition-colors hover:text-blue-700"
          >
            @{username}
            <ArrowRight size={13} aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:p-5">
        {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
      </div>

      <div className="border-t border-[#e4edf6] p-5 sm:p-6">
        <h3 className="text-sm font-semibold text-[#08152f]">Top languages</h3>
        <p className="mt-1 text-xs text-slate-500">Languages detected across public repositories</p>
        {languages.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {languages.map((language) => (
              <span key={language.name} className="inline-flex items-center gap-2 border border-[#e1eaf4] bg-[#f8fbff] px-3 py-2 text-xs text-slate-700 transition-colors duration-300 hover:border-blue-400 hover:text-blue-700">
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                {language.name}
                {language.percent != null && <span className="font-mono text-[10px] text-slate-500">{language.percent}%</span>}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-500">Language information is not available.</p>
        )}
      </div>
    </article>
  );
}

/* A value with a bar showing its size relative to the other profile */
function Cell({ value, other, shown, color }) {
  const numeric = typeof value === "number" && typeof other === "number";
  const max = numeric ? Math.max(value, other) : 0;
  return (
    <td className="px-5 py-4 font-semibold text-[#08152f] sm:px-6">
      {displayValue(value)}
      {max > 0 && (
        <span aria-hidden="true" className="mt-2 block h-1 w-full max-w-[180px] bg-[#e8eef5]">
          <span
            className={`block h-full transition-[width] delay-300 duration-1000 ease-out motion-reduce:transition-none ${color}`}
            style={{ width: shown ? `${(value / max) * 100}%` : 0 }}
          />
        </span>
      )}
    </td>
  );
}

function ComparisonTable({ user1, user2, shown }) {
  return (
    <section className="overflow-hidden border border-[#d9e5f2] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1eaf4] bg-[#f5faff] px-5 py-4 sm:px-6">
        <div>
          <p className={EYEBROW}>Side-by-side results</p>
          <h2 className="mt-1 text-lg font-semibold text-[#08152f]">Quick comparison</h2>
        </div>
        <GitCompareArrows size={20} className="text-blue-700" aria-hidden="true" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed text-left text-sm">
          <thead>
            <tr className="text-xs font-semibold text-[#08152f]">
              <th className="px-5 py-4 uppercase tracking-wide text-slate-500 sm:px-6">Metric</th>
              <th className="px-5 py-4 sm:px-6">@{getUsername(user1)}</th>
              <th className="px-5 py-4 sm:px-6">@{getUsername(user2)}</th>
            </tr>
          </thead>
          <tbody>
            {COMPARISON_ROWS.map(({ label, key }) => (
              <tr key={key} className="border-t border-[#e8eef5] transition-colors duration-300 hover:bg-blue-50/60">
                <td className="px-5 py-4 font-medium text-slate-500 sm:px-6">{label}</td>
                <Cell value={user1[key]} other={user2[key]} shown={shown} color="bg-blue-600" />
                <Cell value={user2[key]} other={user1[key]} shown={shown} color="bg-cyan-500" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function UsernameField({ label, value, onChange }) {
  return (
    <label className="block min-w-0">
      <span className="mb-2 block font-mono text-[10px] uppercase tracking-[0.13em] text-blue-300">{label}</span>
      <span className={INPUT_WRAP}>
        <span aria-hidden="true" className="pl-4 font-mono text-lg text-cyan-400">@</span>
        <input
          className="w-full min-w-0 bg-transparent px-3 py-3.5 text-sm text-white outline-none placeholder:text-slate-500"
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="username"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
        />
      </span>
    </label>
  );
}

export default function ComparePage() {
  const [username1, setUsername1] = useState("octocat");
  const [username2, setUsername2] = useState("gaearon");
  const [user1, setUser1] = useState(null);
  const [user2, setUser2] = useState(null);
  const [loading, setLoading] = useState(false);
  const {prompt}=useAuth();
  const attempt=useRef();
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const grid="grid w-full min-w-0 grid-cols-1 gap-5 lg:grid-cols-2"
  const requestId = useRef(0), active=useRef();
  function cancel(){
    requestId.current++;
    active.current?.abort();active.current=null;setLoading(false);
    setUser1(null);setUser2(null);setError("")
  }

  async function loadComparison(firstUsername, secondUsername) {
    if(active.current)return;
    active.current=new AbortController();
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const pair=firstUsername+"/"+secondUsername;
      if(attempt.current?.pair!==pair)attempt.current={pair,key:crypto.randomUUID()};
      const [firstProfile,secondProfile]=await compareProfiles(firstUsername,secondUsername,attempt.current.key,active.current.signal);
      if (currentRequest !== requestId.current) return;
      attempt.current=null;
      setUser1(firstProfile);
      setUser2(secondProfile);
    } catch (loadError) {
      if (currentRequest !== requestId.current) return;
      if(loadError.code==="COMPARISON_LIMIT_REACHED")return prompt("compare",()=>loadComparison(firstUsername,secondUsername));
      setError(getProfileErrorMessage(loadError, "Unable to compare GitHub profiles right now."));
      setUser1(null);
      setUser2(null);
    } finally {
      if (currentRequest === requestId.current){active.current=null;setLoading(false);}
    }
  }

  useEffect(() => {

    return () => { requestId.current += 1;active.current?.abort(); };
  }, []);

  async function handleCompare(event) {
    event.preventDefault();
    const first = username1.trim().replace(/^@/, "");
    const second = username2.trim().replace(/^@/, "");
    if (!first || !second) return setFormError("Please enter both GitHub usernames.");
    if (first.toLowerCase() === second.toLowerCase()) {
      return setFormError("Enter two different GitHub usernames to compare.");
    }
    setFormError("");
    await loadComparison(first, second);
  }

  const moveGlow = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - box.top}px`);
  };

  const changeFirst = (v) => { cancel();setUsername1(v); setFormError(""); };
  const changeSecond = (v) => { cancel();setUsername2(v); setFormError(""); };

  return (
    <SiteLayout showFooter={false}>
      <main id="main-content" className="min-h-screen bg-[#f5faff] px-4 py-8 text-[#08152f] sm:px-6 sm:py-10 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <Reveal>
            <header className="mb-7 border-b border-[#d9e5f2] pb-6">
              <p className={EYEBROW}>DevDNA / Profile comparison</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Compare GitHub profiles</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
                Compare repositories, followers, languages and developer insights side by side.
              </p>
            </header>
          </Reveal>

          <Reveal delay="delay-150">
            <section onMouseMove={moveGlow} className="group relative overflow-hidden bg-[#08152f] p-5 text-white shadow-[0_18px_40px_-18px_rgba(8,21,47,.5)] sm:p-8">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(96,165,250,.07)_1px,transparent_1px),linear-gradient(90deg,rgba(96,165,250,.07)_1px,transparent_1px)] bg-[size:36px_36px]" />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(320px_circle_at_var(--x,50%)_var(--y,50%),rgba(34,211,238,.12),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
              <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 animate-spin rounded-full border border-blue-400/15 [animation-duration:18s] motion-reduce:animate-none">
                <span className="absolute -bottom-1 left-1/2 h-2 w-2 rounded-full bg-blue-400" />
              </div>

              <div className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-400">Choose developers</p>
                    <h2 className="mt-2 text-xl font-semibold sm:text-2xl">Who would you like to compare?</h2>
                  </div>
                  <Github size={22} className="text-cyan-300" aria-hidden="true" />
                </div>

                <form onSubmit={handleCompare} noValidate className="mt-6 grid items-end gap-3 md:grid-cols-[1fr_auto_1fr_auto]">
                  <UsernameField label="First GitHub username" value={username1} onChange={changeFirst} />
                  <span className="hidden h-[50px] w-10 items-center justify-center font-mono text-xs font-bold text-cyan-400 md:flex">VS</span>
                  <UsernameField label="Second GitHub username" value={username2} onChange={changeSecond} />
                  <button
                    type="submit"
                    disabled={loading}
                    className="group/btn relative inline-flex min-h-[50px] items-center justify-center gap-2 overflow-hidden bg-blue-600 px-6 text-sm font-semibold text-white transition-all duration-300 before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent before:transition-transform before:duration-700 hover:bg-cyan-500 hover:before:translate-x-full active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-wait disabled:opacity-70"
                  >
                    {loading ? "Comparing..." : "Compare profiles"}
                    {loading
                      ? <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                      : <ArrowRight size={16} aria-hidden="true" className="transition-transform group-hover/btn:translate-x-1" />}
                  </button>
                </form>
                {formError && (
                  <p role="alert" className="mt-4 border border-red-300/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{formError}</p>
                )}
              </div>
            </section>
          </Reveal>

          {loading && <div className="mt-9" role="status"><p className="mb-5 flex h-16 items-center text-sm text-slate-600">Comparing developer profiles…</p><div className={grid}>{[1,2].map(i=><div key={i} className="overflow-hidden rounded-xl border border-blue-100 bg-white"><Skeleton className="h-36"/><div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:p-5">{[1,2,3,4,5,6].map(j=><Skeleton key={j} className="h-20"/>)}</div></div>)}</div></div>}

          {!loading && error && (
            <div className="mt-7">
              <ErrorState title="Comparison unavailable" message={error} onRetry={() => loadComparison(username1, username2)} />
            </div>
          )}

          {!loading && !error && user1 && user2 && (
            <>
              <Reveal className="mb-5 mt-9 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className={EYEBROW}>Comparison report / 01</p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Developer overview</h2>
                </div>
                <p className="text-xs text-slate-500">
                  @{getUsername(user1)} <span className="mx-2 text-blue-600">/</span> @{getUsername(user2)}
                </p>
              </Reveal>

              <div className={grid}>
                <Reveal><DeveloperCard user={user1} /></Reveal>
                <Reveal delay="delay-150"><DeveloperCard user={user2} /></Reveal>
              </div>

              <Reveal className="mt-7">
                {(shown) => <ComparisonTable user1={user1} user2={user2} shown={shown} />}
              </Reveal>
            </>
          )}

          {!loading && !error && (!user1 || !user2) && (
            <div className="mt-7 border border-dashed border-[#cbd9e9] bg-white px-5 py-12 text-center">
              <GitCompareArrows size={28} className="mx-auto text-blue-600" />
              <p className="mt-3 text-sm font-semibold">Enter two GitHub usernames to get started.</p>
            </div>
          )}

          <div className="mt-8 flex items-center justify-between border-t border-[#d9e5f2] pt-4 text-[10px] text-slate-500">
            <span className="font-mono uppercase tracking-wider">DevDNA / Public profile comparison</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> GitHub public data</span>
          </div>
        </div>
      </main>
    </SiteLayout>
  );
}