import { Github, GitCompareArrows, ScanSearch, Info } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {Account} from "./Auth";
import {compareIntent} from "../lib/intent";
import BrandLogo from "./BrandLogo";

const LINKS = [
  { to: "/", label: "Profile", icon: ScanSearch },
  { to: "/compare", label: "Compare", icon: GitCompareArrows },
  { to: "/about", label: "About", icon: Info },
];

/* Each page may mount its own navbar, so play the entrance only once */
let hasEntered = false;


const BTN =
  "relative overflow-hidden transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-lg active:scale-95 disabled:hover:translate-y-0 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent before:transition-transform before:duration-700 hover:before:translate-x-full";

const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [hovered, setHovered] = useState(null);
  const [pill, setPill] = useState(null);
  const [mounted, setMounted] = useState(hasEntered);
  const { pathname } = useLocation();
  const navRef = useRef(null);
  const linkRefs = useRef({});
  const progressRef = useRef(null);
  const activeTo = LINKS.find(({ to }) =>
    to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`)
  )?.to;
  const target = hovered ?? activeTo;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      hasEntered = true;
      setMounted(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  /* sliding highlight: follows the pointer, then returns to the active page */
  useLayoutEffect(() => {
    const measure = () => {
      const el = linkRefs.current[target];
      setPill(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    Object.values(linkRefs.current).forEach((el) => el && observer.observe(el));
    if (navRef.current) observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [target]);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 10);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${max > 0 ? window.scrollY / max : 0})`;
      }
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [pathname]);

  useEffect(() => {
    const handleEscape = (e) => { if (e.key === "Escape") setMenuOpen(false); };
    const desktop = window.matchMedia("(min-width: 768px)");
    const handleDesktop = (e) => { if (e.matches) setMenuOpen(false); };
    window.addEventListener("keydown", handleEscape);
    desktop.addEventListener("change", handleDesktop);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      desktop.removeEventListener("change", handleDesktop);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menuOpen]);

  const handleBrandClick = () => {
    setMenuOpen(false);
    if (pathname === "/") {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
  };

  const drop = (delayClass) => ({
    className: `transition-all duration-700 ease-out ${delayClass} ${mounted ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"}`,
  });

  const focusStyle =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#08152f]";

  return (
    <header className="motion-reduce:[&_*]:!animate-none motion-reduce:[&_*]:!transition-none fixed inset-x-0 top-0 z-50 w-full bg-[#08152f]">

      <div
        onMouseMove={(e) => e.currentTarget.style.setProperty("--x", `${e.clientX}px`)}
        className={`group/bar relative isolate flex h-[76px] w-full items-center justify-between border-b border-[#233654] px-5 transition-shadow duration-500 sm:px-8 lg:px-[4%] ${scrolled ? "shadow-lg shadow-black/30" : ""}`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-500 group-hover/bar:opacity-100 bg-[radial-gradient(240px_circle_at_var(--x,50%)_100%,rgba(34,211,238,.16),transparent_70%)]"
        />
        <span aria-hidden="true" className="animate-pulse bg-gradient-to-r from-transparent via-cyan-400 to-transparent pointer-events-none absolute -bottom-px left-0 h-px w-full opacity-70" />
        {/* Brand */}
        <div {...drop("delay-0")}>
          <NavLink to="/" onClick={handleBrandClick} aria-label="DevDNA Home" className={`group flex shrink-0 items-center gap-3 ${focusStyle}`}>
            <div className="flex h-11 w-11 items-center justify-center border border-[#23436a] bg-[#0b1b39] p-2 transition-all duration-300 group-hover:border-cyan-400/60 group-hover:shadow-[0_0_18px_rgba(34,211,238,.35)]">
              <BrandLogo className="h-full w-full object-contain transition-transform duration-500 group-hover:rotate-12 group-hover:scale-110" />
            </div>
            <span className="text-xl font-bold tracking-tight text-white">
              Dev<span className="text-cyan-400 transition-colors duration-300 group-hover:text-cyan-200">DNA</span>
            </span>
          </NavLink>
        </div>

        {/* Desktop Navigation */}
        <nav
          ref={navRef}
          aria-label="Main navigation"
          onMouseLeave={() => setHovered(null)}
          className="absolute left-1/2 hidden h-full -translate-x-1/2 items-center gap-2 md:flex"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-1/2 -mt-6 h-12 border-b-2 border-cyan-400 bg-gradient-to-t from-cyan-400/20 to-[#11284a] shadow-[0_10px_24px_-8px_rgba(34,211,238,.6)] transition-all duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
            style={{
              width: pill?.width ?? 0,
              transform: `translateX(${pill?.left ?? 0}px)`,
              opacity: pill ? 1 : 0,
            }}
          />

          {LINKS.map(({ to, label, icon: Icon }, i) => (
            <div key={to} ref={(el) => { linkRefs.current[to] = el; }} onMouseEnter={() => {setHovered(to);if(to==="/compare")compareIntent()}}>
              <div {...drop(["delay-100", "delay-200", "delay-300"][i])}>
                <NavLink
                  to={to}
                  end={to === "/"}
                  onFocus={() => {setHovered(to);if(to==="/compare")compareIntent()}}
                  onBlur={() => setHovered(null)}
                  className={({ isActive }) =>
                    `group relative flex h-12 items-center gap-2.5 overflow-hidden px-4 text-sm font-medium transition-colors duration-300 ${focusStyle} ${isActive ? "text-white" : "text-slate-400 hover:text-white"}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        size={18}
                        strokeWidth={1.8}
                        className={`transition-all duration-300 group-hover:-translate-y-0.5 group-hover:scale-110 ${isActive ? "text-cyan-400" : "group-hover:text-cyan-300"}`}
                      />
                      <span>{label}</span>
                    </>
                  )}
                </NavLink>
              </div>
            </div>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2"><Account/>
        <div className="hidden border-l border-[#233654] pl-3 lg:block">
          <div {...drop("delay-500")}>
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit GitHub"
              className={`${BTN} group flex items-center gap-3 border border-transparent px-3 py-2.5 text-cyan-100 hover:border-cyan-400/50 hover:bg-[#10213e] hover:text-cyan-400 ${focusStyle}`}
            >
              <Github size={21} strokeWidth={1.8} className="transition-transform duration-500 group-hover:rotate-[360deg]" />
              <span className="font-mono text-[11px] tracking-wider">GITHUB</span>
            </a>
          </div>
        </div>

        {/* Mobile Menu Button: bars morph into a cross */}
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          className={`${BTN} flex h-10 w-10 items-center justify-center border border-[#263d60] text-cyan-300 hover:bg-[#14294b] md:hidden ${focusStyle}`}
        >
          <span aria-hidden="true" className="relative block h-4 w-5">
            <span className={`absolute left-0 h-0.5 w-5 bg-current transition-all duration-300 ${menuOpen ? "top-[7px] rotate-45" : "top-0"}`} />
            <span className={`absolute left-0 top-[7px] h-0.5 w-5 bg-current transition-all duration-200 ${menuOpen ? "scale-x-0 opacity-0" : ""}`} />
            <span className={`absolute left-0 h-0.5 w-5 bg-current transition-all duration-300 ${menuOpen ? "top-[7px] -rotate-45" : "top-[14px]"}`} />
          </span>
        </button>

        </div>
        {/* Scroll progress */}
        <span
          ref={progressRef}
          aria-hidden="true"
          className="absolute -bottom-px left-0 h-0.5 w-full origin-left [transform:scaleX(0)] bg-gradient-to-r from-blue-600 to-cyan-400"
        />
      </div>

      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
        className={`absolute left-0 top-full h-screen w-full bg-black/50 backdrop-blur-sm transition-all duration-500 md:hidden ${menuOpen ? "visible opacity-100" : "invisible opacity-0"}`}
      />

      {/* Mobile Navigation */}
      <div
        id="mobile-navigation"
        aria-hidden={!menuOpen}
        className={`absolute left-0 top-full grid w-full border-[#263d60] bg-[#08152f] shadow-xl transition-all duration-500 ease-[cubic-bezier(.16,1,.3,1)] md:hidden ${menuOpen ? "visible grid-rows-[1fr] border-b opacity-100" : "invisible grid-rows-[0fr] opacity-0"}`}
      >
        <div className="min-h-0 overflow-hidden">
          <nav className="flex flex-col gap-1 p-4">
            {LINKS.map(({ to, label, icon: Icon }, i) => (
              <div
                key={to}
                className={`transition-all duration-500 ${menuOpen ? `translate-x-0 opacity-100 ${["delay-100", "delay-150", "delay-200"][i]}` : "-translate-x-4 opacity-0"}`}
              >
                <NavLink
                  to={to}
                  end={to === "/"}
                  onClick={() => setMenuOpen(false)}
                  tabIndex={menuOpen ? 0 : -1}
                  className={({ isActive }) =>
                    `relative flex items-center gap-3 overflow-hidden border-l-2 px-4 py-3.5 text-sm font-medium transition-all duration-300 active:scale-[.98] ${isActive ? "border-cyan-400 bg-[#14294b] text-white" : "border-transparent text-slate-400 hover:bg-[#10213e] hover:pl-6 hover:text-white"}`
                  }
                >
                  <Icon size={19} className="text-cyan-400" />
                  {label}
                </NavLink>
              </div>
            ))}

            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={menuOpen ? 0 : -1}
              className={`${BTN} mt-2 flex items-center justify-center gap-3 border border-[#263d60] px-4 py-3.5 text-sm text-cyan-300 hover:border-cyan-400`}
            >
              <Github size={19} />
              Visit GitHub
            </a>
          </nav>
        </div>
      </div>
    </header>
  );
}