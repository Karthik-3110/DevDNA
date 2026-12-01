import {
  Github,
  GitCompareArrows,
  ScanSearch,
  Info,
  Menu,
  X,
} from "lucide-react";

import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import BrandLogo from "./BrandLogo";

const LINKS = [
  { to: "/", label: "Profile", icon: ScanSearch },
  { to: "/compare", label: "Compare", icon: GitCompareArrows },
  { to: "/about", label: "About", icon: Info },
];

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 10);
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };

    window.addEventListener("keydown", handleEscape);

    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";

    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  const focusStyle =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#08152f]";

  return (
    <header className="fixed inset-x-0 top-0 z-50 w-full bg-[#08152f]">

      {/* Main Navbar */}
      <div
        className={`relative flex h-[76px] w-full items-center justify-between border-b border-[#233654] px-5 transition-shadow duration-300 sm:px-8 lg:px-[4%] ${scrolled ? "shadow-lg shadow-black/20" : ""
          }`}
      >
        {/* Brand */}
        <NavLink
          to="/"
          onClick={() => setMenuOpen(false)}
          aria-label="DevDNA Home"
          className={`group flex shrink-0 items-center gap-3 ${focusStyle}`}
        >
          <div className="flex h-11 w-11 items-center justify-center border border-[#23436a] bg-[#0b1b39] p-2 transition-colors duration-300 group-hover:border-cyan-400/60">
            <BrandLogo className="h-full w-full object-contain" />
          </div>

          <span className="text-xl font-bold tracking-tight text-white">
            Dev<span className="text-cyan-400">DNA</span>
          </span>
        </NavLink>

        {/* Desktop Navigation */}
        <nav
          aria-label="Main navigation"
          className="absolute left-1/2 hidden h-full -translate-x-1/2 items-center gap-2 md:flex"
        >
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `group relative flex h-12 items-center gap-2.5 px-4 text-sm font-medium transition-all duration-200 ${focusStyle} ${isActive
                  ? "bg-[#11284a] text-white"
                  : "text-slate-400 hover:bg-[#10213e] hover:text-white"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={18}
                    strokeWidth={1.8}
                    className={
                      isActive
                        ? "text-cyan-400"
                        : "text-slate-400 transition-colors group-hover:text-cyan-300"
                    }
                  />

                  <span>{label}</span>

                  {isActive && (
                    <span className="absolute bottom-0 left-0 h-[2px] w-full bg-cyan-400" />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* GitHub Action */}
        <a
          href="https://github.com"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Visit GitHub"
          className={`hidden items-center gap-3 border-l border-[#233654] pl-5 text-cyan-100 transition-colors hover:text-cyan-400 md:flex ${focusStyle}`}
        >
          <Github size={21} strokeWidth={1.8} />

          <span className="font-mono text-[11px] tracking-wider">
            GITHUB
          </span>
        </a>

        {/* Mobile Menu Button */}
        <button
          type="button"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          className={`flex h-10 w-10 items-center justify-center border border-[#263d60] text-cyan-300 transition-colors hover:bg-[#14294b] md:hidden ${focusStyle}`}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {/* Mobile Navigation */}
      <div
        id="mobile-navigation"
        aria-hidden={!menuOpen}
        className={`absolute left-0 top-full w-full overflow-hidden border-b border-[#263d60] bg-[#08152f] shadow-xl transition-all duration-300 md:hidden ${menuOpen
          ? "visible max-h-[400px] opacity-100"
          : "invisible max-h-0 opacity-0"
          }`}
      >
        <nav className="flex flex-col gap-1 p-4">
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={() => setMenuOpen(false)}
              tabIndex={menuOpen ? 0 : -1}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3.5 text-sm font-medium transition-colors ${isActive
                  ? "bg-[#14294b] text-white"
                  : "text-slate-400 hover:bg-[#10213e] hover:text-white"
                }`
              }
            >
              <Icon size={19} className="text-cyan-400" />
              {label}
            </NavLink>
          ))}

          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={menuOpen ? 0 : -1}
            className="mt-2 flex items-center gap-3 border-t border-[#263654] px-4 py-4 text-sm text-cyan-300"
          >
            <Github size={19} />
            Visit GitHub
          </a>
        </nav>
      </div>
    </header>
  );
}
