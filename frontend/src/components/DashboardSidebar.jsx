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
      {/* Desktop sidebar: flush with the left edge and fills the viewport below navbar. */}
      <aside
        className={`sticky top-[76px] z-20 hidden h-[calc(100svh-76px)] shrink-0 self-start flex-col overflow-hidden border-r border-[#20365b] bg-[#08152f] text-slate-200 shadow-[0_12px_34px_rgba(8,21,47,0.12)] transition-[width] duration-300 motion-reduce:transition-none lg:flex ${collapsed ? "w-[76px]" : "w-[264px]"
          }`}
      >
        <div
          className={`flex min-h-[76px] items-center border-b border-white/10 ${collapsed ? "justify-center px-2" : "justify-between px-5"
            }`}
        >
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#06bcd4]">
                Workspace
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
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
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-blue-100 transition-colors hover:border-[#06bcd4]/40 hover:bg-[#06bcd4]/10 hover:text-white ${FOCUS_RING}`}
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>

        <div className={`px-3 pt-5 ${collapsed ? "px-2" : ""}`}>
          {!collapsed && (
            <p className="mb-3 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-200/50">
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
                  className={`group relative flex w-full items-center rounded-xl text-left text-sm font-semibold transition-colors duration-200 ${collapsed ? "justify-center px-0 py-3.5" : "gap-3 px-3.5 py-3"
                    } ${active
                      ? "bg-[#102e5b] text-white"
                      : "text-blue-100/65 hover:bg-white/[0.06] hover:text-white"
                    } ${FOCUS_RING}`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-2 left-0 top-2 w-[3px] rounded-full bg-[#06bcd4]"
                    />
                  )}
                  <Icon
                    size={18}
                    aria-hidden="true"
                    className={`shrink-0 transition-colors duration-200 ${active
                        ? "text-[#06bcd4]"
                        : "text-blue-200/65 group-hover:text-[#06bcd4]"
                      }`}
                  />
                  {!collapsed && <span>{label}</span>}
                  {!collapsed && active && (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#06bcd4]" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto border-t border-white/10 p-3">
          <a
            href={githubTarget}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${profileLabel}'s GitHub profile`}
            title={collapsed ? `${profileLabel} on GitHub` : undefined}
            className={`group flex w-full items-center rounded-xl text-left transition-colors hover:bg-white/[0.06] ${collapsed ? "justify-center px-0 py-2.5" : "gap-3 px-2.5 py-2.5"
              } ${FOCUS_RING}`}
          >
            <ProfileAvatar
              src={avatarUrl}
              name={profileLabel}
              className="h-10 w-10 rounded-xl"
            />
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
                className="shrink-0 text-blue-200/45 transition-transform group-hover:translate-x-0.5 group-hover:text-[#06bcd4]"
              />
            )}
          </a>
        </div>
      </aside>

      {/* Mobile navigation */}
      <div className="w-full px-3 py-3 lg:hidden">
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
                  className={`inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2.5 text-[11px] font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-2 sm:px-2.5 sm:text-xs ${active
                      ? "bg-[#08152f] text-white"
                      : "text-slate-600 hover:bg-[#eff6ff] hover:text-blue-700"
                    }`}
                >
                  <Icon
                    size={15}
                    aria-hidden="true"
                    className={active ? "text-[#06bcd4]" : "text-blue-700"}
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
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#d9e5f2] bg-white p-1 shadow-sm transition-colors hover:border-blue-300 hover:bg-[#eff6ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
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
