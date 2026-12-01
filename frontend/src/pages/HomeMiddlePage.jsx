import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Filter,
  FolderGit2,
  GitFork,
  Search,
  Star,
  X,
} from "lucide-react";

/* ─── Scroll-reveal atom ─── */
function useReveal(delay = 0) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { el.style.opacity = "1"; return; }
    el.style.opacity = "0";
    el.style.transform = "translateY(14px)";
    el.style.transition = `opacity .5s ${delay}ms ease, transform .5s ${delay}ms ease`;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        el.style.opacity = "1";
        el.style.transform = "translateY(0)";
        observer.disconnect();
      }
    }, { threshold: 0.08 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [delay]);
  return ref;
}

function MonoLabel({ children }) {
  return (
    <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-600">
      {children}
    </span>
  );
}

function SummaryCard({ index, label, value }) {
  return (
    <div className="min-w-0 border-r border-[#dbe9f8] px-4 py-4 last:border-r-0 sm:px-5 sm:py-5">
      <MonoLabel>{index}</MonoLabel>
      <p className="mt-1.5 text-xl font-semibold tracking-tight text-[#09152f] sm:text-2xl">
        {Number(value || 0).toLocaleString()}
      </p>
      <p className="mt-0.5 font-mono text-[9px] uppercase tracking-wide text-slate-500">
        {label}
      </p>
    </div>
  );
}

function RepositoryRow({ repo, index, onOpenRepository }) {
  const ref = useReveal(index * 40);

  const open = () => {
    if (typeof onOpenRepository === "function") { onOpenRepository(repo); return; }
    if (repo.html_url) window.open(repo.html_url, "_blank", "noopener,noreferrer");
  };
  const canOpen = typeof onOpenRepository === "function" || Boolean(repo.html_url);

  return (
    <article
      ref={ref}
      className="group border-b border-[#dbe9f8] px-4 py-5 transition-colors duration-200 hover:bg-blue-50/60 sm:px-6 sm:py-6"
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <span className="shrink-0 pt-1 font-mono text-[10px] text-blue-500">
          {String(index + 1).padStart(2, "0")}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <FolderGit2 size={16} className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
              <h3 className="break-words text-sm font-semibold text-[#09152f] transition-colors group-hover:text-blue-700 sm:text-base">
                {repo.name || "Untitled"}
              </h3>
            </div>
            <button
              type="button"
              onClick={open}
              disabled={!canOpen}
              aria-label={`Explore ${repo.name || "repository"}`}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700 transition-all duration-200 hover:gap-1.5 hover:text-cyan-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Explore <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>

          <p className="mt-1.5 text-sm leading-6 text-slate-500">
            {repo.description || "No description available."}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10px] uppercase tracking-wide text-slate-400">
            {repo.language && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-500" />
                {repo.language}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Star size={11} aria-hidden="true" />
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

export default function HomeMiddlePage({
  repositories = [],
  username = "octocat",
  onOpenRepository,
}) {
  const [search,   setSearch]   = useState("");
  const [language, setLanguage] = useState("All");

  const safeRepos = Array.isArray(repositories) ? repositories : [];

  const languages = useMemo(() => {
    const vals = safeRepos.map((r) => r.language).filter(Boolean);
    return ["All", ...new Set(vals)];
  }, [safeRepos]);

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

  const introRef = useReveal(0);
  const explorerRef = useReveal(80);

  const hasFilters = search || language !== "All";

  return (
    <section className="w-full overflow-hidden bg-[#f5faff] text-[#09152f]">
      <div className="grid w-full grid-cols-1 items-stretch xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.75fr)]">

        {/* ── REPOSITORY EXPLORER (left on xl+) ── */}
        <div className="order-2 flex min-w-0 flex-col border-y border-[#dbe9f8] bg-white xl:order-1 xl:border-y-0 xl:border-r">

          {/* sub-header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dbe9f8] px-5 py-4 sm:px-7">
            <div className="font-mono text-[10px] uppercase tracking-[0.17em] text-slate-500">
              Field notes <span className="mx-2 text-blue-500">/</span> GitHub
            </div>
            <span className="font-mono text-[9px] uppercase tracking-wide text-blue-600">
              @{username}
            </span>
          </div>

          {/* summary stats */}
          <div className="grid grid-cols-3 border-b border-[#dbe9f8]">
            <SummaryCard index="01" label="Repositories" value={safeRepos.length} />
            <SummaryCard index="02" label="Total stars"  value={totalStars} />
            <SummaryCard index="03" label="Total forks"  value={totalForks} />
          </div>

          {/* search + filter */}
          <div ref={explorerRef} className="min-w-0 flex-1 px-5 pb-7 pt-7 sm:px-7 sm:pb-9 sm:pt-8">
            <div className="mb-1 flex flex-wrap items-end justify-between gap-3">
              <div>
                <MonoLabel>Explore / 01</MonoLabel>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">
                  Repository explorer
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  Search projects by name, description or language.
                </p>
              </div>
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-wide text-slate-400">
                {filtered.length} result{filtered.length !== 1 ? "s" : ""}
              </span>
            </div>

            <div className="mt-5 flex min-w-0 flex-col gap-3 sm:flex-row">
              {/* search input */}
              <label className="flex min-w-0 flex-1 items-center gap-3 border border-[#dbe9f8] bg-[#fbfdff] px-4 py-2.5 transition-colors focus-within:border-blue-500">
                <Search size={16} className="shrink-0 text-blue-600" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search repositories..."
                  aria-label="Search repositories"
                  className="w-full min-w-0 bg-transparent text-sm text-[#09152f] outline-none placeholder:text-slate-400"
                />
                {search && (
                  <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="shrink-0 text-slate-400 hover:text-slate-700">
                    <X size={14} />
                  </button>
                )}
              </label>

              {/* language filter */}
              <label className="flex min-w-0 shrink-0 items-center gap-2 border border-[#dbe9f8] bg-[#fbfdff] px-3 sm:w-[180px]">
                <Filter size={14} className="shrink-0 text-blue-600" aria-hidden="true" />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  aria-label="Filter by language"
                  className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-[#09152f] outline-none"
                >
                  {languages.map((l) => (
                    <option key={l} value={l}>{l === "All" ? "All languages" : l}</option>
                  ))}
                </select>
              </label>
            </div>

            {/* repo list */}
            <div className="mt-5 border-t border-[#dbe9f8]">
              {filtered.length > 0 ? (
                filtered.map((repo, i) => (
                  <RepositoryRow
                    key={repo.id || repo.name || i}
                    repo={repo}
                    index={i}
                    onOpenRepository={onOpenRepository}
                  />
                ))
              ) : (
                <div className="px-4 py-14 text-center">
                  <FolderGit2 size={24} className="mx-auto text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-semibold text-[#09152f]">
                    {safeRepos.length ? "No repositories match." : "No repositories available."}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {safeRepos.length ? "Try a different search or language filter." : "This GitHub profile has no public repositories."}
                  </p>
                </div>
              )}
            </div>

            {/* footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#dbe9f8] pt-4">
              <span className="font-mono text-[9px] uppercase tracking-wide text-slate-400">
                {filtered.length} of {safeRepos.length} repositories
              </span>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => { setSearch(""); setLanguage("All"); }}
                  className="text-xs font-semibold text-blue-700 transition-colors hover:text-cyan-700"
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
          className="relative order-1 flex min-w-0 flex-col justify-between overflow-hidden bg-[#08152f] px-6 py-10 text-white sm:px-8 sm:py-12 xl:order-2 xl:min-h-[680px] xl:px-10"
        >
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-20 h-64 w-64 rounded-full border border-blue-400/10" />
          <div aria-hidden="true" className="pointer-events-none absolute -right-10 top-32 h-44 w-44 rounded-full border border-cyan-400/10" />

          <div className="relative z-10">
            <div className="mb-8 flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#263c64] font-mono text-[11px] text-cyan-400">
                02
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300">
                Repository index
              </span>
            </div>

            <h2 className="max-w-[500px] text-3xl font-semibold leading-[1.08] tracking-[-0.04em] text-[#f5f8ff] sm:text-4xl xl:text-[2.75rem]">
              Explore the work behind the{" "}
              <span className="text-cyan-400">repositories.</span>
            </h2>

            <p className="mt-5 max-w-sm text-sm leading-7 text-blue-100/75 sm:text-base sm:leading-8">
              Browse @{username}&apos;s public projects, find the code you need and open a repository to explore how it is built.
            </p>
          </div>

          <div className="relative z-10 mt-10 border-t border-blue-100/10 pt-6">
            <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-slate-400">
              Repository collection
            </span>
            <p className="mt-2 text-5xl font-semibold tracking-tight text-white sm:text-6xl">
              {String(safeRepos.length).padStart(2, "0")}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-blue-100/60">
              Public repositories available to explore
            </p>
          </div>
        </aside>

      </div>
    </section>
  );
}
