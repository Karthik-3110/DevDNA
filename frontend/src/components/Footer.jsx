
import { ArrowUpRight, Github, GitCompareArrows, Home, Info } from "lucide-react";
import { NavLink } from "react-router-dom";
import BrandLogo from "./BrandLogo";

const footerLinks = [
  { label: "Home", to: "/", icon: Home },
  { label: "Compare", to: "/compare", icon: GitCompareArrows },
  { label: "About", to: "/about", icon: Info },
];

const footerLinkClass =
  "group inline-flex w-fit items-center gap-2 text-sm font-medium text-blue-100/65 transition-all duration-300 hover:translate-x-1 hover:text-white motion-reduce:transition-none motion-reduce:hover:translate-x-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:ring-offset-4 focus-visible:ring-offset-[#0b1537]";

export default function Footer() {
  return (
    <footer className="relative isolate overflow-hidden border-t border-white/10 bg-gradient-to-br from-[#091540] via-[#10265d] to-[#173776] text-blue-100">

      {/* Background accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-40 -z-10 h-96 w-96 rounded-full bg-blue-500/20 blur-[100px]"
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-48 left-1/4 -z-10 h-96 w-96 rounded-full bg-indigo-500/20 blur-[110px]"
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-px bg-gradient-to-r from-transparent via-blue-300/50 to-transparent"
      />

      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 lg:px-10 lg:py-16">

        {/* Main footer */}
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.5fr_0.7fr_0.8fr] lg:gap-16">

          {/* Brand */}
          <div className="max-w-md">
            <NavLink
              to="/"
              aria-label="DevDNA home"
              className={`group inline-flex items-center gap-3 rounded-xl ${footerLinkClass}`}
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-300/25 bg-white/[0.07] p-2 shadow-lg shadow-black/10 transition-all duration-300 group-hover:rotate-3 group-hover:border-blue-300/60 group-hover:bg-white/15">
                <BrandLogo className="h-full w-full object-contain" />
              </span>

              <span className="text-xl font-extrabold tracking-tight text-white">
                Dev<span className="font-mono text-[#91aaff]">DNA</span>
              </span>
            </NavLink>

            <p className="mt-6 max-w-sm text-sm leading-7 text-blue-100/65">
              Explore GitHub profiles, discover repositories and understand
              the code and technologies behind a developer's work.
            </p>

            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-6 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-blue-100/80 transition-all duration-300 hover:-translate-y-0.5 hover:border-blue-300/40 hover:bg-white/10 hover:text-white hover:shadow-lg hover:shadow-blue-950/20"
            >
              <Github size={16} />
              Explore on GitHub
              <ArrowUpRight
                size={14}
                className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              />
            </a>
          </div>

          {/* Navigation */}
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-blue-300">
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
                  className={footerLinkClass}
                >
                  <Icon
                    size={16}
                    className="text-blue-300/70 transition-colors duration-300 group-hover:text-blue-200"
                  />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Product information */}
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-blue-300">
              Explore DevDNA
            </p>

            <div className="mt-6 space-y-4 text-sm text-blue-100/65">
              <p className="leading-6">
                Understand developer profiles.
              </p>
              <p className="leading-6">
                Browse repositories and source files.
              </p>
              <p className="leading-6">
                Explore languages and technical focus.
              </p>
            </div>
          </div>
        </div>

        {/* Bottom footer */}
        <div className="mt-14 flex flex-col gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">

          <p className="text-xs font-medium text-blue-100/45">
            © {new Date().getFullYear()} DevDNA. All rights reserved.
          </p>

          <div className="flex items-center gap-2 text-xs font-medium text-blue-100/60">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
            Built for developers, by developers.
          </div>

        </div>
      </div>
    </footer>
  );
}
