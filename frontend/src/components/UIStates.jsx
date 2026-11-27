import { AlertCircle, Inbox, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

export function Skeleton({ className = "" }) {
  return <div className={`animate-pulse rounded-xl bg-slate-200/80 ${className}`} />;
}

export function SectionSkeleton({ cards = 3 }) {
  return <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: cards }, (_, index) => <Skeleton key={index} className="h-64" />)}</div>;
}

export function ErrorState({ title = "Something went wrong", message, onRetry }) {
  const retryMatch = String(message || "").match(/\[\[retryAt:([^\]]+)\]\]/);
  const retryAt = retryMatch ? new Date(retryMatch[1]).getTime() : 0;
  const visibleMessage = String(message || "").replace(/\s*\[\[retryAt:[^\]]+\]\]/, "");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!retryAt || retryAt <= Date.now()) return undefined; const timer = window.setInterval(() => setNow(Date.now()), 1_000); return () => window.clearInterval(timer); }, [retryAt]);
  const waiting = retryAt > now;
  return <div className="rounded-[24px] border border-red-100 bg-red-50/80 px-6 py-8 text-center shadow-sm"><AlertCircle className="mx-auto text-red-600" size={30} /><h2 className="mt-3 text-lg font-bold text-slate-900">{title}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">{visibleMessage}</p>{onRetry && <button type="button" onClick={onRetry} disabled={waiting} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"><RefreshCw size={15} /> {waiting ? "Retry unavailable yet" : "Try again"}</button>}</div>;
}

export function EmptyState({ title, message, action }) {
  return <div className="rounded-[24px] border border-dashed border-slate-300 bg-white/70 px-6 py-11 text-center"><Inbox className="mx-auto text-blue-700" size={32} /><h2 className="mt-3 text-lg font-bold text-slate-900">{title}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{message}</p>{action}</div>;
}
