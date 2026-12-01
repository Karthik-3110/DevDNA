import {
  ArrowUpRight,
  Github,
  GitCompareArrows,
  Home,
  Info,
} from "lucide-react";
import { Link, NavLink } from "react-router-dom";
import BrandLogo from "./BrandLogo";

const footerLinks = [
  { label: "Home", to: "/", icon: Home },
  { label: "Compare", to: "/compare", icon: GitCompareArrows },
  { label: "About", to: "/about", icon: Info },
];

const linkClass =
  "group inline-flex w-fit items-center gap-2.5 text-sm text-slate-300 transition-all duration-200 hover:translate-x-1 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-4 focus-visible:ring-offset-[#08152f] motion-reduce:transition-none motion-reduce:hover:translate-x-0";

export default function Footer() {
  return (
    <footer className="relative isolate w-full overflow-hidden border-t border-white/10 bg-[#08152f] text-white">
      {/* Subtle ambient details */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-44 h-96 w-96 rounded-full bg-blue-600/15 blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-48 left-[28%] h-96 w-96 rounded-full bg-cyan-500/10 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent"
      />

      <div className="relative mx-auto max-w-[1500px] px-5 pb-7 pt-9 sm:px-8 sm:pt-11 lg:px-12 lg:pt-12">
        {/* Brand row */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-7">
          <Link
            to="/"
            aria-label="DevDNA home"
            className="group inline-flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-300/25 bg-white/[0.06] p-2 transition-all duration-300 group-hover:-rotate-3 group-hover:border-cyan-300/60 group-hover:bg-white/10">
              <BrandLogo className="h-full w-full object-contain" />
            </span>
            <span className="text-lg font-bold tracking-tight text-white">
              Dev<span className="text-cyan-400">DNA</span>
            </span>
          </Link>

          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500">
            Public profile intelligence
          </span>
        </div>

        {/* Main footer columns */}
        <div className="grid gap-10 py-9 sm:grid-cols-2 lg:grid-cols-[0.8fr_1fr_1.15fr] lg:gap-14 lg:py-10">
          {/* Navigation */}
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400">
              Navigate
            </p>
            <nav
              className="mt-6 flex flex-col items-start gap-4"
              aria-label="Footer navigation"
            >
              {footerLinks.map(({ label, to, icon: Icon }) => (
                <NavLink
                  key={label}
                  to={to}
                  end={to === "/"}
                  className={linkClass}
                >
                  <Icon
                    size={17}
                    className="text-blue-300/80 transition-colors group-hover:text-cyan-300"
                    aria-hidden="true"
                  />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Product information */}
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400">
              Explore DevDNA
            </p>
            <div className="mt-6 space-y-4 text-sm leading-6 text-slate-300">
              <p>Understand developer profiles.</p>
              <p>Browse repositories and source files.</p>
              <p>Explore languages and technical focus.</p>
            </div>
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-cyan-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            >
              <Github size={16} aria-hidden="true" />
              Explore on GitHub
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>

          {/* CTA panel */}
          <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.03] p-6 shadow-xl shadow-black/10 transition-all duration-300 hover:border-cyan-300/25 hover:bg-white/[0.07] sm:p-7">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400">
              Built for exploration
            </p>
            <h3 className="mt-4 max-w-md text-xl font-semibold leading-snug tracking-tight text-white sm:text-2xl">
              Go beyond the profile. Get closer to the code.
            </h3>
            <p className="mt-3 text-sm leading-6 text-slate-300">
              Start with a GitHub username and explore the projects behind it.
            </p>
            <Link
              to="/"
              className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-cyan-300 transition-all duration-200 hover:gap-3 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            >
              Explore DevDNA
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Bottom line */}
        <div className="flex flex-col gap-3 border-t border-white/10 pt-5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} DevDNA. All rights reserved.</p>
          <p className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
            Built for developers, by developers.
          </p>
        </div>
      </div>
    </footer>
  );
}
