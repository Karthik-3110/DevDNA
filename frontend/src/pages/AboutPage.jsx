import { useEffect, useRef, useState } from "react";
import {
  Activity, ArrowRight, BarChart3, FolderGit2, GitCompareArrows,
  MessageSquareText, Network, ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";
import SiteLayout from "../components/SiteLayout";
import BrandLogo from "../components/BrandLogo";

const features = [
  { icon: FolderGit2, title: "Repository explorer", text: "Browse folders, inspect source files and understand project structure." },
  { icon: Activity, title: "Development activity", text: "Review commits, contributors and active days over time." },
  { icon: BarChart3, title: "Language insights", text: "See the programming languages used across public repositories." },
  { icon: Network, title: "Architecture & analysis", text: "Explore detected dependencies, project structure and technical findings." },
  { icon: MessageSquareText, title: "Repository chat", text: "Ask questions about a project and get answers grounded in its files." },
];

const technologies = ["React", "Tailwind CSS", "Node.js", "Express", "MongoDB", "GitHub REST API", "Google Gemini"];

const principles = [
  "Keep technical information easy to understand.",
  "Base insights on available GitHub and repository data.",
  "Make it simple to move from a profile to its code.",
];

function Reveal({ children, className = "", delay = "delay-0" }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) {
      setShown(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setShown(true);
      observer.disconnect();
    }, { threshold: 0.12 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`transition-all duration-700 ease-out motion-reduce:transition-none ${delay} ${shown ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100"
        } ${className}`}
    >
      {children}
    </div>
  );
}

function SectionHeading({ index, label, title }) {
  return (
    <>
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center border border-[#dbe9f8] bg-white font-mono text-[11px] text-blue-600">
          {index}
        </span>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.17em] text-blue-600">{label}</p>
      </div>
      <h2 className="mt-4 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">{title}</h2>
    </>
  );
}

export default function AboutPage() {
  /* cursor glow on the dark panel */
  const moveGlow = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - box.top}px`);
  };

  return (
    <SiteLayout>
      <div className="overflow-hidden bg-[#f5faff] text-[#09152f]">
        {/* Intro */}
        <section className="grid w-full grid-cols-1 border-b border-[#dbe9f8] lg:min-h-[480px] lg:grid-cols-[40%_60%]">
          <div onMouseMove={moveGlow} className="group relative flex flex-col justify-center overflow-hidden bg-[#08152f] px-6 py-14 text-white sm:px-10 lg:px-12">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(96,165,250,.07)_1px,transparent_1px),linear-gradient(90deg,rgba(96,165,250,.07)_1px,transparent_1px)] bg-[size:36px_36px]" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(320px_circle_at_var(--x,50%)_var(--y,50%),rgba(34,211,238,.12),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
            <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-16 h-64 w-64 animate-spin rounded-full border border-blue-400/15 [animation-duration:18s] motion-reduce:animate-none">
              <span className="absolute -top-1 left-1/2 h-2 w-2 rounded-full bg-blue-400" />
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute -right-14 top-[6.5rem] h-44 w-44 animate-spin rounded-full border border-cyan-400/15 [animation-direction:reverse] [animation-duration:28s] motion-reduce:animate-none">
              <span className="absolute -bottom-1 left-1/2 h-1.5 w-1.5 rounded-full bg-cyan-400" />
            </div>

            <Reveal className="relative z-10 max-w-lg">
              <div className="mb-8 flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center border border-[#263c64] bg-[#0c1b38] p-1.5">
                  <BrandLogo className="h-full w-full object-contain" />
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-cyan-400">About DevDNA</span>
              </div>
              <h1 className="text-3xl font-semibold leading-[1.08] tracking-[-0.04em] text-[#f5f8ff] sm:text-4xl lg:text-5xl">
                A clearer view of the work behind a{" "}
                <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">GitHub profile.</span>
              </h1>
            </Reveal>
          </div>

          <div className="flex flex-col justify-center bg-white px-6 py-12 sm:px-10 lg:px-14">
            <Reveal className="max-w-2xl" delay="delay-150">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.17em] text-blue-600">Overview</p>
              <p className="mt-4 text-lg leading-8 text-slate-600">
                DevDNA uses public GitHub information to help you explore developer
                profiles, understand their repositories and take a closer look at
                the code behind each project.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/" className="group relative inline-flex items-center gap-2 overflow-hidden bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-all duration-300 before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent before:transition-transform before:duration-700 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-blue-600/30 hover:before:translate-x-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 motion-reduce:transform-none">
                  Explore DevDNA
                  <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1" />
                </Link>
                <Link to="/compare" className="inline-flex items-center gap-2 border border-[#dbe9f8] bg-[#f5faff] px-5 py-3 text-sm font-semibold text-[#09152f] transition-all duration-300 hover:-translate-y-0.5 hover:border-blue-500 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 motion-reduce:transform-none">
                  Compare profiles <GitCompareArrows size={16} aria-hidden="true" />
                </Link>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Capabilities */}
        <section className="mx-auto max-w-[1500px] px-5 py-14 sm:px-8 lg:px-12 lg:py-20">
          <Reveal className="max-w-2xl">
            <SectionHeading index="01" label="What you can do" title="From profile details to project insight." />
            <p className="mt-2 text-sm leading-7 text-slate-600 sm:text-base">
              Start with a username, choose a repository and explore the information
              that helps explain how the project is built.
            </p>
          </Reveal>

          {/* 2 wide cards, then 3, so the grid has no empty slot */}
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            {features.map(({ icon: Icon, title, text }, i) => (
              <Reveal
                key={title}
                delay={["delay-0", "delay-100", "delay-150", "delay-200", "delay-300"][i]}
                className={i < 2 ? "lg:col-span-3" : i === 4 ? "sm:col-span-2 lg:col-span-2" : "lg:col-span-2"}
              >
                <article className="group relative h-full overflow-hidden border border-[#dbe9f8] bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:border-blue-300 hover:shadow-[0_18px_36px_-18px_rgba(37,99,235,.45)] motion-reduce:transform-none sm:p-7">
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-gradient-to-r from-blue-600 to-cyan-400 transition-transform duration-500 group-hover:scale-x-100" />
                  <div className="flex items-start justify-between">
                    <span className="flex h-11 w-11 items-center justify-center border border-[#dbe9f8] bg-[#f5faff] text-blue-600 transition-colors duration-300 group-hover:border-blue-600 group-hover:bg-blue-600 group-hover:text-white">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    <span aria-hidden="true" className="font-mono text-[10px] text-slate-400">{`0${i + 1}`}</span>
                  </div>
                  <h3 className="mt-5 text-base font-semibold text-[#09152f]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{text}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Stack and goals */}
        <section className="border-t border-[#dbe9f8] bg-white px-5 py-14 sm:px-8 lg:px-12 lg:py-20">
          <div className="mx-auto grid max-w-[1500px] gap-12 md:grid-cols-2">
            <Reveal>
              <SectionHeading index="02" label="Technology stack" title="What powers the project." />
              <p className="mt-3 text-sm leading-7 text-slate-600">
                DevDNA combines a web interface, server-side services, database
                storage and GitHub data, with Gemini used for AI-assisted features.
              </p>
              <ul className="mt-6 flex flex-wrap gap-2">
                {technologies.map((technology) => (
                  <li key={technology} className="border border-[#dbe9f8] bg-[#f5faff] px-3.5 py-2 font-mono text-xs font-medium text-[#09152f] transition-all duration-300 hover:-translate-y-0.5 hover:border-blue-500 hover:text-blue-700 motion-reduce:transform-none">
                    {technology}
                  </li>
                ))}
              </ul>
            </Reveal>

            <Reveal delay="delay-150">
              <SectionHeading index="03" label="Project goals" title="Simple to use. Useful to explore." />
              <ul className="mt-6 border-t border-[#dbe9f8]">
                {principles.map((principle) => (
                  <li key={principle} className="group flex gap-3 border-b border-[#dbe9f8] py-4 text-sm leading-6 text-slate-700 transition-all duration-300 hover:bg-blue-50/60 hover:pl-3">
                    <ShieldCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-600 transition-transform duration-300 group-hover:scale-110" />
                    {principle}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </section>
      </div>
    </SiteLayout>
  );
}