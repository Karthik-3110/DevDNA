import {useRef,useEffect,useState} from "react";
import {useNavigate} from "react-router-dom";
import {prepare} from "../lib/intent";
import {openRepository,fetchBranches} from "../lib/githubApi";
import {useAuth} from "./Auth";
import {
  ArrowUpRight,
  CalendarDays,
  CircleDot,
  ExternalLink,
  Eye,
  FolderGit2,
  GitBranch,
  GitFork,
  Globe2,
  LockKeyhole,
  Star,
} from "lucide-react";
import { Link } from "react-router-dom";

function formatDate(value) {
  if (!value) return "Date unavailable";

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date unavailable";

  // Format in UTC so the displayed date is the GitHub timestamp's calendar
  // date everywhere, never shifted a day by the viewer's timezone.
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

function formatSize(value) {
  const size = Number(value);
  if (!Number.isFinite(size) || size < 0) return null;
  if (size >= 1024) return `${(size / 1024).toFixed(1)} MB`;
  return `${size} KB`;
}

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="min-w-0 px-3 py-3 text-center">
      <div className="flex items-center justify-center gap-1.5 text-[#08152F]">
        <Icon size={13} className="shrink-0 text-[#2563EB]" aria-hidden="true" />
        <span className="truncate font-mono text-xs font-semibold tabular-nums">
          {Number(value || 0).toLocaleString()}
        </span>
      </div>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-slate-500">
        {label}
      </p>
    </div>
  );
}

export default function RepositoryCard({ repository }) {
  const name = repository?.name || "Untitled repository";
  const owner =
    typeof repository?.owner === "string"
      ? repository.owner
      : repository?.owner?.login || repository?.ownerLogin || "";

  const localPath =
    owner && repository?.name
      ? `/repository/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
      : null;

  const {prompt,isRegistered}=useAuth();
  const navigate=useNavigate();
  const timer=useRef(),live=useRef(true);
  const [error,setError]=useState("");
  const [opening,setOpening]=useState(false);
  useEffect(()=>{live.current=true;return ()=>{live.current=false;clearTimeout(timer.current)}},[]);
  function warm(){
    if(!isRegistered)return prepare(()=>import("./AuthDialog"));
    prepare(()=>import("../pages/RepositoryPage"));
    // Metadata is already present on the list. Only warm permitted branches.
    prepare(()=>fetchBranches(owner,name))
  }
  async function explore(e){
    if(!isRegistered){e.preventDefault();return prompt("repo",()=>navigate(localPath))}
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    e.preventDefault();
    if(opening)return;
    setOpening(true);setError("");
    import("../pages/RepositoryPage").catch(()=>{});
    try{await openRepository(owner,name);if(live.current)navigate(localPath)}
    catch(err){
     if(!live.current)return;
     if(err.name!=="AbortError")setError(err.message)
    }finally{setOpening(false)}
  }
  const externalUrl =
    repository?.htmlUrl ||
    repository?.html_url ||
    (owner && repository?.name
      ? `https://github.com/${owner}/${name}`
      : null);

  const isPrivate = repository?.visibility
    ? repository.visibility === "private"
    : Boolean(repository?.private ?? repository?.isPrivate);
  const stars = repository?.stars ?? repository?.stargazers_count ?? 0;
  const forks = repository?.forks ?? repository?.forks_count ?? 0;
  // Only subscribers_count is a real watcher count. watchers_count mirrors
  // stars, so it is never substituted when subscribers data is absent.
  const watchers = repository?.watchers ?? repository?.subscribers_count ?? null;
  // pushed_at is the last code push; updated_at also moves on metadata
  // activity (stars, comments) and must not be shown as the update date.
  const pushedAt = repository?.pushedAt || repository?.pushed_at;
  const hasPushDate = Boolean(pushedAt) && !Number.isNaN(new Date(pushedAt).getTime());
  const branch = repository?.defaultBranch || repository?.default_branch;
  const size = formatSize(repository?.sizeKb ?? repository?.size);
  const issues = repository?.openIssues ?? repository?.open_issues_count;

  return (
    <article onMouseEnter={()=>{timer.current=setTimeout(warm,200)}} onMouseLeave={()=>clearTimeout(timer.current)} onFocus={warm} className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-[#dbe9f8] bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-[0_14px_32px_rgba(8,21,47,0.08)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="h-[2px] w-full origin-left scale-x-0 bg-[#06BCD4] transition-transform duration-300 group-hover:scale-x-100 motion-reduce:transition-none" />

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#dbe9f8] bg-[#F5FAFF] text-[#2563EB] transition-colors group-hover:border-[#2563EB]/40 group-hover:bg-[#08152F] group-hover:text-[#06BCD4]">
              <FolderGit2 size={18} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold tracking-tight text-[#08152F] transition-colors group-hover:text-[#2563EB]">
                {name}
              </h3>
              {owner && (
                <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-wide text-slate-400">
                  @{owner}
                </p>
              )}
            </div>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[9px] font-semibold uppercase tracking-wider ${
              isPrivate
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : "border-[#dbe9f8] bg-[#F5FAFF] text-[#08152F]"
            }`}
          >
            {isPrivate ? <LockKeyhole size={10} /> : <Globe2 size={10} className="text-[#06BCD4]" />}
            {isPrivate ? "Private" : "Public"}
          </span>
        </div>

        {/* Description */}
        <p className="mt-4 line-clamp-2 min-h-[44px] text-sm leading-6 text-slate-600">
          {repository?.description || "No description provided for this repository."}
        </p>

        {/* Language & Branch */}
        <div className="mt-4 flex min-h-7 flex-wrap items-center gap-2">
          {repository?.language ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#dbe9f8] bg-[#F5FAFF] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#08152F]">
              <span className="h-2 w-2 rounded-full bg-[#06BCD4]" />
              {repository.language}
            </span>
          ) : (
            <span className="rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wide text-slate-400">
              No language
            </span>
          )}

          {branch && (
            <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#dbe9f8] bg-white px-2.5 py-1 font-mono text-[10px] text-slate-500">
              <GitBranch size={11} className="text-[#2563EB]" aria-hidden="true" />
              <span className="truncate">{branch}</span>
            </span>
          )}
        </div>

        {/* Stats */}
        <div className="mt-5 grid grid-cols-3 divide-x divide-[#dbe9f8] rounded-lg border border-[#dbe9f8] bg-[#F5FAFF]/70">
          <Stat icon={Star} label={Number(stars) === 1 ? "Star" : "Stars"} value={stars} />
          <Stat icon={GitFork} label={Number(forks) === 1 ? "Fork" : "Forks"} value={forks} />
          {watchers !== null && (
            <Stat icon={Eye} label={Number(watchers) === 1 ? "Watcher" : "Watchers"} value={watchers} />
          )}
        </div>

        {/* Metadata */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#dbe9f8] pt-3.5 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-slate-500">
            <CalendarDays size={12} className="text-[#2563EB]" aria-hidden="true" />
            {hasPushDate ? `Updated ${formatDate(pushedAt)}` : "No commits yet"}
          </span>

          <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
            {issues !== undefined && (
              <span className="inline-flex items-center gap-1">
                <CircleDot size={11} aria-hidden="true" />
                {Number(issues) === 1 ? "1 issue" : `${Number(issues).toLocaleString()} issues`}
              </span>
            )}
            {size && <span>{size}</span>}
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5 pt-1">
          {localPath ? (
            <Link
              to={localPath} onClick={explore}
              className="group/btn inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white transition-colors duration-200 hover:bg-[#06BCD4] hover:text-[#08152F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              {opening?"Retrieving details…":"Explore Repository"}
              <ArrowUpRight
                size={15}
                className="transition-transform duration-200 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5"
                aria-hidden="true"
              />
            </Link>
          ) : (
            <span className="flex-1 rounded-lg bg-slate-100 px-4 py-2.5 text-center text-xs font-semibold text-slate-400">
              Repository unavailable
            </span>
          )}

          {externalUrl && (
            <a
              href={externalUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${name} on GitHub`}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#dbe9f8] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#08152F] transition-colors duration-200 hover:border-[#2563EB] hover:bg-[#F5FAFF] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              GitHub
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    {error&&<p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}</article>
  );
}
