import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarDays,
  GitFork,
  MapPin,
  Sparkles,
  Star,
} from "lucide-react";
import SiteLayout from "../components/SiteLayout";
import HomeMiddlePage from "./HomeMiddlePage";
import HomeBottomPage from "./HomeBottomPage";

/* ─── Sample data ─── */
const PROFILE = {
  name: "The Octocat",
  username: "octocat",
  avatar: "https://github.com/octocat.png",
  location: "San Francisco",
  company: "@github",
  joined: "Joined Jan 2011",
  repositories: "8",
  followers: "25,444",
  following: "9",
  gists: "8",
};

const LANGUAGES = [
  { name: "HTML",  percent: 33, color: "bg-blue-500",   bar: "w-[33%]" },
  { name: "Ruby",  percent: 33, color: "bg-cyan-400",   bar: "w-[33%]" },
  { name: "CSS",   percent: 33, color: "bg-violet-400", bar: "w-[33%]" },
];

const REPOSITORIES = [
  {
    name: "Spoon-Knife",
    description: "This repo is for demonstration purposes only.",
    language: "HTML",
    stars: "14,253",
    forks: "161,799",
  },
  {
    name: "Hello-World",
    description: "My first repository on GitHub!",
    language: "HTML",
    stars: "4,077",
    forks: "7,789",
  },
];

/* ─── Scroll-reveal hook ─── */
function useReveal() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { el.style.opacity = "1"; return; }
    el.style.opacity = "0";
    el.style.transform = "translateY(18px)";
    el.style.transition = "opacity .55s ease, transform .55s ease";
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        el.style.opacity = "1";
        el.style.transform = "translateY(0)";
        observer.disconnect();
      }
    }, { threshold: 0.1 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/* ─── Small atoms ─── */
function MonoLabel({ children }) {
  return (
    <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-600">
      {children}
    </span>
  );
}

function ProfileStat({ index, number, label }) {
  return (
    <div className="min-w-0 border-r border-[#dbe9f8] px-4 py-4 last:border-r-0 sm:px-5 sm:py-5">
      <MonoLabel>{index}</MonoLabel>
      <p className="mt-2 text-xl font-semibold tracking-tight text-[#09152f] sm:text-2xl">
        {number}
      </p>
      <p className="mt-0.5 font-mono text-[9px] uppercase tracking-wide text-slate-500 sm:text-[10px]">
        {label}
      </p>
    </div>
  );
}

export default function HomeHeadPage() {
  const [username, setUsername] = useState("");
  const [error, setError]       = useState("");
  const navigate                = useNavigate();

  const revealHero = useReveal();
  const revealForm = useReveal();
  const revealPanel = useReveal();

  const analyzeProfile = (value = username) => {
    const clean = value.trim().replace(/^@/, "");
    if (!clean) { setError("Please enter a GitHub username."); return; }
    if (!/^[a-zA-Z0-9-]+$/.test(clean)) { setError("Please enter a valid GitHub username."); return; }
    setError("");
    navigate(`/dashboard?user=${encodeURIComponent(clean)}`);
  };

  const handleSubmit = (e) => { e.preventDefault(); analyzeProfile(); };

  const homeRepos = REPOSITORIES.map((repo, i) => ({
    id: i + 1,
    name: repo.name,
    description: repo.description,
    language: repo.language,
    stargazers_count: Number(repo.stars.replace(/,/g, "")) || 0,
    forks_count:      Number(repo.forks.replace(/,/g, "")) || 0,
  }));

  return (
    <SiteLayout>
      <div id="main-content" className="w-full overflow-x-hidden bg-[#f5faff]">

        {/* ─── HERO SECTION ─── */}
        <section className="grid w-full grid-cols-1 lg:grid-cols-[38%_62%]" style={{ minHeight: "calc(100svh - 76px)" }}>

          {/* LEFT — search panel */}
          <div className="relative flex flex-col justify-center overflow-hidden bg-[#08152f] px-6 py-16 text-white sm:px-10 lg:px-10 xl:px-14">
            {/* decorative rings */}
            <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-24 h-64 w-64 rounded-full border border-blue-400/10" />
            <div aria-hidden="true" className="pointer-events-none absolute -right-10 top-36 h-44 w-44 rounded-full border border-cyan-400/10" />

            <div ref={revealHero} className="relative z-10 mx-auto w-full max-w-[500px] lg:mx-0">
              {/* section badge */}
              <div className="mb-9 flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#263c64] font-mono text-[11px] text-cyan-400">
                  01
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300">
                  Public profile index
                </span>
              </div>

              {/* headline */}
              <h1 className="font-semibold leading-[1.06] tracking-[-0.05em] text-[#f5f8ff]"
                  style={{ fontSize: "clamp(2.5rem,4vw,3.8rem)" }}>
                Read the work<br />behind a{" "}
                <span className="text-cyan-400">GitHub&nbsp;handle.</span>
              </h1>

              <p className="mt-6 max-w-[420px] text-base leading-7 text-blue-100/75">
                A closer look at the people, projects, and language patterns hiding in public repositories.
              </p>

              {/* search form */}
              <div ref={revealForm} className="mt-10">
                <form onSubmit={handleSubmit} noValidate>
                  <label htmlFor="github-username"
                    className="mb-3 block font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300">
                    GitHub username
                  </label>

                  <div className="flex h-[54px] items-stretch border border-[#293d63] bg-[#0c1b38] transition-colors focus-within:border-cyan-400">
                    <span className="flex items-center pl-4 font-mono text-lg text-cyan-400" aria-hidden="true">@</span>
                    <input
                      id="github-username"
                      type="text"
                      value={username}
                      onChange={(e) => { setUsername(e.target.value); if (error) setError(""); }}
                      placeholder="Enter GitHub username"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? "hero-error" : undefined}
                      className="min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none placeholder:text-slate-500"
                    />
                    <button
                      type="submit"
                      className="m-1 flex shrink-0 items-center gap-2 bg-blue-600 px-4 text-sm font-semibold text-white transition-all duration-200 hover:bg-cyan-400 hover:text-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    >
                      <ArrowRight size={16} aria-hidden="true" />
                      <span className="hidden sm:inline">Read profile</span>
                      <span className="sm:hidden">Go</span>
                    </button>
                  </div>

                  {error && (
                    <p id="hero-error" role="alert" className="mt-2 text-xs text-red-300">{error}</p>
                  )}
                </form>

                <button
                  type="button"
                  onClick={() => { setUsername("octocat"); analyzeProfile("octocat"); }}
                  className="mt-4 inline-flex items-center gap-2 text-sm text-blue-200 transition-colors hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  <Sparkles size={14} className="text-cyan-400" aria-hidden="true" />
                  Try with <span className="font-semibold text-white underline underline-offset-4">octocat</span>
                </button>
              </div>

              {/* footer rule */}
              <div className="mt-14 hidden border-t border-blue-100/10 pt-4 sm:block">
                <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-widest text-slate-500">
                  <span>DevDNA / Profile intelligence</span>
                  <span>01 — 04</span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT — sample profile report card */}
          <div className="min-w-0 bg-[#f5faff] px-5 py-8 sm:px-8 sm:py-10 md:px-10 lg:px-10 xl:px-14">
            <div ref={revealPanel} className="mx-auto max-w-[700px]">

              {/* report header bar */}
              <div className="flex items-center justify-between gap-3 border-b border-[#d4e4f4] pb-4">
                <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-slate-500">
                  Field notes <span className="mx-2 text-blue-500">/</span> GitHub
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wide text-blue-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-green-400" />
                  Sample profile
                </span>
              </div>

              {/* profile identity */}
              <div className="mt-6 flex flex-wrap items-start gap-5 sm:gap-7">
                <img
                  src={PROFILE.avatar}
                  alt="Octocat GitHub avatar"
                  width={100} height={100}
                  className="h-[90px] w-[90px] shrink-0 rounded-full border-2 border-blue-100 bg-white object-cover sm:h-[110px] sm:w-[110px]"
                />
                <div className="min-w-0 flex-1">
                  <MonoLabel>Developer</MonoLabel>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">
                    {PROFILE.name}
                  </h2>
                  <a
                    href={`https://github.com/${PROFILE.username}`}
                    target="_blank" rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-blue-600"
                  >
                    @{PROFILE.username}
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </a>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1.5"><MapPin size={12} aria-hidden="true" />{PROFILE.location}</span>
                    <span className="flex items-center gap-1.5"><Building2 size={12} aria-hidden="true" />{PROFILE.company}</span>
                    <span className="flex items-center gap-1.5"><CalendarDays size={12} aria-hidden="true" />{PROFILE.joined}</span>
                  </div>
                </div>
              </div>

              {/* stats row */}
              <div className="mt-7 grid grid-cols-2 border-y border-[#d4e4f4] sm:grid-cols-4">
                <ProfileStat index="01" number={PROFILE.repositories} label="Repositories" />
                <ProfileStat index="02" number={PROFILE.followers}    label="Followers"    />
                <ProfileStat index="03" number={PROFILE.following}    label="Following"    />
                <ProfileStat index="04" number={PROFILE.gists}        label="Gists"        />
              </div>

              {/* language mix + selected work */}
              <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-[0.8fr_1.2fr]">
                {/* language mix */}
                <div>
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <MonoLabel>Signal / A</MonoLabel>
                      <h3 className="mt-1.5 text-base font-semibold text-[#09152f]">Language mix</h3>
                    </div>
                    <span className="font-mono text-[9px] uppercase text-slate-400">By repo</span>
                  </div>
                  <div className="space-y-4">
                    {LANGUAGES.map((lang) => (
                      <div key={lang.name}>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 text-[#09152f]">
                            <span className={`h-2 w-2 rounded-full ${lang.color}`} />
                            {lang.name}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">{lang.percent}%</span>
                        </div>
                        <div className="h-[4px] w-full rounded-full bg-[#dbe9f8]">
                          <div className={`h-full rounded-full ${lang.color} ${lang.bar} transition-all duration-700`} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-6 flex items-center gap-2 border-t border-[#d4e4f4] pt-4">
                    <BarChart3 size={15} className="text-blue-600" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[#09152f]">Repository distribution</span>
                  </div>
                </div>

                {/* selected work */}
                <div>
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <MonoLabel>Signal / B</MonoLabel>
                      <h3 className="mt-1.5 text-base font-semibold text-[#09152f]">Selected work</h3>
                    </div>
                    <span className="font-mono text-[9px] uppercase text-slate-400">By stars</span>
                  </div>
                  <div className="border-t border-[#d4e4f4]">
                    {REPOSITORIES.map((repo, i) => (
                      <a
                        key={repo.name}
                        href={`https://github.com/${PROFILE.username}/${repo.name}`}
                        target="_blank" rel="noopener noreferrer"
                        className="group flex items-start gap-3 border-b border-[#d4e4f4] py-4 transition-colors hover:bg-blue-50/60"
                      >
                        <span className="pt-0.5 font-mono text-[9px] text-blue-500">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-semibold text-[#09152f] group-hover:text-blue-600">
                            {repo.name}
                          </h4>
                          <p className="mt-0.5 text-xs leading-5 text-slate-500">{repo.description}</p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-400">
                            <span className="text-blue-600">{repo.language}</span>
                            <span className="flex items-center gap-1"><Star size={11} aria-hidden="true" />{repo.stars}</span>
                            <span className="flex items-center gap-1"><GitFork size={11} aria-hidden="true" />{repo.forks}</span>
                          </div>
                        </div>
                        <ArrowUpRight
                          size={14} aria-hidden="true"
                          className="mt-0.5 shrink-0 text-blue-500 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                        />
                      </a>
                    ))}
                  </div>
                  <a
                    href={`https://github.com/${PROFILE.username}?tab=repositories`}
                    target="_blank" rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-cyan-600"
                  >
                    Explore all repositories <ArrowRight size={13} aria-hidden="true" />
                  </a>
                </div>
              </div>

              {/* report footer */}
              <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[#d4e4f4] pt-4">
                <span className="font-mono text-[9px] uppercase tracking-wide text-slate-400">
                  DevDNA / Public profile intelligence
                </span>
                <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
                  <Activity size={12} className="text-green-500" aria-hidden="true" />
                  Sample preview only
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ─── MIDDLE SECTION ─── */}
        <HomeMiddlePage
          username={PROFILE.username}
          repositories={homeRepos}
          onOpenRepository={(repo) =>
            navigate(`/repository/${encodeURIComponent(PROFILE.username)}/${encodeURIComponent(repo.name)}`)
          }
          onExploreArchitecture={() =>
            navigate(`/dashboard?user=${encodeURIComponent(PROFILE.username)}`)
          }
        />

        {/* ─── BOTTOM / COMPARE SECTION ─── */}
        <HomeBottomPage />

      </div>
    </SiteLayout>
  );
}
