import {
  CalendarDays,
  ExternalLink,
  Eye,
  GitFork,
  GitBranch,
  Star,
} from "lucide-react";
import { Link } from "react-router-dom";

function formatDate(value) {
  if (!value) return "Date unavailable";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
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
    <div className="flex min-w-0 items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-2 transition-colors duration-200 group-hover:bg-blue-50/70">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600 shadow-sm ring-1 ring-slate-100">
        <Icon size={15} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold tabular-nums text-slate-900">
          {Number(value || 0).toLocaleString()}
        </span>
        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
          {label}
        </span>
      </span>
    </div>
  );
}

export default function RepositoryCard({ repository }) {
  const name = repository?.name || "Untitled repository";
  const owner = typeof repository?.owner === "string"
    ? repository.owner
    : repository?.owner?.login || repository?.ownerLogin || "";
  const localPath = owner && repository?.name
    ? `/repository/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
    : null;
  const externalUrl =
    repository?.htmlUrl ||
    repository?.html_url ||
    (owner && repository?.name ? `https://github.com/${owner}/${name}` : null);
  const isPrivate = Boolean(repository?.private ?? repository?.isPrivate);
  const stars = repository?.stars ?? repository?.stargazers_count ?? 0;
  const forks = repository?.forks ?? repository?.forks_count ?? 0;
  const watchers = repository?.watchers ?? repository?.watchers_count ?? 0;
  const updatedAt = repository?.updatedAt || repository?.updated_at;
  const createdAt = repository?.createdAt || repository?.created_at;
  const branch = repository?.defaultBranch || repository?.default_branch;
  const size = formatSize(repository?.sizeKb ?? repository?.size);
  const issues = repository?.openIssues ?? repository?.open_issues_count;

  return (
    <article className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_5px_20px_rgba(15,23,42,0.035)] transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_18px_40px_rgba(37,99,235,0.10)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-gradient-to-r from-blue-600 via-indigo-500 to-sky-400 transition-transform duration-300 group-hover:scale-x-100" />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-50 to-indigo-100 text-blue-700 ring-1 ring-blue-100 transition-transform duration-300 group-hover:rotate-3 group-hover:scale-105">
              <GitBranch size={17} />
            </span>
            <h3 className="truncate text-base font-bold tracking-tight text-slate-900 transition-colors group-hover:text-blue-700">
              {name}
            </h3>
          </div>
          {owner && <p className="mt-2 truncate pl-11 text-[11px] text-slate-400">{owner}</p>}
        </div>

        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold ${isPrivate ? "border-amber-200 bg-amber-50 text-amber-700" : "border-blue-100 bg-blue-50 text-blue-700"}`}>
          {isPrivate ? "Private" : "Public"}
        </span>
      </div>

      <p className="mt-4 line-clamp-3 min-h-[4.5rem] text-sm leading-6 text-slate-600">
        {repository?.description || "No description provided for this repository."}
      </p>

      <div className="mt-3 min-h-7">
        {repository?.language ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50/70 px-3 py-1.5 text-[11px] font-semibold text-indigo-700">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            {repository.language}
          </span>
        ) : (
          <span className="text-[11px] text-slate-400">Language not detected</span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 border-y border-slate-100 py-3">
        <Stat icon={Star} label="Stars" value={stars} />
        <Stat icon={GitFork} label="Forks" value={forks} />
        <Stat icon={Eye} label="Watchers" value={watchers} />
      </div>

      <div className="mt-4 space-y-2 text-[11px] text-slate-500">
        <p className="flex items-center gap-2">
          <CalendarDays size={13} className="shrink-0 text-blue-500" />
          <span>Updated {formatDate(updatedAt)}</span>
        </p>
        <div className="flex flex-wrap gap-x-3 gap-y-1 pl-5">
          {createdAt && <span>Created {formatDate(createdAt)}</span>}
          {issues !== undefined && <span>{issues} open issues</span>}
          {size && <span>{size}</span>}
          {branch && <span className="inline-flex items-center gap-1"><GitBranch size={11} />{branch}</span>}
        </div>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        {localPath ? (
          <Link
            to={localPath}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-700 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-700/15 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-blue-700/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            Explore repository
            <ExternalLink size={13} />
          </Link>
        ) : (
          <span className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-400">
            Repository unavailable
          </span>
        )}

        {externalUrl && (
          <a
            href={externalUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-600 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            GitHub
            <ExternalLink size={12} />
          </a>
        )}
      </div>
    </article>
  );
}
