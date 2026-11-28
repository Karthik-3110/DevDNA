
import {
  AlertCircle,
  Inbox,
  RefreshCw,
  Sparkles,
  Clock3,
  FileSearch,
} from "lucide-react";
import { useEffect, useState } from "react";

export function Skeleton({ className = "" }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-xl bg-gradient-to-r from-slate-100 via-slate-200/80 to-slate-100 ${className}`}
    />
  );
}

export function SectionSkeleton({ cards = 3 }) {
  return (
    <div
      className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"
      aria-label="Loading content"
      aria-busy="true"
    >
      {Array.from({ length: cards }, (_, index) => (
        <div
          key={index}
          className="overflow-hidden rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>

          <div className="mt-7 space-y-3">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-4/6" />
          </div>

          <div className="mt-7 flex gap-2">
            <Skeleton className="h-7 w-20 rounded-lg" />
            <Skeleton className="h-7 w-24 rounded-lg" />
          </div>

          <Skeleton className="mt-7 h-10 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}) {
  const retryMatch = String(message || "").match(
    /\[\[retryAt:([^\]]+)\]\]/
  );

  const retryAt = retryMatch
    ? new Date(retryMatch[1]).getTime()
    : 0;

  const visibleMessage = String(message || "").replace(
    /\s*\[\[retryAt:[^\]]+\]\]/,
    ""
  );

  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!retryAt || retryAt <= Date.now()) return undefined;

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [retryAt]);

  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const waiting = remaining > 0;

  const formatRemaining = () => {
    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    if (minutes > 0) return `${minutes}m ${seconds}s`;
    return `${seconds}s`;
  };

  return (
    <section
      role="alert"
      className="relative overflow-hidden rounded-[24px] border border-red-100 bg-white shadow-[0_12px_35px_rgba(15,23,42,0.04)]"
    >
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-red-400 via-rose-500 to-red-400" />

      <div className="px-6 py-10 text-center sm:px-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-red-100 bg-red-50">
          <AlertCircle size={29} className="text-red-500" />
        </div>

        <h2 className="mt-5 text-xl font-bold tracking-tight text-slate-950">
          {title}
        </h2>

        <p className="mx-auto mt-2 max-w-md text-sm leading-7 text-slate-500">
          {visibleMessage || "Something unexpected happened. Please try again."}
        </p>

        {waiting && (
          <div className="mx-auto mt-5 inline-flex items-center gap-2 rounded-xl border border-amber-100 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-700">
            <Clock3 size={15} />
            Try again in {formatRemaining()}
          </div>
        )}

        {onRetry && (
          <div className="mt-6">
            <button
              type="button"
              onClick={onRetry}
              disabled={waiting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#172554] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-950/10 transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-blue-900/20 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
            >
              <RefreshCw
                size={15}
                className={waiting ? "" : "transition-transform duration-300 group-hover:rotate-180"}
              />
              {waiting ? "Please wait" : "Try again"}
            </button>
          </div>
        )}
      </div>

      <div className="border-t border-red-50 bg-red-50/30 px-5 py-3 text-center">
        <span className="text-[11px] font-medium tracking-wide text-slate-400">
          DEV DNA · ERROR RECOVERY
        </span>
      </div>
    </section>
  );
}

export function EmptyState({
  title = "Nothing to show yet",
  message = "There is no data available here right now.",
  action,
}) {
  return (
    <section className="relative overflow-hidden rounded-[24px] border border-dashed border-slate-200 bg-white px-6 py-12 text-center sm:px-10">
      <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-blue-50/80 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-16 -left-12 h-40 w-40 rounded-full bg-indigo-50/70 blur-3xl" />

      <div className="relative">
        <div className="mx-auto flex h-[68px] w-[68px] items-center justify-center rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-indigo-50 shadow-sm">
          <Inbox size={31} strokeWidth={1.8} className="text-blue-700" />
        </div>

        <h2 className="mt-5 text-xl font-bold tracking-tight text-slate-950">
          {title}
        </h2>

        <p className="mx-auto mt-2 max-w-md text-sm leading-7 text-slate-500">
          {message}
        </p>

        {action && (
          <div className="mt-6 flex justify-center">
            {action}
          </div>
        )}

        <div className="mt-7 flex items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          <Sparkles size={13} className="text-blue-500" />
          DevDNA Workspace
        </div>
      </div>
    </section>
  );
}

export function NotFoundState({
  title = "No results found",
  message = "Try changing your search or selecting another repository.",
  action,
}) {
  return (
    <section className="rounded-[24px] border border-slate-200 bg-white px-6 py-12 text-center shadow-sm sm:px-10">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-50 text-slate-400">
        <FileSearch size={30} strokeWidth={1.7} />
      </div>

      <h2 className="mt-5 text-xl font-bold text-slate-950">
        {title}
      </h2>

      <p className="mx-auto mt-2 max-w-md text-sm leading-7 text-slate-500">
        {message}
      </p>

      {action && (
        <div className="mt-6 flex justify-center">
          {action}
        </div>
      )}
    </section>
  );
}
