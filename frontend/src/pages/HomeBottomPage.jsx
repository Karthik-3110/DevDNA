import { useEffect, useRef } from "react";
import {
    ArrowUpRight,
    BarChart3,
    Code2,
    GitCompareArrows,
    Star,
} from "lucide-react";
import { Link } from "react-router-dom";

/* Lightweight scroll reveal. Uses the site's existing font and styling. */
function useReveal(delay = 0) {
    const ref = useRef(null);

    useEffect(() => {
        const element = ref.current;
        if (!element) return undefined;

        const reduceMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches;

        if (reduceMotion || !("IntersectionObserver" in window)) {
            element.style.opacity = "1";
            element.style.transform = "none";
            return undefined;
        }

        element.style.opacity = "0";
        element.style.transform = "translateY(16px)";
        element.style.transition = `opacity 550ms ease ${delay}ms, transform 550ms ease ${delay}ms`;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry.isIntersecting) return;
                element.style.opacity = "1";
                element.style.transform = "translateY(0)";
                observer.disconnect();
            },
            { threshold: 0.08 }
        );

        observer.observe(element);
        return () => observer.disconnect();
    }, [delay]);

    return ref;
}

/* Illustrative profiles for the comparison preview. */
const ALICE = {
    username: "alice-dev",
    name: "Alice Dev",
    avatar: "https://github.com/octocat.png",
    type: "Full-stack",
    badge: "bg-blue-50 text-blue-700 border-blue-100",
    accent: "bg-blue-600",
    languages: ["TypeScript", "React", "Node.js"],
    stars: "2.4k",
    repos: "34",
};

const BOB = {
    username: "bob-coder",
    name: "Bob Coder",
    avatar: "https://github.com/hubot.png",
    type: "Backend",
    badge: "bg-violet-50 text-violet-700 border-violet-100",
    accent: "bg-violet-500",
    languages: ["Python", "Go", "PostgreSQL"],
    stars: "1.1k",
    repos: "19",
};

function ProfileCard({ profile, delay = 0 }) {
    const ref = useReveal(delay);

    return (
        <article
            ref={ref}
            className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.05)] transition-all duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_16px_34px_rgba(37,99,235,0.10)] motion-reduce:transform-none motion-reduce:transition-none"
        >
            <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
                <img
                    src={profile.avatar}
                    alt={`${profile.name} avatar`}
                    className="h-11 w-11 shrink-0 rounded-full border border-slate-200 bg-slate-50 object-cover"
                    onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = "https://github.com/octocat.png";
                    }}
                />

                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#08152f]">
                        {profile.name}
                    </p>
                    <p className="truncate font-mono text-[10px] text-slate-500">
                        @{profile.username}
                    </p>
                </div>

                <span
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${profile.badge}`}
                >
                    {profile.type}
                </span>
            </div>

            <div className="flex min-h-[76px] flex-wrap content-start gap-2 px-4 py-4 sm:px-5">
                {profile.languages.map((language) => (
                    <span
                        key={language}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10px] text-slate-600"
                    >
                        {language}
                    </span>
                ))}
            </div>

            <div className="mt-auto grid grid-cols-2 border-t border-slate-100 bg-slate-50/70">
                <div className="flex items-center justify-center gap-2 py-3">
                    <Star size={13} className="text-amber-500" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[#08152f]">
                        {profile.stars}
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-wide text-slate-400">
                        Stars
                    </span>
                </div>
                <div className="flex items-center justify-center gap-2 border-l border-slate-200 py-3">
                    <Code2 size={13} className="text-blue-600" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[#08152f]">
                        {profile.repos}
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-wide text-slate-400">
                        Repos
                    </span>
                </div>
            </div>
        </article>
    );
}

export default function HomeBottomPage() {
    const headingRef = useReveal(0);
    const descriptionRef = useReveal(100);
    const cardsRef = useReveal(180);

    const comparisonPoints = [
        { icon: BarChart3, text: "Language breakdown" },
        { icon: Code2, text: "Repository statistics" },
        { icon: GitCompareArrows, text: "Side-by-side view" },
    ];

    return (
        <section className="w-full overflow-hidden border-y border-slate-200 bg-[#f5faff] text-[#08152f]">
            <div className="mx-auto w-full max-w-[1500px] px-5 py-14 sm:px-8 sm:py-16 lg:px-12 lg:py-20">
                <div className="grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14 xl:gap-20">
                    {/* Left: compare introduction */}
                    <div className="min-w-0">
                        <div ref={headingRef}>
                            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-700">
                                03 / Profile comparison
                            </p>

                            <h2 className="mt-5 max-w-xl text-4xl font-semibold leading-[1.08] tracking-[-0.045em] text-[#08152f] sm:text-5xl">
                                Compare two GitHub profiles. {" "}
                                <span className="text-cyan-600">Side by side.</span>
                            </h2>
                        </div>

                        <div ref={descriptionRef}>
                            <p className="mt-6 max-w-lg text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
                                Explore public developer profiles side by side. Understand
                                their languages, repositories and activity to see how their
                                work differs.
                            </p>

                            <div className="mt-7 flex flex-wrap gap-2.5">
                                {comparisonPoints.map(({ icon: Icon, text }) => (
                                    <span
                                        key={text}
                                        className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-blue-200 hover:text-blue-700"
                                    >
                                        <Icon
                                            size={14}
                                            className="text-blue-600"
                                            aria-hidden="true"
                                        />
                                        {text}
                                    </span>
                                ))}
                            </div>

                            <div className="mt-8 flex flex-wrap items-center gap-4">
                                <Link
                                    to="/compare"
                                    className="group inline-flex items-center gap-2.5 rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 motion-reduce:transform-none"
                                >
                                    Compare profiles
                                    <ArrowUpRight
                                        size={16}
                                        aria-hidden="true"
                                        className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                                    />
                                </Link>

                            </div>
                        </div>
                    </div>

                    {/* Right: comparison preview */}
                    <div ref={cardsRef} className="relative min-w-0">
                        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                            <ProfileCard profile={ALICE} delay={0} />
                            <ProfileCard profile={BOB} delay={100} />
                        </div>

                        <div className="pointer-events-none absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 sm:block">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white font-mono text-[10px] font-bold text-blue-700 shadow-md">
                                VS
                            </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-slate-200 pt-4 text-[11px] text-slate-500">
                            <span className="flex items-center gap-2">
                                <span className={`h-2 w-2 rounded-full ${ALICE.accent}`} />
                                {ALICE.name} — {ALICE.type}
                            </span>
                            <span className="flex items-center gap-2">
                                <span className={`h-2 w-2 rounded-full ${BOB.accent}`} />
                                {BOB.name} — {BOB.type}
                            </span>
                        </div>

                        <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-wide text-slate-400">
                            Illustrative profiles · not real data
                        </p>
                    </div>
                </div>
            </div>
        </section>
    );
}
