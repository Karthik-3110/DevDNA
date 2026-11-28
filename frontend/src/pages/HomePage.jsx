
import {
  ArrowRight,
  BarChart3,
  Code2,
  FolderGit2,
  GitBranch,
  GitCompareArrows,
  Github,
  Layers3,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import SiteLayout from "../components/SiteLayout";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2";

const LANGUAGES = [
  { name: "JavaScript", value: "46%", width: "w-[46%]", color: "bg-blue-600" },
  { name: "TypeScript", value: "27%", width: "w-[27%]", color: "bg-indigo-500" },
  { name: "Python", value: "18%", width: "w-[18%]", color: "bg-sky-400" },
  { name: "Other", value: "9%", width: "w-[9%]", color: "bg-slate-400" },
];

const STATS = [
  { value: "08", label: "Repositories", icon: FolderGit2 },
  { value: "JS", label: "Top language", icon: Code2 },
  { value: "FS", label: "Profile type", icon: Layers3 },
];

const STEPS = [
  {
    number: "01",
    title: "Enter a username",
    description: "Choose a public GitHub profile to explore.",
    icon: Github,
  },
  {
    number: "02",
    title: "Review the profile",
    description: "Explore repositories, languages and activity.",
    icon: BarChart3,
  },
  {
    number: "03",
    title: "Explore the code",
    description: "Open repositories and inspect their source files.",
    icon: Code2,
  },
];

function SectionLabel({ children }) {
  return (
    <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700">
      <span className="h-1 w-7 rounded-full bg-gradient-to-r from-blue-600 to-indigo-500" />
      {children}
    </div>
  );
}

function LanguageRow({ name, value, width, color }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-xs">
        <span className="font-medium text-slate-600">{name}</span>
        <span className="font-semibold text-slate-800">{value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${width} ${color} transition-all duration-700`}
        />
      </div>
    </div>
  );
}

function SampleDashboard() {
  return (
    <div className="group relative mx-auto w-full max-w-2xl">
      {/* Ambient background */}
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-blue-400/20 via-indigo-300/20 to-sky-300/20 blur-3xl transition-all duration-700 group-hover:scale-110" />

      <div className="absolute -right-4 top-12 -z-10 h-32 w-32 rounded-full bg-indigo-300/30 blur-3xl transition-transform duration-700 group-hover:translate-x-4" />

      {/* Back panels */}
      <div className="absolute inset-3 -z-10 rotate-3 rounded-3xl border border-blue-200/60 bg-gradient-to-br from-blue-100 to-indigo-100 transition-transform duration-700 group-hover:rotate-1" />

      <div className="absolute inset-1 -z-10 -rotate-2 rounded-3xl bg-gradient-to-br from-indigo-100 to-blue-50 transition-transform duration-700 group-hover:-rotate-1" />

      {/* Dashboard */}
      <div className="overflow-hidden rounded-2xl border border-white/80 bg-white shadow-2xl shadow-blue-950/15 transition-all duration-500 group-hover:-translate-y-2 group-hover:shadow-blue-900/20 motion-reduce:transition-none sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-slate-50 to-blue-50/60 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <span className="ml-2 font-mono text-[10px] font-semibold text-slate-500 sm:text-xs">
              devdna / profile
            </span>
          </div>

          <span className="rounded-full border border-blue-100 bg-white px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-blue-700">
            Sample profile
          </span>
        </div>

        <div className="p-4 sm:p-6">
          {/* Profile */}
          <div className="flex items-center gap-3">
            <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-blue-700 text-white shadow-lg shadow-blue-900/20 transition-transform duration-300 group-hover:rotate-3">
              <Github size={25} />
              <span className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-400" />
            </div>

            <div className="min-w-0">
              <h3 className="font-bold text-slate-900">octocat</h3>
              <p className="text-xs text-slate-500">
                Example GitHub profile
              </p>
            </div>

            <div className="ml-auto hidden rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 sm:block">
              <p className="text-[9px] font-bold uppercase tracking-wider text-blue-600">
                Developer type
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-800">
                Full Stack
              </p>
            </div>
          </div>

          {/* Statistics */}
          <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
            {STATS.map(({ value, label, icon: Icon }) => (
              <div
                key={label}
                className="group/stat rounded-xl border border-slate-100 bg-gradient-to-br from-white to-slate-50 p-3 transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-md sm:rounded-2xl sm:p-4"
              >
                <Icon size={16} className="mb-3 text-blue-600" />
                <p className="text-lg font-extrabold tracking-tight text-slate-900">
                  {value}
                </p>
                <p className="mt-1 text-[9px] font-medium text-slate-500 sm:text-[10px]">
                  {label}
                </p>
              </div>
            ))}
          </div>

          {/* Analytics */}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm transition-shadow duration-300 hover:shadow-md">
              <div className="mb-5 flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  Languages
                </h4>
                <BarChart3 size={17} className="text-blue-600" />
              </div>

              <div className="space-y-3">
                {LANGUAGES.map((language) => (
                  <LanguageRow key={language.name} {...language} />
                ))}
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 via-indigo-50 to-white p-4">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-white p-2 text-blue-700 shadow-sm">
                  <Sparkles size={16} />
                </div>
                <h4 className="text-sm font-bold text-slate-900">
                  Technical focus
                </h4>
              </div>

              <p className="mt-4 text-sm font-medium leading-6 text-slate-700">
                A look at the technologies and development areas found across
                public repositories.
              </p>

              <div className="mt-5 flex flex-wrap gap-2">
                {["Frontend", "Backend", "JavaScript", "APIs"].map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-blue-100 bg-white/90 px-3 py-1.5 text-[10px] font-semibold text-blue-700 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-400 hover:bg-blue-600 hover:text-white"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-5 py-3">
          <span className="text-[10px] text-slate-400">
            Illustrative interface · Example values
          </span>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-emerald-600">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" />
            Profile overview
          </span>
        </div>
      </div>

      {/* Floating detail */}
      <div className="absolute -bottom-5 -left-4 hidden items-center gap-3 rounded-2xl border border-white bg-white/95 px-4 py-3 shadow-xl shadow-slate-900/10 transition-transform duration-500 group-hover:-translate-y-2 sm:flex">
        <div className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 p-2.5 text-white">
          <TrendingUp size={18} />
        </div>
        <div>
          <p className="text-[10px] font-semibold text-slate-400">
            Repository insights
          </p>
          <p className="text-xs font-bold text-slate-800">
            Explore the code
          </p>
        </div>
      </div>
    </div>
  );
}

function RepositoryPreview() {
  const files = [
    { name: "routes", type: "folder" },
    { name: "controllers", type: "folder" },
    { name: "services", type: "folder" },
    { name: "User.js", type: "file" },
    { name: "package.json", type: "file" },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-slate-700 bg-[#101a32] shadow-xl transition-transform duration-500 group-hover:scale-[1.02]">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
        <FolderGit2 size={16} className="text-blue-400" />
        <span className="font-mono text-xs font-semibold text-white">
          my-project
        </span>
        <span className="ml-auto text-[10px] text-slate-400">main</span>
      </div>

      <div className="grid grid-cols-2">
        <div className="min-w-0 space-y-3 border-r border-white/10 p-4">
          {files.map((file) => (
            <div
              key={file.name}
              className="flex min-w-0 items-center gap-2 text-[11px] text-slate-300"
            >
              {file.type === "folder" ? (
                <FolderGit2 size={14} className="shrink-0 text-blue-400" />
              ) : (
                <Code2 size={14} className="shrink-0 text-slate-400" />
              )}
              <span className="truncate">{file.name}</span>
            </div>
          ))}
        </div>

        <div className="min-w-0 overflow-hidden p-4 font-mono text-[10px] leading-6 text-blue-100">
          <p>
            <span className="text-blue-400">export async function</span>
          </p>
          <p>getProfile(user) {"{"}</p>
          <p className="pl-3 text-slate-400">// Fetch profile</p>
          <p className="pl-3">return profile;</p>
          <p>{"}"}</p>
        </div>
      </div>
    </div>
  );
}

function FeatureCard({
  icon: Icon,
  eyebrow,
  title,
  description,
  variant = "light",
  children,
}) {
  const dark = variant === "dark";

  return (
    <article
      className={`group relative flex h-full min-w-0 flex-col overflow-hidden rounded-3xl border p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-7 ${
        dark
          ? "border-blue-900 bg-gradient-to-br from-[#0b1537] via-[#142a65] to-blue-800 text-white hover:shadow-blue-950/20"
          : "border-slate-200 bg-white text-slate-900 hover:border-blue-200 hover:shadow-blue-900/10"
      }`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full blur-3xl transition-transform duration-700 group-hover:scale-150 ${
          dark ? "bg-blue-400/15" : "bg-blue-400/10"
        }`}
      />

      <div className="relative flex h-full flex-col">
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-2xl transition-all duration-300 group-hover:rotate-6 group-hover:scale-110 ${
            dark
              ? "bg-white/10 text-blue-200"
              : "bg-gradient-to-br from-blue-50 to-indigo-100 text-blue-700"
          }`}
        >
          <Icon size={22} />
        </div>

        <p
          className={`mt-6 text-[10px] font-bold uppercase tracking-[0.18em] ${
            dark ? "text-blue-200" : "text-blue-700"
          }`}
        >
          {eyebrow}
        </p>

        <h3 className="mt-2 text-xl font-bold tracking-tight">
          {title}
        </h3>

        <p
          className={`mt-3 text-sm leading-6 ${
            dark ? "text-blue-100/75" : "text-slate-600"
          }`}
        >
          {description}
        </p>

        {children && <div className="mt-6">{children}</div>}
      </div>
    </article>
  );
}

export default function HomePage() {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const navigate = useNavigate();

  function handleSubmit(event) {
    event.preventDefault();

    const value = username.trim();

    if (!value) {
      setError("Enter a GitHub username.");
      return;
    }

    setError("");
    setIsSubmitting(true);
    navigate(`/dashboard?user=${encodeURIComponent(value)}`);
  }

  return (
    <SiteLayout>
      <main id="main-content" className="overflow-hidden bg-[#f7f8fc]">
        {/* HERO */}
        <section className="relative isolate overflow-hidden border-b border-blue-100 bg-gradient-to-br from-white via-[#f4f7ff] to-[#eaf0ff]">
          <div className="pointer-events-none absolute -left-40 top-10 -z-10 h-96 w-96 rounded-full bg-blue-300/20 blur-[100px]" />
          <div className="pointer-events-none absolute -right-40 bottom-0 -z-10 h-[500px] w-[500px] rounded-full bg-indigo-300/20 blur-[110px]" />
          <div className="pointer-events-none absolute right-1/3 top-0 -z-10 h-64 w-64 rounded-full bg-sky-200/20 blur-[90px]" />

          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-2 lg:gap-12 lg:px-10 lg:py-8">
            <div className="relative z-10 max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200/70 bg-white/80 px-4 py-2 text-[10px] font-bold uppercase tracking-[0.17em] text-blue-800 shadow-sm shadow-blue-900/5 backdrop-blur transition-all duration-300 hover:-translate-y-1 hover:border-blue-400 hover:shadow-lg">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-50 motion-reduce:animate-none" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-600" />
                </span>
                GitHub profile explorer
              </div>

              <h1 className="mt-8 text-4xl font-extrabold leading-[1.04] tracking-[-0.055em] text-[#0b1537] sm:text-6xl sm:tracking-[-0.065em] lg:text-[68px]">
                Understand the work behind a{" "}
                <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-800 bg-clip-text text-transparent">
                  GitHub profile.
                </span>
              </h1>

              <p className="mt-7 max-w-lg text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
                Explore a developer's repositories, programming languages and
                technical work in one place. Start with a profile and follow
                the code behind it.
              </p>

              {/* Search */}
              <form
                id="homepage-search"
                onSubmit={handleSubmit}
                noValidate
                className="mt-9"
              >
                <label
                  htmlFor="homepage-username"
                  className="mb-3 block text-sm font-bold text-slate-800"
                >
                  Enter a GitHub username
                </label>

                <div className="group/form flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-[0_15px_45px_rgba(30,64,175,0.10)] backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:border-blue-300 hover:shadow-[0_20px_50px_rgba(30,64,175,0.16)] focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-100 sm:flex-row">
                  <div className="flex min-w-0 flex-1 items-center gap-3 px-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-100 to-blue-50 text-slate-700 transition-colors group-focus-within/form:text-blue-700">
                      <Github size={20} />
                    </div>

                    <input
                      id="homepage-username"
                      type="text"
                      value={username}
                      onChange={(event) => {
                        setUsername(event.target.value);
                        setError("");
                        setIsSubmitting(false);
                      }}
                      placeholder="Enter GitHub username"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? "username-error" : undefined}
                      className="min-w-0 flex-1 border-0 bg-transparent py-3 text-sm font-medium text-slate-900 outline-none ring-0 placeholder:font-normal placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0 focus-visible:ring-0"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className={`group/button inline-flex items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-[#10265d] via-blue-700 to-indigo-700 px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/20 transition-all duration-300 hover:from-blue-700 hover:via-indigo-700 hover:to-blue-800 hover:shadow-xl hover:shadow-blue-900/25 active:scale-[0.97] disabled:cursor-wait disabled:opacity-70 motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`}
                  >
                    {isSubmitting ? "Opening..." : "Analyze profile"}
                    <ArrowRight
                      size={17}
                      className="transition-transform duration-300 group-hover/button:translate-x-1"
                    />
                  </button>
                </div>

                {error ? (
                  <p
                    id="username-error"
                    role="alert"
                    className="mt-3 text-sm font-medium text-red-600"
                  >
                    {error}
                  </p>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">
                    New to DevDNA? Try{" "}
                    <button
                      type="button"
                      onClick={() => setUsername("octocat")}
                      className={`font-bold text-blue-700 underline decoration-blue-200 underline-offset-4 transition-colors hover:text-indigo-700 ${FOCUS_RING}`}
                    >
                      octocat
                    </button>
                    .
                  </p>
                )}
              </form>

              <div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 border-t border-slate-200/80 pt-6 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck size={16} className="text-blue-700" />
                  Public GitHub information
                </span>
                <span className="inline-flex items-center gap-2">
                  <Code2 size={16} className="text-blue-700" />
                  Explore real repositories
                </span>
              </div>
            </div>

            <div className="relative lg:pl-3">
              <SampleDashboard />
            </div>
          </div>

          <div className="h-1 w-full bg-gradient-to-r from-transparent via-blue-500/60 to-transparent" />
        </section>

        {/* FEATURES */}
        <section className="relative mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-28">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <SectionLabel>What you can explore</SectionLabel>
              <h2 className="mt-5 max-w-lg text-4xl font-extrabold leading-tight tracking-[-0.05em] text-[#0b1537] sm:text-5xl">
                From a profile to the code behind it.
              </h2>
            </div>

            <p className="max-w-md text-sm leading-7 text-slate-600 sm:text-base">
              Explore the person, their projects, the technologies they use and
              the code that brings those projects together.
            </p>
          </div>

          {/* FIXED RESPONSIVE FEATURE GRID */}
          <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {/* Repository Explorer: 7 columns */}
            <article className="group relative min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-white to-blue-50/70 p-6 shadow-sm transition-all duration-500 hover:-translate-y-1 hover:border-blue-200 hover:shadow-2xl hover:shadow-blue-900/10 motion-reduce:transition-none motion-reduce:hover:translate-y-0 lg:col-span-7 sm:p-8">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl transition-transform duration-700 group-hover:scale-150"
              />

              <div className="relative">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 p-3 text-white shadow-lg shadow-blue-600/20 transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110">
                    <FolderGit2 size={22} />
                  </div>

                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
                    Repository explorer
                  </p>
                </div>

                <h3 className="mt-6 max-w-lg text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                  Go beyond repository names. Explore the actual code.
                </h3>

                <p className="mt-3 max-w-lg text-sm leading-7 text-slate-600">
                  Browse folders, inspect files and understand how a project
                  is organized.
                </p>

                <div className="mt-8">
                  <RepositoryPreview />
                </div>
              </div>
            </article>

            {/* RIGHT COLUMN: 5 columns, two properly sized cards */}
            <div className="grid min-w-0 gap-5 lg:col-span-5 lg:grid-rows-2">
              <FeatureCard
                icon={BarChart3}
                eyebrow="Language analysis"
                title="See which technologies lead the work."
                description="Review the programming languages found across public repositories."
              >
                <div className="space-y-4">
                  {LANGUAGES.slice(0, 3).map((language) => (
                    <LanguageRow key={language.name} {...language} />
                  ))}
                </div>
              </FeatureCard>

              <FeatureCard
                icon={Layers3}
                eyebrow="Engineering DNA"
                title="Understand the developer's technical focus."
                description="Explore a high-level classification based on available repository and language information."
                variant="dark"
              >
                <div className="flex flex-wrap gap-2">
                  {["Frontend", "Backend", "Systems", "Full Stack"].map(
                    (item) => (
                      <span
                        key={item}
                        className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-semibold text-blue-100 transition-colors duration-200 hover:bg-white/20"
                      >
                        {item}
                      </span>
                    )
                  )}
                </div>
              </FeatureCard>
            </div>

            {/* Profile Comparison: full width */}
            <article className="group relative min-w-0 overflow-hidden rounded-3xl border border-indigo-100 bg-gradient-to-br from-blue-50 via-white to-indigo-100 p-6 transition-all duration-500 hover:-translate-y-1 hover:border-blue-300 hover:shadow-2xl hover:shadow-indigo-900/10 motion-reduce:transition-none motion-reduce:hover:translate-y-0 lg:col-span-12 sm:p-8">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -top-20 h-56 w-56 rounded-full bg-indigo-200/40 blur-3xl transition-transform duration-700 group-hover:scale-150"
              />

              <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center sm:gap-8">
                <div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-blue-700 shadow-sm transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110">
                    <GitCompareArrows size={22} />
                  </div>

                  <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">
                    Profile comparison
                  </p>

                  <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                    Two developers. One clear comparison.
                  </h3>

                  <p className="mt-3 max-w-xl text-sm leading-7 text-slate-600">
                    Compare public profile details, programming languages,
                    repositories and technical focus side by side.
                  </p>
                </div>

                <Link
                  to="/compare"
                  className={`inline-flex w-fit shrink-0 items-center gap-3 rounded-xl bg-gradient-to-r from-[#10265d] to-blue-700 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/15 transition-all duration-300 hover:gap-5 hover:shadow-xl hover:shadow-blue-900/20 ${FOCUS_RING}`}
                >
                  Compare profiles
                  <ArrowRight size={17} />
                </Link>
              </div>
            </article>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section className="relative overflow-hidden border-y border-blue-100 bg-gradient-to-br from-[#f0f5ff] via-white to-[#edf1ff]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-40 top-0 h-96 w-96 rounded-full bg-blue-200/30 blur-[100px]"
          />

          <div className="relative mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:items-center lg:gap-20 lg:px-10 lg:py-24">
            <div>
              <SectionLabel>Getting started</SectionLabel>

              <h2 className="mt-5 max-w-lg text-4xl font-extrabold leading-tight tracking-[-0.05em] text-[#0b1537] sm:text-5xl">
                A simple way to explore someone's work.
              </h2>

              <p className="mt-5 max-w-lg text-base leading-7 text-slate-600">
                Start with a username. Explore the profile, then follow the
                repository trail to understand the actual projects.
              </p>

              <Link
                to="/about"
                className={`mt-7 inline-flex items-center gap-2 text-sm font-bold text-blue-700 transition-all duration-300 hover:gap-4 hover:text-indigo-700 ${FOCUS_RING}`}
              >
                Learn more about DevDNA
                <ArrowRight size={16} />
              </Link>
            </div>

            <div className="space-y-4">
              {STEPS.map(({ number, title, description, icon: Icon }) => (
                <article
                  key={number}
                  className="group flex items-center gap-4 rounded-2xl border border-white bg-white/90 p-5 shadow-sm transition-all duration-300 hover:-translate-x-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-900/5 motion-reduce:transition-none motion-reduce:hover:translate-x-0"
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-50 to-indigo-100 text-blue-700 transition-all duration-300 group-hover:scale-110 group-hover:from-blue-600 group-hover:to-indigo-600 group-hover:text-white">
                    <Icon size={21} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-bold text-blue-600">
                        {number}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {title}
                      </h3>
                    </div>

                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      {description}
                    </p>
                  </div>

                  <ArrowRight
                    size={17}
                    className="shrink-0 text-slate-300 transition-all duration-300 group-hover:translate-x-1 group-hover:text-blue-600"
                  />
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CALL TO ACTION */}
        <section className="bg-[#f7f8fc] px-5 py-16 sm:px-8 lg:px-10 lg:py-20">
          <div className="group relative mx-auto max-w-7xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#091540] via-[#173776] to-blue-800 px-6 py-12 shadow-2xl shadow-blue-950/15 sm:px-12 sm:py-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 -top-32 h-80 w-80 rounded-full bg-blue-400/20 blur-[80px] transition-transform duration-700 group-hover:scale-125"
            />

            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-40 left-1/3 h-72 w-72 rounded-full bg-indigo-400/20 blur-[80px]"
            />

            <div className="relative flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-blue-100">
                  <GitBranch size={13} />
                  Start exploring
                </div>

                <h2 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
                  Take a closer look at a GitHub profile.
                </h2>

                <p className="mt-4 max-w-xl text-sm leading-7 text-blue-100/75 sm:text-base">
                  Explore developer profiles, discover repositories and
                  understand the projects behind the code.
                </p>
              </div>

              <a
                href="#homepage-search"
                className={`group/cta inline-flex w-fit shrink-0 items-center gap-3 rounded-xl bg-white px-6 py-4 text-sm font-bold text-[#10265d] shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-blue-50 hover:shadow-xl active:scale-[0.97] motion-reduce:transition-none ${FOCUS_RING}`}
              >
                Analyze a profile
                <ArrowRight
                  size={18}
                  className="transition-transform duration-300 group-hover/cta:translate-x-1"
                />
              </a>
            </div>
          </div>
        </section>
      </main>
    </SiteLayout>
  );
}
