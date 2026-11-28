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

const NAV_BUTTON_BASE =
  "group flex w-full items-center rounded-xl text-left text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1734] motion-reduce:transition-none";

function ProfileAvatar({ src, name, className = "" }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-[#172957] text-blue-200 ${className}`}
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
  const githubTarget = githubUrl || (username ? `https://github.com/${encodeURIComponent(username)}` : "https://github.com");
  const profileLabel = displayName || username || "GitHub";

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={`sticky top-24 z-20 hidden h-[calc(100vh-7.5rem)] shrink-0 self-start flex-col overflow-hidden rounded-[24px] border border-white/10 bg-gradient-to-b from-[#101f49] via-[#0d1b40] to-[#09152f] text-slate-200 shadow-[0_20px_55px_rgba(8,20,49,0.18)] transition-[width] duration-300 motion-reduce:transition-none lg:flex ${
          collapsed ? "w-[84px]" : "w-[264px]"
        }`}
      >
        {/* Workspace heading */}
        <div
          className={`flex min-h-[76px] items-center border-b border-white/10 ${
            collapsed ? "justify-center px-3" : "justify-between px-5"
          }`}
        >
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-blue-300/70">
                Workspace
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.55)]" />
                <span className="truncate text-xs font-semibold text-white">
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-blue-200 transition-all duration-200 hover:border-blue-300/30 hover:bg-blue-400/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>

        {/* Main navigation */}
        <div className={`px-3 pt-5 ${collapsed ? "px-2" : ""}`}>
          {!collapsed && (
            <p className="mb-3 px-2 text-[10px] font-bold uppercase tracking-[0.2em] text-blue-300/60">
              Navigation
            </p>
          )}

          <nav className="space-y-1.5" aria-label="Dashboard navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeSection === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? label : undefined}
                  className={`${NAV_BUTTON_BASE} ${
                    collapsed ? "justify-center px-0 py-3.5" : "gap-3 px-3.5 py-3"
                  } ${
                    active
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_8px_22px_rgba(37,99,235,0.28)]"
                      : "text-blue-100/65 hover:bg-white/[0.07] hover:text-white"
                  }`}
                >
                  <Icon
                    size={18}
                    aria-hidden="true"
                    className={`shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                      active
                        ? "text-white"
                        : "text-blue-200/70 group-hover:text-blue-100"
                    }`}
                  />
                  {!collapsed && <span>{label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* GitHub profile shortcut with the user's avatar */}
        <div className="mt-auto border-t border-white/10 p-3">
          <a
            href={githubTarget}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${profileLabel}'s GitHub profile`}
            title={collapsed ? `${profileLabel} on GitHub` : undefined}
            className={`${NAV_BUTTON_BASE} ${
              collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-2.5 py-2.5"
            } text-blue-100/75 hover:bg-white/[0.07] hover:text-white`}
          >
            <ProfileAvatar
              src={avatarUrl}
              name={profileLabel}
              className={collapsed ? "h-10 w-10" : "h-10 w-10"}
            />
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-blue-100 transition-colors group-hover:text-white">
                  GitHub profile
                </span>
                <span className="mt-0.5 block truncate text-[11px] font-medium text-blue-200/55">
                  {username ? `@${username}` : "View profile"}
                </span>
              </span>
            )}
            {!collapsed && (
              <ChevronRight size={16} className="shrink-0 text-blue-200/55 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-white" />
            )}
          </a>
        </div>
      </aside>

      {/* Compact mobile navigation */}
      <div className="flex w-full items-center gap-2 lg:hidden">
        <nav
          className="grid min-w-0 flex-1 grid-cols-4 gap-1.5 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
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
                className={`inline-flex min-w-0 items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:px-3.5 ${
                  active
                    ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/20"
                    : "text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                }`}
              >
                <Icon size={15} aria-hidden="true" />
                  <span className="hidden sm:inline">{label}</span>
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
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:bg-blue-50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
        >
          <ProfileAvatar src={avatarUrl} name={profileLabel} className="h-full w-full rounded-lg" />
        </a>
      </div>
    </>
  );
}
