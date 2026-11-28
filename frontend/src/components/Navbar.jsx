
import {
  Github,
  GitCompareArrows,
  Home,
  Info,
  LogIn,
  Menu,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import BrandLogo from "./BrandLogo";

const LINKS = [
  { to: "/", label: "Home", icon: Home },
  { to: "/compare", label: "Compare", icon: GitCompareArrows },
  { to: "/about", label: "About", icon: Info },
];

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1735]";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const navigate = useNavigate();
  const menuButtonRef = useRef(null);

  // Navbar shadow on scroll
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 16);
    };

    handleScroll();

    window.addEventListener("scroll", handleScroll, {
      passive: true,
    });

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // Escape key and responsive menu handling
  useEffect(() => {
    if (!menuOpen) return;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    const handleResize = () => {
      if (window.innerWidth >= 768) {
        setMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [menuOpen]);

  const handleLogin = () => {
    setMenuOpen(false);
    navigate("/login");
  };

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-4 sm:pt-4">
      {/* Skip navigation */}
      <a
        href="#main-content"
        className={`sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] rounded-lg bg-blue-400 px-4 py-2 font-semibold text-[#09152f] ${FOCUS_RING}`}
      >
        Skip to content
      </a>

      {/* Main navbar */}
      <div
        className={`relative mx-auto max-w-[1500px] overflow-hidden rounded-2xl border border-[#263a70] bg-gradient-to-b from-[#101f49] to-[#09152f] transition-shadow duration-300 motion-reduce:transition-none ${
          scrolled
            ? "shadow-[0_16px_40px_-12px_rgba(5,15,40,0.65)]"
            : "shadow-[0_10px_30px_-15px_rgba(5,15,40,0.5)]"
        }`}
      >
        {/* Top highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-300/30 to-transparent"
        />

        {/* Navbar content */}
        <div className="relative flex min-h-[76px] items-center gap-4 px-4 sm:px-6 lg:px-8">

          {/* Brand */}
          <NavLink
            to="/"
            aria-label="DevDNA home"
            className={`group flex shrink-0 items-center gap-3 rounded-xl ${FOCUS_RING}`}
          >
            <span className="relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-[#344a7e] bg-[#09152f] p-2 transition-all duration-300 group-hover:border-blue-400/60 group-hover:bg-[#172957]">
              <BrandLogo className="relative z-10 h-full w-full object-contain transition-transform duration-300 group-hover:scale-110 motion-reduce:transition-none" />
            </span>

            <span className="hidden items-baseline text-xl font-extrabold tracking-tight text-white sm:flex">
              Dev
              <span className="ml-0.5 font-mono text-blue-400 transition-colors duration-300 group-hover:text-blue-300">
                DNA
              </span>
            </span>
          </NavLink>

          {/* Desktop navigation */}
          <nav
            aria-label="Primary navigation"
            className="ml-4 hidden h-12 items-center gap-2 md:flex lg:ml-8 lg:gap-3"
          >
            {LINKS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) =>
                  `group/navlink flex h-11 items-center gap-2.5 rounded-xl px-4 text-sm font-semibold transition-all duration-200 motion-reduce:transition-none ${FOCUS_RING} ${
                    isActive
                      ? "bg-[#1b2d60] text-white shadow-sm shadow-blue-950/20"
                      : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      size={18}
                      strokeWidth={isActive ? 2.3 : 1.8}
                      aria-hidden="true"
                      className={`transition-all duration-200 group-hover/navlink:scale-110 motion-reduce:transition-none ${
                        isActive
                          ? "text-blue-400"
                          : "text-slate-400 group-hover/navlink:text-blue-300"
                      }`}
                    />

                    <span>{label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          {/* Right actions */}
          <div className="ml-auto flex shrink-0 items-center gap-2">

            {/* GitHub */}
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit GitHub"
              className={`hidden h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-blue-200 transition-all duration-200 hover:border-blue-400/40 hover:bg-blue-500/10 hover:text-white active:scale-95 motion-reduce:transition-none md:flex ${FOCUS_RING}`}
            >
              <Github size={19} />
            </a>

            {/* Login */}
            <button
              type="button"
              onClick={handleLogin}
              className={`hidden h-11 items-center gap-2 rounded-xl border border-blue-400/25 bg-blue-500/10 px-4 text-sm font-semibold text-blue-100 transition-all duration-200 hover:border-blue-400/50 hover:bg-blue-500/20 hover:text-white active:scale-95 motion-reduce:transition-none md:flex ${FOCUS_RING}`}
            >
              <LogIn size={17} />
              Login
            </button>

            {/* Mobile menu button */}
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              className={`flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-blue-200 transition-all duration-200 hover:border-blue-400/40 hover:bg-blue-500/10 hover:text-white active:scale-95 motion-reduce:transition-none md:hidden ${FOCUS_RING}`}
            >
              {menuOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        <div
          id="mobile-menu"
          aria-hidden={!menuOpen}
          className={`border-t border-white/10 transition-[max-height,opacity] duration-300 ease-out motion-reduce:transition-none md:hidden ${
            menuOpen
              ? "max-h-[calc(100dvh-5.5rem)] overflow-x-hidden overflow-y-auto opacity-100 sm:max-h-[calc(100dvh-5.75rem)]"
              : "pointer-events-none max-h-0 overflow-hidden border-t-transparent opacity-0"
          }`}
        >
          <div className="space-y-5 px-4 py-5 sm:px-6">

            {/* Mobile links */}
            <nav
              className="flex flex-col gap-1"
              aria-label="Mobile navigation"
            >
              {LINKS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  onClick={() => setMenuOpen(false)}
                  tabIndex={menuOpen ? 0 : -1}
                  className={({ isActive }) =>
                    `group/mobile flex items-center gap-3 rounded-xl px-4 py-3.5 text-sm font-semibold transition-all duration-200 ${
                      isActive
                        ? "bg-[#1b2d60] text-white"
                        : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
                    } ${FOCUS_RING}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        size={18}
                        aria-hidden="true"
                        className={`transition-colors duration-200 ${
                          isActive
                            ? "text-blue-400"
                            : "text-slate-400 group-hover/mobile:text-blue-300"
                        }`}
                      />

                      <span>{label}</span>

                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="ml-auto h-1.5 w-1.5 rounded-full bg-blue-400"
                        />
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>

            {/* Mobile actions */}
            <div className="flex gap-2 border-t border-white/10 pt-4">
              <a
                href="https://github.com"
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={menuOpen ? 0 : -1}
                className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-blue-200 transition-colors duration-200 hover:border-blue-400/40 hover:bg-blue-500/10 hover:text-white ${FOCUS_RING}`}
              >
                <Github size={17} />
                GitHub
              </a>

              <button
                type="button"
                tabIndex={menuOpen ? 0 : -1}
                onClick={handleLogin}
                className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-blue-400/25 bg-blue-500/10 px-4 py-3 text-sm font-semibold text-blue-100 transition-colors duration-200 hover:border-blue-400/50 hover:bg-blue-500/20 hover:text-white ${FOCUS_RING}`}
              >
                <LogIn size={17} />
                Login
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
