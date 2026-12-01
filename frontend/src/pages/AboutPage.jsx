import {
  Activity,
  ArrowRight,
  BarChart3,
  FolderGit2,
  GitCompareArrows,
  MessageSquareText,
  Network,
  ShieldCheck,
} from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import SiteLayout from "../components/SiteLayout";
import BrandLogo from "../components/BrandLogo";

const features = [
  {
    icon: FolderGit2,
    title: "Repository explorer",
    text: "Browse folders, inspect source files and understand project structure.",
  },
  {
    icon: Activity,
    title: "Development activity",
    text: "Review commits, contributors and active days over time.",
  },
  {
    icon: BarChart3,
    title: "Language insights",
    text: "See the programming languages used across public repositories.",
  },
  {
    icon: Network,
    title: "Architecture & analysis",
    text: "Explore detected dependencies, project structure and technical findings.",
  },
  {
    icon: MessageSquareText,
    title: "Repository chat",
    text: "Ask questions about a project and get answers grounded in its files.",
  },
];

const technologies = [
  "React",
  "Tailwind CSS",
  "Node.js",
  "Express",
  "MongoDB",
  "GitHub REST API",
  "Google Gemini",
];

const principles = [
  "Keep technical information easy to understand.",
  "Base insights on available GitHub and repository data.",
  "Make it simple to move from a profile to its code.",
];

function Eyebrow({ children }) {
  return (
    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.17em] text-blue-600">
      {children}
    </p>
  );
}

export default function AboutPage() {
  useEffect(() => {
    const items = document.querySelectorAll("[data-reveal]");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion || !("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("is-visible"));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );

    items.forEach((item) => observer.observe(item));
    const fallbackTimer = window.setTimeout(() => {
      items.forEach((item) => item.classList.add("is-visible"));
    }, 350);

    return () => {
      window.clearTimeout(fallbackTimer);
      observer.disconnect();
    };
  }, []);

  return (
    <SiteLayout>
      <div className="about-page overflow-hidden bg-[#f5faff] text-[#09152f]">
        <style>{`
          .about-page .reveal { opacity: 0; transform: translateY(16px); transition: opacity .5s ease, transform .5s ease; }
          .about-page .reveal.is-visible { opacity: 1; transform: translateY(0); }
          @media (prefers-reduced-motion: reduce) {
            .about-page .reveal { opacity: 1; transform: none; transition: none; }
          }
        `}</style>

        {/* Intro split banner */}
        <section className="grid w-full grid-cols-1 border-b border-[#dbe9f8] lg:grid-cols-[40%_60%]">
          <div className="relative flex flex-col justify-center overflow-hidden bg-[#08152f] px-6 py-14 text-white sm:px-10 lg:px-12">
            <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-16 h-64 w-64 rounded-full border border-blue-400/10" />
            <div className="relative z-10 max-w-lg">
              <div className="mb-8 flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center border border-[#263c64] bg-[#0c1b38] p-1.5">
                  <BrandLogo className="h-full w-full object-contain" />
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.17em] text-[#06bcd4]">
                  About DevDNA
                </span>
              </div>
              <h1 className="text-3xl font-semibold leading-[1.08] tracking-[-0.04em] text-[#f5f8ff] sm:text-4xl lg:text-5xl">
                A clearer view of the work behind a{" "}
                <span className="text-[#06bcd4]">GitHub profile.</span>
              </h1>
            </div>
          </div>

          <div className="flex flex-col justify-center bg-white px-6 py-12 sm:px-10 lg:px-14">
            <div className="reveal max-w-2xl" data-reveal>
              <Eyebrow>Overview</Eyebrow>
              <p className="mt-4 text-base leading-8 text-slate-600">
                DevDNA uses public GitHub information to help you explore developer
                profiles, understand their repositories and take a closer look at
                the code behind each project.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#06bcd4] hover:text-[#08152f]"
                >
                  Explore DevDNA <ArrowRight size={16} />
                </Link>
                <Link
                  to="/compare"
                  className="inline-flex items-center gap-2 border border-[#dbe9f8] bg-[#f5faff] px-5 py-3 text-sm font-semibold text-[#09152f] transition-colors hover:border-blue-400 hover:text-blue-700"
                >
                  Compare profiles <GitCompareArrows size={16} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <section className="mx-auto max-w-[1500px] px-5 py-14 sm:px-8 lg:px-12 lg:py-16">
          <div className="reveal max-w-2xl" data-reveal>
            <Eyebrow>What you can do</Eyebrow>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">
              From profile details to project insight.
            </h2>
            <p className="mt-2 text-sm leading-7 text-slate-600 sm:text-base">
              Start with a username, choose a repository and explore the information
              that helps explain how the project is built.
            </p>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, text }, index) => (
              <article
                key={title}
                data-reveal
                className="reveal rounded-2xl border border-[#dbe9f8] bg-white p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300"
                style={{ transitionDelay: `${index * 50}ms` }}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#dbe9f8] bg-[#f5faff] text-blue-600">
                  <Icon size={19} />
                </span>
                <h3 className="mt-4 text-base font-semibold text-[#09152f]">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Stack and goals */}
        <section className="border-t border-[#dbe9f8] bg-white px-5 py-14 sm:px-8 lg:px-12 lg:py-16">
          <div className="mx-auto grid max-w-[1500px] gap-10 md:grid-cols-2">
            <div className="reveal" data-reveal>
              <Eyebrow>Technology stack</Eyebrow>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">
                What powers the project.
              </h2>
              <p className="mt-3 text-sm leading-7 text-slate-600">
                DevDNA combines a web interface, server-side services, database
                storage and GitHub data, with Gemini used for AI-assisted features.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {technologies.map((technology) => (
                  <span
                    key={technology}
                    className="rounded-full border border-[#dbe9f8] bg-[#f5faff] px-3.5 py-1.5 font-mono text-xs font-medium text-[#09152f] transition hover:border-blue-400 hover:text-blue-700"
                  >
                    {technology}
                  </span>
                ))}
              </div>
            </div>

            <div className="reveal" data-reveal>
              <Eyebrow>Project goals</Eyebrow>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#09152f] sm:text-3xl">
                Simple to use. Useful to explore.
              </h2>
              <ul className="mt-5 space-y-3">
                {principles.map((principle) => (
                  <li key={principle} className="flex gap-3 rounded-xl border border-[#dbe9f8] bg-[#f5faff] p-4 text-sm leading-6 text-slate-700">
                    <ShieldCheck size={18} className="mt-0.5 shrink-0 text-blue-600" />
                    {principle}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </SiteLayout>
  );
}
