import {
  Activity,
  ArrowUpRight,
  Code2,
  FolderGit2,
  Github,
  Sparkles,
  Users,
} from "lucide-react";

const STATS = [
  { key: "repos", label: "Repositories", icon: FolderGit2 },
  { key: "followers", label: "Followers", icon: Users },
  { key: "following", label: "Following", icon: Users },
  { key: "topSkill", label: "Top Skill", icon: Code2 },
  { key: "engineeringDNA", label: "Developer Type", icon: Sparkles },
  { key: "activityScore", label: "Activity Score", icon: Activity },
];

export default function ProfileCard({ user }) {
  if (!user) return null;

  const username = user.username || user.login || "github-user";
  const displayName = user.name || username;
  const avatar = user.avatar || user.avatar_url || "https://github.com/octocat.png";
  const githubUrl = user.htmlUrl || user.html_url || `https://github.com/${encodeURIComponent(username)}`;
  const languages = Array.isArray(user.topLanguages) ? user.topLanguages : [];

  return (
    <article className="overflow-hidden rounded-xl border border-[#dbe9f8] bg-white transition-colors duration-200 hover:border-[#2563EB]">
      {/* Top navy editorial header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#08152F] px-5 py-5 text-white sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <img
            src={avatar}
            alt={`${displayName} avatar`}
            className="h-14 w-14 shrink-0 rounded-full border-2 border-[#06BCD4]/50 bg-white object-cover"
          />
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.17em] text-[#06BCD4]">
              Developer Profile
            </p>
            <h2 className="mt-0.5 truncate text-xl font-semibold tracking-tight text-white">
              {displayName}
            </h2>
            <p className="truncate font-mono text-xs text-blue-200/80">
              @{username}
            </p>
          </div>
        </div>

        <a
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c1b38] px-3.5 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#06BCD4] transition-colors hover:border-[#06BCD4] hover:bg-[#2563EB] hover:text-white"
        >
          <Github size={14} aria-hidden="true" />
          GitHub
          <ArrowUpRight size={13} aria-hidden="true" />
        </a>
      </div>

      {/* Bio */}
      {user.bio && (
        <div className="border-b border-[#dbe9f8] bg-[#F5FAFF]/60 px-5 py-3.5 sm:px-6">
          <p className="text-sm leading-6 text-slate-600">{user.bio}</p>
        </div>
      )}

      {/* Metrics grid */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#dbe9f8] sm:grid-cols-3">
        {STATS.map(({ key, label, icon: Icon }) => {
          const raw = user[key];
          const value =
            raw === null || raw === undefined || raw === ""
              ? "—"
              : typeof raw === "number"
              ? raw.toLocaleString()
              : String(raw);

          return (
            <div key={key} className="min-w-0 p-4 sm:p-5">
              <div className="flex items-center gap-2 text-[#2563EB]">
                <Icon size={14} aria-hidden="true" />
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-slate-500">
                  {label}
                </span>
              </div>
              <p className="mt-2 truncate text-lg font-semibold tracking-tight text-[#08152F]">
                {value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Top languages */}
      {languages.length > 0 && (
        <div className="border-t border-[#dbe9f8] px-5 py-4 sm:px-6">
          <p className="font-mono text-[10px] uppercase tracking-[0.17em] text-[#2563EB]">
            Top Languages
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {languages.slice(0, 6).map((lang, idx) => {
              const name = typeof lang === "string" ? lang : lang?.name || lang?.language;
              const pct = typeof lang === "object" ? lang?.percent ?? lang?.percentage : null;
              if (!name) return null;
              return (
                <span
                  key={`${name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#dbe9f8] bg-[#F5FAFF] px-2.5 py-1 font-mono text-[11px] font-medium text-[#08152F]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#06BCD4]" />
                  {name}
                  {pct !== null && pct !== undefined ? ` · ${pct}%` : ""}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}
