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

const ANIMATION_CSS = `
@keyframes ds-slide-in { from { opacity: 0; transform: translateX(-18px); } to { opacity: 1; transform: none; } }
@keyframes ds-fade-in { from { opacity: 0; transform: translateX(-8px); } to { opacity: 1; transform: none; } }
@keyframes ds-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes ds-pulse-ring { 0% { transform: scale(1); opacity: .7; } 100% { transform: scale(2.6); opacity: 0; } }
@keyframes ds-shimmer { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
@keyframes ds-glow { 0%, 100% { opacity: .35; } 50% { opacity: .75; } }
.ds-slide-in { animation: ds-slide-in .6s cubic-bezier(.22, 1, .36, 1) both; }
.ds-fade-in { animation: ds-fade-in .45s cubic-bezier(.22, 1, .36, 1) both; }
.ds-rise { animation: ds-rise .5s cubic-bezier(.22, 1, .36, 1) both; }
.ds-pulse-ring { animation: ds-pulse-ring 2s ease-out infinite; }
.ds-glow { animation: ds-glow 3.5s ease-in-out infinite; }
.ds-active::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(6,188,212,.14), transparent); animation: ds-shimmer 3.2s ease-in-out infinite; pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .ds-slide-in, .ds-fade-in, .ds-rise, .ds-pulse-ring, .ds-glow { animation: none !important; }
  .ds-active::after { animation: none !important; display: none; }
}
`;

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

  return (
    <>
      <style>{ANIMATION_CSS}</style>

      {/* Desktop sidebar: flush with the left edge and fills the viewport below navbar. */}
      <aside
        className={`ds-slide-in sticky top-[76px] z-20 hidden h-[calc(100svh-76px)] shrink-0 self-start flex-col overflow-hidden border-r border-[#20365b] bg-[#08152f] text-slate-200 shadow-[0_12px_34px_rgba(8,21,47,0.12)] transition-[width] duration-300 ease-out motion-reduce:transition-none lg:flex ${collapsed ? "w-[76px]" : "w-[264px]"
          }`}
      >
        {/* Soft ambient glow behind the nav */}
        <div
          aria-hidden="true"
          className="ds-glow pointer-events-none absolute -left-16 top-32 h-52 w-52 rounded-full bg-[#2563EB]/25 blur-3xl"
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
            <div className="ds-fade-in min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#06bcd4]">
                Workspace
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="ds-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <span className="truncate text-sm font-semibold text-white">
                  DevDNA
                </span>
              </div>
            </div>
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
            <p className="ds-fade-in mb-3 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-200/50">
              Navigation
            </p>
          )}

          <nav className="space-y-1.5" aria-label="Dashboard navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }, index) => {
              const active = activeSection === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? label : undefined}
                  style={{ animationDelay: `${150 + index * 70}ms` }}
                  className={`ds-rise group relative flex w-full items-center overflow-hidden rounded-xl text-left text-sm font-semibold transition-all duration-200 active:scale-[0.97] ${collapsed ? "justify-center px-0 py-3.5" : "gap-3 px-3.5 py-3"
                    } ${active
                      ? "ds-active bg-[#102e5b] text-white shadow-[0_6px_18px_rgba(6,188,212,0.08)]"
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
                  {!collapsed && <span className="ds-fade-in whitespace-nowrap">{label}</span>}
                  {!collapsed && active && (
                    <span className="relative ml-auto flex h-1.5 w-1.5">
                      <span className="ds-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#06bcd4]" />
                      <span className="relative h-1.5 w-1.5 rounded-full bg-[#06bcd4]" />
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="relative mt-auto border-t border-white/10 p-3">
          <a
            href={githubTarget}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${profileLabel}'s GitHub profile`}
            title={collapsed ? `${profileLabel} on GitHub` : undefined}
            style={{ animationDelay: "480ms" }}
            className={`ds-rise group flex w-full items-center rounded-xl text-left transition-all duration-200 hover:bg-white/[0.06] active:scale-[0.97] ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-2.5 py-2.5"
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
              <span className="ds-fade-in min-w-0 flex-1">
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
        </div>
      </aside>

      {/* Mobile navigation */}
      <div className="ds-rise w-full px-3 py-3 lg:hidden">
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