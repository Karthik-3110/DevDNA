import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Filter, FolderGit2, GitFork, Search, Star, X } from "lucide-react";


const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
    }, { threshold: 0.08 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, inView];
}

function CountUp({ value, pad = 0 }) {
  const [ref, inView] = useInView();
  const [current, setCurrent] = useState(0);
  const format = (n) => n.toLocaleString().padStart(pad, "0");
  useEffect(() => {
    if (!inView) return;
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
  }, [inView, value]);
  return (
    <span ref={ref} className="tabular-nums">
      <span aria-hidden="true">{format(current)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

const DELAYS = ["delay-0", "delay-75", "delay-150", "delay-200", "delay-300"];
const rise = (on) =>
  `transition-all duration-700 ease-out ${on ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"}`;
const BTN =
  "relative overflow-hidden transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-lg active:scale-95 disabled:hover:translate-y-0 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent before:transition-transform before:duration-700 hover:before:translate-x-full";

function MonoLabel({ children }) {
  return (
    <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-600">
      {children}
    </span>
  );
}

function SummaryCard({ index, label, value }) {
  return (
    <div className="group relative min-w-0 border-r border-[#dbe9f8] px-4 py-4 transition-colors duration-300 last:border-r-0 hover:bg-blue-50/60 sm:px-5 sm:py-5">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-blue-600 transition-transform duration-500 group-hover:scale-x-100" />
      <MonoLabel>{index}</MonoLabel>
      <p className="mt-1.5 text-xl font-semibold tracking-tight text-[#09152f] sm:text-2xl">
        <CountUp value={Number(value || 0)} />
      </p>
      <p className="mt-0.5 font-mono text-[9px] uppercase tracking-wide text-slate-500">{label}</p>
    </div>
  );
}

function RepositoryRow({ repo, index, onOpenRepository }) {
  const [ref, inView] = useInView();

  const open = () => {
    if (typeof onOpenRepository === "function") { onOpenRepository(repo); return; }
    if (repo.html_url) window.open(repo.html_url, "_blank", "noopener,noreferrer");
  };
  const canOpen = typeof onOpenRepository === "function" || Boolean(repo.html_url);

  return (
    <article
      ref={ref}
      className={`${DELAYS[Math.min(index, DELAYS.length - 1)]} ${rise(inView)}`}
    >
      <div className="group relative flex items-start gap-3 border-b border-[#dbe9f8] px-4 py-5 transition-all duration-300 hover:bg-blue-50/60 hover:shadow-[0_12px_28px_-18px_rgba(37,99,235,.55)] sm:gap-4 sm:px-6 sm:py-6 sm:hover:pl-8">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] origin-top scale-y-0 bg-gradient-to-b from-blue-600 to-cyan-400 transition-transform duration-500 group-hover:scale-y-100" />
        <span className="shrink-0 pt-1 font-mono text-[10px] text-blue-500">
          {String(index + 1).padStart(2, "0")}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <FolderGit2 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-600 transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-125" />
              <h3 className="break-words text-sm font-semibold text-[#09152f] transition-colors group-hover:text-blue-700 sm:text-base">
                {repo.name || "Untitled"}
              </h3>
            </div>
            <button
              type="button"
              onClick={open}
              disabled={!canOpen}
              aria-label={`Explore ${repo.name || "repository"}`}
              className={`${BTN} inline-flex shrink-0 items-center gap-1 border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 enabled:hover:border-blue-600 enabled:hover:bg-blue-600 enabled:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:cursor-not-allowed disabled:opacity-40`}
            >
              Explore <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>

          <p className="mt-1.5 text-sm leading-6 text-slate-500">
            {repo.description || "No description available."}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10px] uppercase tracking-wide text-slate-500">
            {repo.language && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-500 transition-shadow duration-300 group-hover:shadow-[0_0_0_4px_rgba(6,182,212,.2)]" />
                {repo.language}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Star size={11} aria-hidden="true" className="transition-colors group-hover:fill-amber-400 group-hover:text-amber-500" />
              {Number(repo.stargazers_count || 0).toLocaleString()}
            </span>
            <span className="inline-flex items-center gap-1">
              <GitFork size={11} aria-hidden="true" />
              {Number(repo.forks_count || 0).toLocaleString()}
            </span>
            <span className="text-[9px]">{repo.private ? "Private" : "Public"}</span>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function HomeMiddlePage({ repositories = [], username = "octocat", onOpenRepository }) {
  const [search, setSearch] = useState("");
  const [language, setLanguage] = useState("All");
  const [explorerRef, explorerShown] = useInView();
  const [introRef, introShown] = useInView();

  const safeRepos = Array.isArray(repositories) ? repositories : [];

  const languages = useMemo(
    () => ["All", ...new Set(safeRepos.map((r) => r.language).filter(Boolean))],
    [safeRepos]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeRepos.filter((r) => {
      const name = String(r.name || "").toLowerCase();
      const desc = String(r.description || "").toLowerCase();
      return (!q || name.includes(q) || desc.includes(q)) &&
        (language === "All" || r.language === language);
    });
  }, [safeRepos, search, language]);

  const totalStars = safeRepos.reduce((s, r) => s + Number(r.stargazers_count || 0), 0);
  const totalForks = safeRepos.reduce((s, r) => s + Number(r.forks_count || 0), 0);
  const hasFilters = search || language !== "All";

  /* cursor glow on the dark panel */
  const moveGlow = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - box.top}px`);
  };

  const field =
    "border border-[#dbe9f8] bg-[#fbfdff] transition-all duration-300 hover:border-blue-300 focus-within:border-blue-500 focus-within:shadow-[0_0_0_4px_rgba(37,99,235,.12)]";

  return (
    <section className="motion-reduce:[&_*]:!animate-none motion-reduce:[&_*]:!transition-none w-full overflow-hidden bg-[#f5faff] text-[#09152f]">
      <div className="grid w-full grid-cols-1 items-stretch xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.75fr)]">

        {/* ── REPOSITORY EXPLORER (left on xl+) ── */}
        <div className="order-2 flex min-w-0 flex-col border-y border-[#dbe9f8] bg-white xl:order-1 xl:border-y-0 xl:border-r">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dbe9f8] px-5 py-4 sm:px-7">
            <div className="font-mono text-[10px] uppercase tracking-[0.17em] text-slate-500">
              Field notes <span className="mx-2 text-blue-500">/</span> GitHub
            </div>
            <span className="font-mono text-[9px] uppercase tracking-wide text-blue-600">@{username}</span>
          </div>

          <div className="grid grid-cols-3 border-b border-[#dbe9f8]">
            <SummaryCard index="01" label="Repositories" value={safeRepos.length} />
            <SummaryCard index="02" label="Total stars" value={totalStars} />
            <SummaryCard index="03" label="Total forks" value={totalForks} />
          </div>

          <div ref={explorerRef} className={`min-w-0 flex-1 px-5 pb-7 pt-7 sm:px-7 sm:pb-9 sm:pt-8 ${rise(explorerShown)}`}>
            <div className="mb-1 flex flex-wrap items-end justify-between gap-3">
              <div>
                <MonoLabel>Explore / 01</MonoLabel>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">Repository explorer</h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  Search by name or description, or filter by language.
                </p>
              </div>
              <span aria-live="polite" className="shrink-0 font-mono text-[9px] uppercase tracking-wide text-slate-500">
                {filtered.length} result{filtered.length !== 1 ? "s" : ""}
              </span>
            </div>

            <div className="mt-5 flex min-w-0 flex-col gap-3 sm:flex-row">
              <label className={`flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 ${field}`}>
                <Search size={16} className="shrink-0 text-blue-600" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search repositories..."
                  aria-label="Search repositories"
                  className="w-full min-w-0 bg-transparent text-sm text-[#09152f] outline-none placeholder:text-slate-400 [&::-webkit-search-cancel-button]:appearance-none"
                />
                {search && (
                  <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="shrink-0 text-slate-400 transition-all duration-300 hover:rotate-90 hover:text-blue-700">
                    <X size={14} />
                  </button>
                )}
              </label>

              <label className={`flex min-w-0 shrink-0 cursor-pointer items-center gap-2 px-3 sm:w-[180px] ${field}`}>
                <Filter size={14} className="shrink-0 text-blue-600" aria-hidden="true" />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  aria-label="Filter by language"
                  className="min-w-0 flex-1 cursor-pointer bg-transparent py-2.5 text-sm text-[#09152f] outline-none"
                >
                  {languages.map((l) => (
                    <option key={l} value={l}>{l === "All" ? "All languages" : l}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-5 border-t border-[#dbe9f8]">
              {filtered.length > 0 ? (
                filtered.map((repo, i) => (
                  <RepositoryRow key={repo.id || repo.name || i} repo={repo} index={i} onOpenRepository={onOpenRepository} />
                ))
              ) : (
                <div className="px-4 py-14 text-center">
                  <FolderGit2 size={24} className="animate-bounce mx-auto text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-semibold text-[#09152f]">
                    {safeRepos.length ? "No repositories match." : "No repositories available."}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {safeRepos.length ? "Try a different search or language filter." : "This GitHub profile has no public repositories."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2 border-t border-[#dbe9f8] pt-4">
              <span className="font-mono text-[9px] uppercase tracking-wide text-slate-500">
                {filtered.length} of {safeRepos.length} repositories
              </span>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => { setSearch(""); setLanguage("All"); }}
                  className={`${BTN} border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:border-blue-600 hover:bg-blue-50`}
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ── INTRO PANEL (right on xl+) ── */}
        <aside
          ref={introRef}
          onMouseMove={moveGlow}
          className="group/aside relative order-1 flex min-w-0 flex-col justify-between overflow-hidden bg-[#08152f] px-6 py-10 text-white sm:px-8 sm:py-12 xl:order-2 xl:min-h-[680px] xl:px-10"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover/aside:opacity-100 bg-[radial-gradient(300px_circle_at_var(--x,50%)_var(--y,50%),rgba(34,211,238,.14),transparent_70%)]"
          />
          <div aria-hidden="true" className="animate-spin [animation-duration:18s] pointer-events-none absolute -right-24 top-20 h-64 w-64 rounded-full border border-blue-400/15">
            <span className="absolute -top-1 left-1/2 h-2 w-2 rounded-full bg-blue-400" />
          </div>
          <div aria-hidden="true" className="animate-spin [animation-direction:reverse] [animation-duration:28s] pointer-events-none absolute -right-14 top-[7.5rem] h-44 w-44 rounded-full border border-cyan-400/15">
            <span className="absolute -bottom-1 left-1/2 h-1.5 w-1.5 rounded-full bg-cyan-400" />
          </div>

          <div className={`relative z-10 ${rise(introShown)}`}>
            <div className="mb-8 flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#263c64] font-mono text-[11px] text-cyan-400">02</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300">Repository index</span>
            </div>

            <h2 className="max-w-[500px] text-3xl font-semibold leading-[1.08] tracking-[-0.04em] text-[#f5f8ff] sm:text-4xl xl:text-[2.75rem]">
              Explore the work behind the{" "}
              <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">repositories.</span>
            </h2>

            <p className="mt-5 max-w-sm text-sm leading-7 text-blue-100/75 sm:text-base sm:leading-8">
              Browse @{username}&apos;s public projects, find the code you need and open a repository to explore how it is built.
            </p>
          </div>

          <div className="relative z-10 mt-10 border-t border-blue-100/10 pt-6">
            <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-slate-400">Repository collection</span>
            <p className="mt-2 text-5xl font-semibold tracking-tight text-white sm:text-6xl">
              <CountUp value={safeRepos.length} pad={2} />
            </p>
            <p className="mt-1.5 text-xs leading-5 text-blue-100/60">Public repositories available to explore</p>
          </div>
        </aside>
      </div>
    </section>
  );
}