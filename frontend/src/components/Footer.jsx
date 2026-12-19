import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Github } from "lucide-react";
import { Link, NavLink } from "react-router-dom";
import BrandLogo from "./BrandLogo";

const footerLinks = [
  { label: "Home", to: "/" },
  { label: "Compare", to: "/compare" },
  { label: "About", to: "/about" },
];

const FEATURES = [
  "Developer profiles",
  "Repositories and source files",
  "Languages and technical focus",
];

const focusRing =
  "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-4 focus-visible:ring-offset-[#08152f]";

const heading = "font-mono text-[10px] uppercase tracking-[0.17em] text-blue-300";

/* A thin underline that draws in on hover */
const underline =
  "bg-gradient-to-r from-cyan-400 to-cyan-400 bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-0.5 transition-all duration-300 hover:bg-[length:100%_1px] hover:text-white motion-reduce:transition-none";

const reveal = (on) =>
  `transition-all duration-700 ease-out motion-reduce:transition-none ${on ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0"
  }`;

export default function Footer() {
  const ref = useRef(null);
  const svgRefs = useRef([]);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      svgRefs.current.forEach((svg) => svg?.pauseAnimations());
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setShown(true);
      observer.disconnect();
    }, { threshold: 0.1 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  /* soft glow that follows the cursor, as in the hero */
  const moveGlow = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - box.top}px`);
  };

  return (
    <footer
      ref={ref}
      onMouseMove={moveGlow}
      className="group/footer relative isolate w-full overflow-hidden bg-[#08152f] text-slate-400"
    >
      {/* slowly drifting grid */}
      <svg ref={(el) => { svgRefs.current[0] = el; }} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 h-full w-full">
        <defs>
          <pattern id="footer-grid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M36 0H0V36" fill="none" stroke="#60a5fa" strokeOpacity="0.07" />
            <animateTransform attributeName="patternTransform" type="translate" from="0 0" to="36 36" dur="12s" repeatCount="indefinite" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#footer-grid)" />
      </svg>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(320px_circle_at_var(--x,50%)_var(--y,50%),rgba(34,211,238,.1),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover/footer:opacity-100"
      />

      {/* orbit rings, matching the hero */}
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 -z-10 h-64 w-64 animate-spin rounded-full border border-blue-400/15 [animation-duration:18s] motion-reduce:animate-none">
        <span className="absolute -bottom-1 left-1/2 h-2 w-2 rounded-full bg-blue-400" />
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute -right-14 -top-14 -z-10 h-44 w-44 animate-spin rounded-full border border-cyan-400/15 [animation-direction:reverse] [animation-duration:28s] motion-reduce:animate-none">
        <span className="absolute -left-1 top-1/2 h-1.5 w-1.5 rounded-full bg-cyan-400" />
      </div>

      {/* light travelling along the top edge */}
      <svg ref={(el) => { svgRefs.current[1] = el; }} aria-hidden="true" className="block h-px w-full bg-white/10">
        <defs>
          <linearGradient id="footer-beam">
            <stop offset="0" stopColor="#22d3ee" stopOpacity="0" />
            <stop offset="0.5" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="-30%" width="30%" height="1" fill="url(#footer-beam)">
          <animate attributeName="x" from="-30%" to="100%" dur="6s" repeatCount="indefinite" />
        </rect>
      </svg>

      <div className="mx-auto max-w-[1500px] px-5 sm:px-8 lg:px-12">
        {/* Call to action */}
        <div className={`flex flex-col gap-6 border-b border-white/10 py-10 md:flex-row md:items-center md:justify-between ${reveal(shown)}`}>
          <div>
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center border border-[#263c64] font-mono text-[11px] text-cyan-400">04</span>
              <span className={heading}>Start exploring</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">
              Go beyond the profile. Get closer to the code.
            </h2>
            <p className="mt-2 text-sm leading-6">
              Start with a GitHub username and explore the projects behind it.
            </p>
          </div>
          <Link
            to="/"
            className={`group relative inline-flex w-fit shrink-0 items-center gap-2 overflow-hidden bg-blue-600 px-6 py-3.5 text-sm font-semibold text-white transition-all duration-300 before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent before:transition-transform before:duration-700 hover:-translate-y-0.5 hover:bg-cyan-400 hover:text-[#08152f] hover:before:translate-x-full motion-reduce:transform-none ${focusRing}`}
          >
            Explore DevDNA
            <ArrowUpRight size={16} aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-0.5 motion-reduce:transition-none" />
          </Link>
        </div>

        {/* Columns */}
        <div className={`grid gap-10 py-10 delay-150 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1.2fr] ${reveal(shown)}`}>
          <div className="sm:col-span-2 lg:col-span-1">
            <Link to="/" aria-label="DevDNA home" className={`inline-flex items-center gap-3 ${focusRing}`}>
              <span className="flex h-10 w-10 items-center justify-center border border-white/15 p-2">
                <BrandLogo className="h-full w-full object-contain" />
              </span>
              <span className="text-lg font-bold tracking-tight text-white">
                Dev<span className="text-cyan-400">DNA</span>
              </span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-6">
              Public profile intelligence for GitHub developers and their work.
            </p>
          </div>

          <nav aria-label="Footer navigation">
            <h3 className={heading}>Navigate</h3>
            <ul className="mt-4 space-y-3 text-sm">
              {footerLinks.map(({ label, to }) => (
                <li key={to}>
                  <NavLink to={to} end={to === "/"} className={`${underline} ${focusRing}`}>
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h3 className={heading}>Explore</h3>
            <ul className="mt-4 space-y-3 text-sm">
              {FEATURES.map((text) => (
                <li key={text} className="group flex items-center gap-3 transition-colors duration-300 hover:text-white">
                  <span aria-hidden="true" className="h-px w-3 bg-cyan-400/60 transition-all duration-300 group-hover:w-6" />
                  {text}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom line */}
        <div className="flex flex-col gap-4 border-t border-white/10 py-6 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} DevDNA. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-6">
            <span>Built for developers, by developers.</span>
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-2 transition-colors hover:text-white ${focusRing}`}
            >
              <Github size={16} aria-hidden="true" />
              GitHub
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}