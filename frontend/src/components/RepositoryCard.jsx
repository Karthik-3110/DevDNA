import {
  CalendarDays,
  ExternalLink,
  Eye,
  GitFork,
  GitBranch,
  Star,
  CircleDot,
  LockKeyhole,
  Globe2,
  ArrowUpRight,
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
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-3 transition-colors duration-200 hover:bg-blue-50/70">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm ring-1 ring-slate-100">
        <Icon size={16} strokeWidth={2} />
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold tabular-nums text-slate-900">
          {Number(value || 0).toLocaleString()}
        </p>
        <p className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">
          {label}
        </p>
      </div>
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

  const externalUrl =
    repository?.htmlUrl ||
    repository?.html_url ||
    (owner && repository?.name
      ? `https://github.com/${owner}/${name}`
      : null);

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
    <article className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-[24px] border border-slate-200/80 bg-white shadow-[0_4px_20px_rgba(15,23,42,0.035)] transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_20px_45px_rgba(37,99,235,0.10)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="absolute inset-x-0 top-0 h-[3px] origin-left scale-x-0 bg-gradient-to-r from-blue-600 via-indigo-500 to-sky-400 transition-transform duration-300 group-hover:scale-x-100" />

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        {/* Repository header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-blue-100 bg-gradient-to-br from-blue-50 to-indigo-100 text-blue-700 shadow-sm transition-all duration-300 group-hover:scale-105 group-hover:rotate-2">
              <GitBranch size={19} strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-bold tracking-tight text-slate-950 transition-colors group-hover:text-blue-700 sm:text-base">
                {name}
              </h3>
              {owner && (
                <p className="mt-1 truncate text-xs font-medium text-slate-400">
                  {owner}
                </p>
              )}
            </div>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] font-bold ${
              isPrivate
                ? "border-amber-200/80 bg-amber-50 text-amber-700"
                : "border-emerald-100 bg-emerald-50 text-emerald-700"
            }`}
          >
            {isPrivate ? <LockKeyhole size={11} /> : <Globe2 size={11} />}
            {isPrivate ? "Private" : "Public"}
          </span>
        </div>

        {/* Description */}
        <p className="mt-5 line-clamp-3 min-h-[66px] text-[13px] leading-[1.8] text-slate-500">
          {repository?.description || "No description provided for this repository."}
        </p>

        {/* Language and branch */}
        <div className="mt-4 flex min-h-8 flex-wrap items-center gap-2">
          {repository?.language ? (
            <span className="inline-flex items-center gap-2 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-1.5 text-[11px] font-bold text-indigo-700">
              <span className="h-2 w-2 rounded-full bg-indigo-500 shadow-[0_0_0_3px_rgba(99,102,241,0.10)]" />
              {repository.language}
            </span>
          ) : (
            <span className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-400">
              Language not detected
            </span>
          )}

          {branch && (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[10px] font-semibold text-slate-500">
              <GitBranch size={11} />
              <span className="truncate">{branch}</span>
            </span>
          )}
        </div>

        {/* Repository statistics */}
        <div className="mt-5 grid grid-cols-3 divide-x divide-slate-100 rounded-2xl border border-slate-100 bg-slate-50/70">
          <Stat icon={Star} label="Stars" value={stars} />
          <Stat icon={GitFork} label="Forks" value={forks} />
          <Stat icon={Eye} label="Watchers" value={watchers} />
        </div>

        {/* Metadata */}
        <div className="mt-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
              <CalendarDays size={13} className="text-blue-500" />
              Last updated
            </span>
            <span className="text-xs font-semibold text-slate-600">
              {formatDate(updatedAt)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3">
            {createdAt && (
              <span className="text-[10px] font-medium text-slate-400">
                Created {formatDate(createdAt)}
              </span>
            )}
            {issues !== undefined && (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                <CircleDot size={11} />
                {Number(issues).toLocaleString()} open issues
              </span>
            )}
            {size && (
              <span className="text-[10px] font-medium text-slate-400">
                {size}
              </span>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-6">
          {localPath ? (
            <Link
              to={localPath}
              className="group/btn inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-700 to-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-md shadow-blue-700/15 transition-all duration-200 hover:-translate-y-0.5 hover:from-blue-800 hover:to-indigo-700 hover:shadow-lg hover:shadow-blue-700/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              Explore repository
              <ArrowUpRight
                size={15}
                className="transition-transform duration-200 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5"
              />
            </Link>
          ) : (
            <span className="flex-1 rounded-xl bg-slate-100 px-4 py-3 text-center text-xs font-semibold text-slate-400">
              Repository unavailable
            </span>
          )}

          {externalUrl && (
            <a
              href={externalUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${name} on GitHub`}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600 transition-all duration-200 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              GitHub
              <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
