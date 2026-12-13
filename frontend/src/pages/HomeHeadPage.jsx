import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity, ArrowDown, ArrowRight, ArrowUpRight, Loader2, BarChart3, Building2,
  CalendarDays, GitFork, MapPin, Sparkles, Star,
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
};

const STATS = [
  { label: "Repositories", value: 8 },
  { label: "Followers", value: 25444 },
  { label: "Following", value: 9 },
  { label: "Gists", value: 8 },
];

const LANGUAGES = [
  { name: "HTML", percent: 33, color: "bg-blue-500" },
  { name: "Ruby", percent: 33, color: "bg-cyan-400" },
  { name: "CSS", percent: 33, color: "bg-violet-400" },
];

const REPOSITORIES = [
  { name: "Spoon-Knife", description: "This repo is for demonstration purposes only.", language: "HTML", stars: 14253, forks: 161799 },
  { name: "Hello-World", description: "My first repository on GitHub!", language: "HTML", stars: 4077, forks: 7789 },
];

const format = (n) => n.toLocaleString("en-US");

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ─── Animation styles ─── */
const STYLES = `
@keyframes dd-rise { from { opacity:0; transform:translateY(18px) } to { opacity:1; transform:none } }
@keyframes dd-spin { to { transform:rotate(360deg) } }
@keyframes dd-float { 50% { transform:translateY(-5px) } }
@keyframes dd-shake { 20%,60% { transform:translateX(-6px) } 40%,80% { transform:translateX(6px) } }
@keyframes dd-scan { from { transform:translateX(-100%) } to { transform:translateX(400%) } }
.dd-rise { animation:dd-rise .9s cubic-bezier(.16,1,.3,1) both; animation-delay:var(--d,0ms) }
.dd-wait .dd-item { opacity:0 }
.dd-show .dd-item { animation:dd-rise .85s cubic-bezier(.16,1,.3,1) both; animation-delay:var(--d,0ms) }
.dd-orbit { animation:dd-spin 18s linear infinite }
.dd-orbit-slow { animation:dd-spin 28s linear infinite reverse }
.dd-float { animation:dd-float 5s ease-in-out infinite }
.dd-halo { animation:dd-spin 8s linear infinite; background:conic-gradient(#2563eb,#22d3ee,#a78bfa,#2563eb) }
.dd-shake { animation:dd-shake .4s ease }
.dd-scan { animation:dd-scan 1.8s .5s ease-in-out both }
.dd-grid { background-image:linear-gradient(rgba(96,165,250,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(96,165,250,.07) 1px,transparent 1px); background-size:36px 36px }
@keyframes dd-ripple { from { transform:scale(0); opacity:.45 } to { transform:scale(1); opacity:0 } }
@keyframes dd-bob { 50% { transform:translateY(3px) } }
.dd-btn { position:relative; overflow:hidden; isolation:isolate; transition:transform .35s cubic-bezier(.16,1,.3,1), box-shadow .35s, background-color .35s, border-color .35s, color .35s }
.dd-btn:hover { transform:translateY(-2px); box-shadow:0 12px 24px -12px rgba(37,99,235,.75) }
.dd-btn:active { transform:scale(.96) }
.dd-btn:disabled { cursor:wait; transform:none }
.dd-btn::after { content:""; position:absolute; inset:0; z-index:-1; background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.35) 50%,transparent 70%); transform:translateX(-110%); transition:transform .7s ease }
.dd-btn:hover::after { transform:translateX(110%) }
.dd-ripple { position:absolute; border-radius:999px; background:currentColor; pointer-events:none; animation:dd-ripple .6s ease-out forwards }
.dd-bob { animation:dd-bob 1.6s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) {
  .dd-root * { animation:none !important; transition:none !important }
  .dd-wait .dd-item { opacity:1 }
  .dd-scan { display:none }
}
`;

const QUICK_PICKS = ["torvalds", "gaearon", "sindresorhus"];

function ripple(e) {
  if (prefersReducedMotion()) return;
  const button = e.currentTarget;
  const box = button.getBoundingClientRect();
  const size = Math.max(box.width, box.height) * 2;
  const dot = document.createElement("span");
  dot.className = "dd-ripple";
  Object.assign(dot.style, {
    width: `${size}px`,
    height: `${size}px`,
    left: `${e.clientX - box.left - size / 2}px`,
    top: `${e.clientY - box.top - size / 2}px`,
  });
  dot.addEventListener("animationend", () => dot.remove());
  button.appendChild(dot);
}

/* ─── Hooks ─── */
function useInView() {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    }, { threshold: 0.1 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, inView];
}

function CountUp({ value, start }) {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    if (!start) return;
    if (prefersReducedMotion()) { setCurrent(value); return; }
    let frame;
    let began;
    const tick = (now) => {
      began ??= now;
      const t = Math.min((now - began) / 1200, 1);
      setCurrent(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [start, value]);
  return (
    <>
      <span aria-hidden="true">{format(current)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

/* ─── Small atoms ─── */
const delay = (ms) => ({ "--d": `${ms}ms` });

function MonoLabel({ children }) {
  return (
    <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-600">
      {children}
    </span>
  );
}

function SectionHeading({ label, title, note }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-2">
      <div>
        <MonoLabel>{label}</MonoLabel>
        <h3 className="mt-1.5 text-base font-semibold text-[#09152f]">{title}</h3>
      </div>
      <span className="font-mono text-[9px] uppercase text-slate-500">{note}</span>
    </div>
  );
}

export default function HomeHeadPage() {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const navigate = useNavigate();
  const [reportRef, shown] = useInView();
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);
  const nextRef = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const scrollToNext = () =>
    nextRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });

  const fail = (message) => {
    setError(message);
    setShakeKey((k) => k + 1);
  };

  const analyzeProfile = (value = username) => {
    if (loading) return;
    const clean = value.trim().replace(/^@/, "");
    if (!clean) return fail("Please enter a GitHub username.");
    if (!/^[a-zA-Z0-9-]+$/.test(clean)) return fail("Use only letters, numbers and hyphens.");
    setError("");
    setLoading(true);
    timer.current = setTimeout(
      () => navigate(`/dashboard?user=${encodeURIComponent(clean)}`),
      prefersReducedMotion() ? 0 : 450
    );
  };

  const handleSubmit = (e) => { e.preventDefault(); analyzeProfile(); };

  /* cursor spotlight, updated without re-rendering */
  const moveSpotlight = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - box.top}px`);
  };

  const homeRepos = REPOSITORIES.map((repo, i) => ({
    id: i + 1,
    name: repo.name,
    description: repo.description,
    language: repo.language,
    stargazers_count: repo.stars,
    forks_count: repo.forks,
  }));

  return (
    <SiteLayout>
      <style>{STYLES}</style>
      <div id="main-content" className="dd-root w-full overflow-x-hidden bg-[#f5faff]">

        {/* ─── HERO ─── */}
        <section className="grid w-full grid-cols-1 lg:grid-cols-[38%_62%]" style={{ minHeight: "calc(100svh - 76px)" }}>

          {/* LEFT: search panel */}
          <div
            onMouseMove={moveSpotlight}
            className="group/hero relative flex flex-col justify-center overflow-hidden bg-[#08152f] px-6 py-16 text-white sm:px-10 xl:px-14"
          >
            <div aria-hidden="true" className="dd-grid pointer-events-none absolute inset-0" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover/hero:opacity-100"
              style={{ background: "radial-gradient(320px circle at var(--x,50%) var(--y,50%), rgba(34,211,238,.13), transparent 70%)" }}
            />
            <div aria-hidden="true" className="dd-orbit pointer-events-none absolute -right-24 top-24 h-64 w-64 rounded-full border border-blue-400/15">
              <span className="absolute -top-1 left-1/2 h-2 w-2 rounded-full bg-blue-400" />
            </div>
            <div aria-hidden="true" className="dd-orbit-slow pointer-events-none absolute -right-14 top-[8.5rem] h-44 w-44 rounded-full border border-cyan-400/15">
              <span className="absolute -bottom-1 left-1/2 h-1.5 w-1.5 rounded-full bg-cyan-400" />
            </div>

            <div className="relative z-10 mx-auto w-full max-w-[500px] lg:mx-0">
              <div className="dd-rise mb-9 flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#263c64] font-mono text-[11px] text-cyan-400">01</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300">Public profile index</span>
              </div>

              <h1
                className="font-semibold leading-[1.06] tracking-[-0.05em] text-[#f5f8ff]"
                style={{ fontSize: "clamp(2.5rem,4vw,3.8rem)" }}
              >
                <span className="dd-rise block" style={delay(100)}>Read the work</span>
                <span className="dd-rise block" style={delay(200)}>behind a{" "}
                  <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">GitHub&nbsp;handle.</span>
                </span>
              </h1>

              <p className="dd-rise mt-6 max-w-[420px] text-base leading-7 text-blue-100/75" style={delay(320)}>
                A closer look at the people, projects, and language patterns hiding in public repositories.
              </p>

              <div className="dd-rise mt-10" style={delay(440)}>
                <form onSubmit={handleSubmit} noValidate>
                  <label htmlFor="github-username" className="mb-3 block font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300">
                    GitHub username
                  </label>

                  {/* the wrapper shakes, so the input keeps focus */}
                  <div
                    ref={(el) => {
                      if (!el || !shakeKey || el.dataset.shake === String(shakeKey)) return;
                      el.dataset.shake = String(shakeKey);
                      el.classList.remove("dd-shake");
                      void el.offsetWidth;
                      el.classList.add("dd-shake");
                    }}
                    className={`flex h-[54px] items-stretch border bg-[#0c1b38] transition-[border-color,box-shadow] duration-300 focus-within:shadow-[0_0_0_4px_rgba(34,211,238,.14)] ${error ? "border-red-400" : "border-[#293d63] focus-within:border-cyan-400"}`}
                  >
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
                      disabled={loading}
                      onPointerDown={ripple}
                      className="dd-btn group m-1 flex shrink-0 items-center gap-2 bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-cyan-400 hover:text-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    >
                      <span className="hidden sm:inline">{loading ? "Reading…" : "Read profile"}</span>
                      <span className="sm:hidden">Go</span>
                      {loading
                        ? <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                        : <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1" />}
                    </button>
                  </div>

                  {error && <p id="hero-error" role="alert" className="dd-rise mt-2 text-xs text-red-300">{error}</p>}
                </form>

                <button
                  type="button"
                  onClick={() => { setUsername("octocat"); analyzeProfile("octocat"); }}
                  className="group mt-4 inline-flex items-center gap-2 text-sm text-blue-200 transition-colors hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  <Sparkles size={14} aria-hidden="true" className="text-cyan-400 transition-transform duration-500 group-hover:rotate-180" />
                  Try with <span className="font-semibold text-white underline underline-offset-4">octocat</span>
                </button>

                <div className="mt-4 flex flex-wrap gap-2">
                  {QUICK_PICKS.map((name, i) => (
                    <span key={name} className="dd-rise" style={delay(600 + i * 90)}>
                      <button
                        type="button"
                        disabled={loading}
                        onPointerDown={ripple}
                        onClick={() => { setUsername(name); analyzeProfile(name); }}
                        className="dd-btn border border-[#293d63] bg-[#0c1b38] px-3 py-1.5 font-mono text-[11px] text-blue-200 hover:border-cyan-400 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                      >
                        @{name}
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-14 hidden border-t border-blue-100/10 pt-4 sm:block">
                <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-widest text-slate-400">
                  <span>DevDNA / Profile intelligence</span>
                  <button
                    type="button"
                    onClick={scrollToNext}
                    onPointerDown={ripple}
                    className="dd-btn flex items-center gap-2 border border-[#293d63] px-3 py-2 uppercase tracking-widest text-blue-200 hover:border-cyan-400 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                  >
                    Explore below
                    <ArrowDown size={12} aria-hidden="true" className="dd-bob" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: sample report */}
          <div className="min-w-0 bg-[#f5faff] px-5 py-8 sm:px-8 sm:py-10 md:px-10 xl:px-14">
            <div ref={reportRef} className={`mx-auto max-w-[700px] ${shown ? "dd-show" : "dd-wait"}`}>

              <div className="dd-item relative flex items-center justify-between gap-3 overflow-hidden border-b border-[#d4e4f4] pb-4">
                <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-slate-500">
                  Field notes <span className="mx-2 text-blue-500">/</span> GitHub
                </span>
                <span className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-wide text-blue-600">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                    <span className="relative h-1.5 w-1.5 rounded-full bg-green-500" />
                  </span>
                  Sample profile
                </span>
                {shown && <span aria-hidden="true" className="dd-scan absolute bottom-0 left-0 h-0.5 w-1/4 bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />}
              </div>

              <div className="dd-item mt-6 flex flex-wrap items-start gap-5 sm:gap-7" style={delay(100)}>
                <div className="dd-float relative shrink-0 rounded-full p-[3px]">
                  <span aria-hidden="true" className="dd-halo absolute inset-0 rounded-full" />
                  <img
                    src={PROFILE.avatar}
                    alt="Octocat GitHub avatar"
                    width={110} height={110}
                    className="relative h-[90px] w-[90px] rounded-full border-2 border-white bg-white object-cover sm:h-[110px] sm:w-[110px]"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <MonoLabel>Developer</MonoLabel>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">{PROFILE.name}</h2>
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

              <div className="dd-item mt-7 grid grid-cols-2 border-y border-[#d4e4f4] sm:grid-cols-4" style={delay(200)}>
                {STATS.map((stat, i) => (
                  <div key={stat.label} className="group relative min-w-0 border-r border-[#dbe9f8] px-4 py-4 transition-colors last:border-r-0 hover:bg-white sm:px-5 sm:py-5">
                    <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-blue-600 transition-transform duration-300 group-hover:scale-x-100" />
                    <MonoLabel>{`0${i + 1}`}</MonoLabel>
                    <p className="mt-2 text-xl font-semibold tabular-nums tracking-tight text-[#09152f] sm:text-2xl">
                      <CountUp value={stat.value} start={shown} />
                    </p>
                    <p className="mt-0.5 font-mono text-[9px] uppercase tracking-wide text-slate-500 sm:text-[10px]">{stat.label}</p>
                  </div>
                ))}
              </div>

              <div className="dd-item mt-8 grid grid-cols-1 gap-8 md:grid-cols-[0.8fr_1.2fr]" style={delay(300)}>
                <div>
                  <SectionHeading label="Signal / A" title="Language mix" note="By repo" />
                  <div className="space-y-4">
                    {LANGUAGES.map((lang, i) => (
                      <div key={lang.name}>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 text-[#09152f]">
                            <span className={`h-2 w-2 rounded-full ${lang.color}`} />
                            {lang.name}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">{lang.percent}%</span>
                        </div>
                        <div className="h-[5px] w-full overflow-hidden rounded-full bg-[#dbe9f8]">
                          <div
                            className={`h-full rounded-full ${lang.color} transition-[width] duration-1000 ease-out`}
                            style={{ width: shown ? `${lang.percent}%` : 0, transitionDelay: `${500 + i * 150}ms` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-6 flex items-center gap-2 border-t border-[#d4e4f4] pt-4">
                    <BarChart3 size={15} className="text-blue-600" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[#09152f]">Repository distribution</span>
                  </div>
                </div>

                <div>
                  <SectionHeading label="Signal / B" title="Selected work" note="By stars" />
                  <div className="border-t border-[#d4e4f4]">
                    {REPOSITORIES.map((repo, i) => (
                      <a
                        key={repo.name}
                        href={`https://github.com/${PROFILE.username}/${repo.name}`}
                        target="_blank" rel="noopener noreferrer"
                        className="group relative flex items-start gap-3 border-b border-[#d4e4f4] py-4 pr-2 transition-all duration-300 hover:bg-white hover:pl-3 hover:shadow-[0_8px_24px_-12px_rgba(37,99,235,.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 origin-top scale-y-0 bg-blue-600 transition-transform duration-300 group-hover:scale-y-100" />
                        <span className="pt-0.5 font-mono text-[9px] text-blue-500">{`0${i + 1}`}</span>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-semibold text-[#09152f] group-hover:text-blue-600">{repo.name}</h4>
                          <p className="mt-0.5 text-xs leading-5 text-slate-500">{repo.description}</p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-500">
                            <span className="text-blue-600">{repo.language}</span>
                            <span className="flex items-center gap-1"><Star size={11} aria-hidden="true" />{format(repo.stars)}</span>
                            <span className="flex items-center gap-1"><GitFork size={11} aria-hidden="true" />{format(repo.forks)}</span>
                          </div>
                        </div>
                        <ArrowUpRight size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-500 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                      </a>
                    ))}
                  </div>
                  <a
                    href={`https://github.com/${PROFILE.username}?tab=repositories`}
                    target="_blank" rel="noopener noreferrer"
                    className="group mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-cyan-600"
                  >
                    Explore all repositories
                    <ArrowRight size={13} aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
                  </a>
                </div>
              </div>

              <div className="dd-item mt-7 flex flex-wrap gap-3" style={delay(380)}>
                <button
                  type="button"
                  onPointerDown={ripple}
                  onClick={() => navigate(`/dashboard?user=${PROFILE.username}`)}
                  className="dd-btn group flex items-center gap-2 bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-[#08152f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  Open sample dashboard
                  <ArrowRight size={15} aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1" />
                </button>
                <a
                  href={`https://github.com/${PROFILE.username}`}
                  target="_blank" rel="noopener noreferrer"
                  onPointerDown={ripple}
                  className="dd-btn group flex items-center gap-2 border border-[#d4e4f4] bg-white px-5 py-3 text-sm font-semibold text-[#09152f] hover:border-blue-600 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  View on GitHub
                  <ArrowUpRight size={15} aria-hidden="true" className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </a>
              </div>

              <div className="dd-item mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[#d4e4f4] pt-4" style={delay(400)}>
                <span className="font-mono text-[9px] uppercase tracking-wide text-slate-500">DevDNA / Public profile intelligence</span>
                <span className="flex items-center gap-1.5 text-[10px] text-slate-500">
                  <Activity size={12} className="text-green-500" aria-hidden="true" />
                  Sample preview only
                </span>
              </div>
            </div>
          </div>
        </section>

        <div ref={nextRef} className="scroll-mt-20">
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
        </div>

        <HomeBottomPage />
      </div>
    </SiteLayout>
  );
}