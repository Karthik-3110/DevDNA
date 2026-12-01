import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  FileSearch,
  Inbox,
  Info,
  RefreshCw,
} from "lucide-react";
import { useEffect, useState } from "react";

export function Skeleton({ className = "" }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-lg bg-[#e6effa] ${className}`}
    />
  );
}

export function SectionSkeleton({ cards = 3 }) {
  return (
    <div
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
      aria-label="Loading content"
      aria-busy="true"
    >
      {Array.from({ length: cards }, (_, index) => (
        <div
          key={index}
          className="overflow-hidden rounded-xl border border-[#dbe9f8] bg-white p-5"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>

          <div className="mt-6 space-y-2.5">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
          </div>

          <div className="mt-6 flex gap-2">
            <Skeleton className="h-6 w-20 rounded-md" />
            <Skeleton className="h-6 w-24 rounded-md" />
          </div>

          <Skeleton className="mt-6 h-10 w-full rounded-lg" />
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
      className="overflow-hidden rounded-xl border border-red-200 bg-white"
    >
      <div className="h-[2px] w-full bg-red-500" />

      <div className="px-6 py-10 text-center sm:px-10">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600">
          <AlertCircle size={22} aria-hidden="true" />
        </div>

        <h2 className="mt-4 text-lg font-semibold tracking-tight text-[#08152F]">
          {title}
        </h2>

        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
          {visibleMessage || "Something unexpected happened. Please try again."}
        </p>

        {waiting && (
          <div className="mx-auto mt-4 inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 font-mono text-xs font-semibold text-amber-800">
            <Clock3 size={14} aria-hidden="true" />
            Try again in {formatRemaining()}
          </div>
        )}

        {onRetry && (
          <div className="mt-6">
            <button
              type="button"
              onClick={onRetry}
              disabled={waiting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#06BCD4] hover:text-[#08152F] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw size={15} aria-hidden="true" />
              {waiting ? "Please wait" : "Try again"}
            </button>
          </div>
        )}
      </div>

      <div className="border-t border-red-100 bg-red-50/40 px-5 py-2.5 text-center">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">
          DevDNA · Error Recovery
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
    <section className="rounded-xl border border-[#dbe9f8] bg-white px-6 py-12 text-center sm:px-10">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#dbe9f8] bg-[#F5FAFF] text-[#2563EB]">
        <Inbox size={22} strokeWidth={1.8} aria-hidden="true" />
      </div>

      <h2 className="mt-4 text-lg font-semibold tracking-tight text-[#08152F]">
        {title}
      </h2>

      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
        {message}
      </p>

      {action && <div className="mt-6 flex justify-center">{action}</div>}

      <div className="mt-6 font-mono text-[10px] uppercase tracking-[0.17em] text-slate-400">
        DevDNA Workspace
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
    <section className="rounded-xl border border-[#dbe9f8] bg-white px-6 py-12 text-center sm:px-10">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#dbe9f8] bg-[#F5FAFF] text-slate-500">
        <FileSearch size={22} strokeWidth={1.7} aria-hidden="true" />
      </div>

      <h2 className="mt-4 text-lg font-semibold text-[#08152F]">{title}</h2>

      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
        {message}
      </p>

      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </section>
  );
}

export function StatusNotice({ variant = "info", title, message }) {
  const isSuccess = variant === "success";
  const Icon = isSuccess ? CheckCircle2 : Info;

  return (
    <div
      role="status"
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
        isSuccess
          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
          : "border-[#dbe9f8] bg-[#F5FAFF] text-[#08152F]"
      }`}
    >
      <Icon
        size={17}
        className={`mt-0.5 shrink-0 ${isSuccess ? "text-emerald-600" : "text-[#2563EB]"}`}
        aria-hidden="true"
      />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {message && <p className="text-xs leading-5 text-slate-600">{message}</p>}
      </div>
    </div>
  );
}
