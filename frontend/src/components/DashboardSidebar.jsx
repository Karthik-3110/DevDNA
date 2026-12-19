import {
  Activity,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Github,
  LayoutDashboard,
  FolderGit2,
} from "lucide-react";
import { useEffect, useState } from "react";

const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "repositories", label: "Repositories", icon: FolderGit2 },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "languages", label: "Languages", icon: BarChart3 },
];

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06bcd4] focus-visible:ring-offset-2 focus-visible:ring-offset-[#08152f]";

function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return mounted;
}

// Transition-based entrance (Tailwind only). The delay is dropped once the
// entrance has played so it never slows later hover transitions.
function Enter({
  children,
  delay = 0,
  from = "translate-y-2",
  duration = "duration-500",
  as: Tag = "div",
  className = "",
}) {
  const mounted = useMounted();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!mounted) return undefined;
    const timer = window.setTimeout(() => setSettled(true), delay + 700);
    return () => window.clearTimeout(timer);
  }, [mounted, delay]);
  return (
    <Tag
      style={{ transitionDelay: mounted && !settled ? `${delay}ms` : "0ms" }}
      className={`transition-all ${duration} ease-out motion-reduce:transition-none ${mounted ? "translate-x-0 translate-y-0 opacity-100" : `${from} opacity-0`} ${className}`}
    >
      {children}
    </Tag>
  );
}

function ProfileAvatar({ src, name, className = "" }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-[#10265d] text-[#06bcd4] ${className}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={`${name || "GitHub user"} profile avatar`}
          onError={() => setFailed(true)}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      ) : (
        <Github size={19} aria-hidden="true" />
      )}
    </span>
  );
}

export default function DashboardSidebar({
  activeSection,
  onChange,
  githubUrl,
  avatarUrl,
  username,
  displayName,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const githubTarget =
    githubUrl ||
    (username
      ? `https://github.com/${encodeURIComponent(username)}`
      : "https://github.com");
  const profileLabel = displayName || username || "GitHub";
  const mounted = useMounted();

  return (
    <>
      {/* Desktop sidebar: flush with the left edge and fills the viewport below navbar. */}
      <aside
        className={`${mounted ? "translate-x-0 opacity-100" : "-translate-x-6 opacity-0"} sticky top-[76px] z-20 hidden h-[calc(100svh-76px)] shrink-0 self-start flex-col overflow-hidden border-r border-[#20365b] bg-[#08152f] text-slate-200 shadow-[0_12px_34px_rgba(8,21,47,0.12)] transition-all duration-500 ease-out motion-reduce:transition-none lg:flex ${collapsed ? "w-[76px]" : "w-[264px]"
          }`}
      >
        {/* Soft ambient glow behind the nav */}
        <div
          aria-hidden="true"
          className="animate-pulse [animation-duration:4s] pointer-events-none absolute -left-16 top-32 h-52 w-52 rounded-full bg-[#2563EB]/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-[#06bcd4]/40 to-transparent"
        />

        <div
          className={`relative flex min-h-[76px] items-center border-b border-white/10 ${collapsed ? "justify-center px-2" : "justify-between px-5"
            }`}
        >
          {!collapsed && (
            <Enter from="-translate-x-2" className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#06bcd4]">
                Workspace
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <span className="truncate text-sm font-semibold text-white">
                  DevDNA
                </span>
              </div>
            </Enter>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand dashboard sidebar" : "Collapse dashboard sidebar"}
            aria-expanded={!collapsed}
            className={`group flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-blue-100 transition-all duration-200 hover:border-[#06bcd4]/40 hover:bg-[#06bcd4]/10 hover:text-white active:scale-90 ${FOCUS_RING}`}
          >
            {collapsed ? (
              <ChevronRight size={17} className="transition-transform duration-200 group-hover:translate-x-0.5" />
            ) : (
              <ChevronLeft size={17} className="transition-transform duration-200 group-hover:-translate-x-0.5" />
            )}
          </button>
        </div>

        <div className={`relative px-3 pt-5 ${collapsed ? "px-2" : ""}`}>
          {!collapsed && (
            <p className="mb-3 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-200/50">
              Navigation
            </p>
          )}

          <nav className="space-y-1.5" aria-label="Dashboard navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }, index) => {
              const active = activeSection === id;

              return (
                <Enter key={id} delay={150 + index * 70} from="-translate-x-3">
                  <button
                    type="button"
                    onClick={() => onChange(id)}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? label : undefined}
                    className={`group relative flex w-full items-center overflow-hidden rounded-xl text-left text-sm font-semibold transition-all duration-200 active:scale-[0.97] ${collapsed ? "justify-center px-0 py-3.5" : "gap-3 px-3.5 py-3"
                      } ${active
                        ? "bg-[#102e5b] text-white shadow-[0_6px_18px_rgba(6,188,212,0.08)] after:pointer-events-none after:absolute after:inset-0 after:animate-pulse after:bg-gradient-to-r after:from-transparent after:via-[#06bcd4]/10 after:to-transparent"
                        : `text-blue-100/65 hover:bg-white/[0.06] hover:text-white ${collapsed ? "" : "hover:translate-x-1"}`
                      } ${FOCUS_RING}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-2 left-0 top-2 w-[3px] origin-center rounded-full bg-[#06bcd4] transition-transform duration-300 ease-out ${active ? "scale-y-100" : "scale-y-0 group-hover:scale-y-50"
                        }`}
                    />
                    <Icon
                      size={18}
                      aria-hidden="true"
                      className={`shrink-0 transition-all duration-300 ${active
                        ? "scale-110 text-[#06bcd4]"
                        : "text-blue-200/65 group-hover:scale-110 group-hover:-rotate-6 group-hover:text-[#06bcd4]"
                        }`}
                    />
                    {!collapsed && <span className="whitespace-nowrap">{label}</span>}
                    {!collapsed && active && (
                      <span className="relative ml-auto flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#06bcd4]" />
                        <span className="relative h-1.5 w-1.5 rounded-full bg-[#06bcd4]" />
                      </span>
                    )}
                  </button>
                </Enter>
              );
            })}
          </nav>
        </div>

        <div className="relative mt-auto border-t border-white/10 p-3">
          <Enter delay={480}>
            <a
              href={githubTarget}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${profileLabel}'s GitHub profile`}
              title={collapsed ? `${profileLabel} on GitHub` : undefined}
              className={`group flex w-full items-center rounded-xl text-left transition-all duration-200 hover:bg-white/[0.06] active:scale-[0.97] ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-2.5 py-2.5"
                } ${FOCUS_RING}`}
            >
              <span className="relative shrink-0">
                <span
                  aria-hidden="true"
                  className="absolute -inset-0.5 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#06bcd4] opacity-0 blur-[3px] transition-opacity duration-300 group-hover:opacity-80"
                />
                <ProfileAvatar
                  src={avatarUrl}
                  name={profileLabel}
                  className="relative h-10 w-10 rounded-xl transition-transform duration-300 group-hover:scale-105"
                />
              </span>
              {!collapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">
                    GitHub profile
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-blue-100/55">
                    {username ? `@${username}` : "View profile"}
                  </span>
                </span>
              )}
              {!collapsed && (
                <ChevronRight
                  size={16}
                  className="shrink-0 text-blue-200/45 transition-all duration-200 group-hover:translate-x-1 group-hover:text-[#06bcd4]"
                />
              )}
            </a>
          </Enter>
        </div>
      </aside>

      {/* Mobile navigation */}
      <div className={`w-full px-3 py-3 transition-all duration-700 ease-out lg:hidden ${mounted ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}>
        <div className="flex w-full items-center gap-2">
          <nav
            className="grid min-w-0 flex-1 grid-cols-4 gap-1 rounded-xl border border-[#d9e5f2] bg-white p-1.5 shadow-sm"
            aria-label="Dashboard navigation"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeSection === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  title={label}
                  className={`group inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2.5 text-[11px] font-semibold transition-all duration-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-2 sm:px-2.5 sm:text-xs ${active
                    ? "bg-[#08152f] text-white shadow-md shadow-blue-950/20"
                    : "text-slate-600 hover:bg-[#eff6ff] hover:text-blue-700"
                    }`}
                >
                  <Icon
                    size={15}
                    aria-hidden="true"
                    className={`transition-transform duration-300 ${active ? "scale-110 text-[#06bcd4]" : "text-blue-700 group-hover:scale-110"}`}
                  />
                  <span className="hidden truncate sm:inline">{label}</span>
                </button>
              );
            })}
          </nav>

          <a
            href={githubTarget}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${profileLabel}'s GitHub profile`}
            title={`${profileLabel} on GitHub`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#d9e5f2] bg-white p-1 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:bg-[#eff6ff] hover:shadow-md active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <ProfileAvatar
              src={avatarUrl}
              name={profileLabel}
              className="h-full w-full rounded-lg"
            />
          </a>
        </div>
      </div>
    </>
  );
}