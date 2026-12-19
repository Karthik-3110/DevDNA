import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BarChart3, Code2, GitCompareArrows, Star } from "lucide-react";
import { Link } from "react-router-dom";

/* Illustrative profiles for the comparison preview. */
const ALICE = {
    username: "alice-dev",
    name: "Alice Dev",
    avatar: "https://github.com/octocat.png",
    type: "Full-stack",
    badge: "bg-blue-50 text-blue-700 border-blue-100",
    accent: "bg-blue-600",
    bar: "from-blue-600 to-cyan-400",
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
    bar: "from-violet-500 to-fuchsia-400",
    languages: ["Python", "Go", "PostgreSQL"],
    stars: "1.1k",
    repos: "19",
};

const POINTS = [
    { icon: BarChart3, text: "Language breakdown", delay: "delay-200" },
    { icon: Code2, text: "Repository statistics", delay: "delay-300" },
    { icon: GitCompareArrows, text: "Side-by-side view", delay: "delay-500" },
];

function useInView() {
    const ref = useRef(null);
    const [inView, setInView] = useState(false);

    useEffect(() => {
        if (!ref.current) return undefined;
        if (!("IntersectionObserver" in window)) {
            setInView(true);
            return undefined;
        }
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry.isIntersecting) return;
                setInView(true);
                observer.disconnect();
            },
            { threshold: 0.15 }
        );
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);

    return [ref, inView];
}

/* Reveal classes. `from` is the hidden starting position. */
const reveal = (on, from = "translate-y-5") =>
    `transition-all duration-700 ease-out motion-reduce:transition-none ${on ? "translate-x-0 translate-y-0 scale-100 opacity-100" : `${from} opacity-0`
    }`;

function ProfileCard({ profile }) {
    return (
        <article className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.05)] transition-all duration-500 ease-out hover:-translate-y-2 hover:border-blue-200 hover:shadow-[0_24px_44px_-12px_rgba(37,99,235,0.28)] motion-reduce:transform-none motion-reduce:transition-none">
            <span
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-gradient-to-r transition-transform duration-500 group-hover:scale-x-100 ${profile.bar}`}
            />

            <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
                <img
                    src={profile.avatar}
                    alt={`${profile.name} avatar`}
                    className="h-11 w-11 shrink-0 rounded-full border border-slate-200 bg-slate-50 object-cover transition-transform duration-500 group-hover:rotate-6 group-hover:scale-110"
                    onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = "https://github.com/octocat.png";
                    }}
                />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#08152f]">{profile.name}</p>
                    <p className="truncate font-mono text-[10px] text-slate-500">@{profile.username}</p>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${profile.badge}`}>
                    {profile.type}
                </span>
            </div>

            <div className="flex min-h-[76px] flex-wrap content-start gap-2 px-4 py-4 sm:px-5">
                {profile.languages.map((language) => (
                    <span
                        key={language}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10px] text-slate-600 transition-all duration-300 hover:-translate-y-0.5 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                        {language}
                    </span>
                ))}
            </div>

            <div className="mt-auto grid grid-cols-2 border-t border-slate-100 bg-slate-50/70">
                <div className="flex items-center justify-center gap-2 py-3">
                    <Star size={13} aria-hidden="true" className="text-amber-500 transition-all duration-500 group-hover:rotate-[72deg] group-hover:scale-125 group-hover:fill-amber-400" />
                    <span className="text-xs font-semibold text-[#08152f]">{profile.stars}</span>
                    <span className="font-mono text-[9px] uppercase tracking-wide text-slate-500">Stars</span>
                </div>
                <div className="flex items-center justify-center gap-2 border-l border-slate-200 py-3">
                    <Code2 size={13} aria-hidden="true" className="text-blue-600 transition-transform duration-300 group-hover:scale-125" />
                    <span className="text-xs font-semibold text-[#08152f]">{profile.repos}</span>
                    <span className="font-mono text-[9px] uppercase tracking-wide text-slate-500">Repos</span>
                </div>
            </div>
        </article>
    );
}

export default function HomeBottomPage() {
    const [copyRef, copyShown] = useInView();
    const [cardsRef, cardsShown] = useInView();

    return (
        <section className="w-full overflow-hidden border-y border-slate-200 bg-[#f5faff] text-[#08152f]">
            <div className="mx-auto w-full max-w-[1500px] px-5 py-14 sm:px-8 sm:py-16 lg:px-12 lg:py-20">
                <div className="grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14 xl:gap-20">
                    {/* Left: compare introduction */}
                    <div ref={copyRef} className="min-w-0">
                        <div className={reveal(copyShown)}>
                            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-700">
                                03 / Profile comparison
                            </p>
                            <h2 className="mt-5 max-w-xl text-4xl font-semibold leading-[1.08] tracking-[-0.045em] text-[#08152f] sm:text-5xl">
                                Compare two GitHub profiles.{" "}
                                <span className="bg-gradient-to-r from-cyan-600 to-blue-600 bg-clip-text text-transparent">Side by side.</span>
                            </h2>
                        </div>

                        <p className={`mt-6 max-w-lg text-base leading-7 text-slate-600 delay-100 sm:text-lg sm:leading-8 ${reveal(copyShown)}`}>
                            Explore public developer profiles side by side. Understand their languages,
                            repositories and activity to see how their work differs.
                        </p>

                        <div className="mt-7 flex flex-wrap gap-2.5">
                            {POINTS.map(({ icon: Icon, text, delay }) => (
                                <span key={text} className={`${delay} ${reveal(copyShown)}`}>
                                    <span className="group inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-blue-300 hover:text-blue-700 hover:shadow-md">
                                        <Icon size={14} aria-hidden="true" className="text-blue-600 transition-transform duration-300 group-hover:scale-125" />
                                        {text}
                                    </span>
                                </span>
                            ))}
                        </div>

                        <div className={`mt-8 delay-500 ${reveal(copyShown)}`}>
                            <Link
                                to="/compare"
                                className="group relative inline-flex items-center gap-2.5 overflow-hidden rounded-lg bg-gradient-to-r from-blue-700 to-blue-600 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition-all duration-300 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/30 before:to-transparent before:transition-transform before:duration-700 hover:-translate-y-1 hover:shadow-xl hover:shadow-blue-600/40 hover:before:translate-x-full active:translate-y-0 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
                            >
                                Compare profiles
                                <ArrowUpRight size={16} aria-hidden="true" className="transition-transform group-hover:-translate-y-1 group-hover:translate-x-1" />
                            </Link>
                        </div>
                    </div>

                    {/* Right: comparison preview */}
                    <div ref={cardsRef} className="min-w-0">
                        <div className="relative grid gap-3 sm:grid-cols-2 sm:gap-4">
                            <div className={reveal(cardsShown, "-translate-x-8")}>
                                <ProfileCard profile={ALICE} />
                            </div>
                            <div className={`delay-150 ${reveal(cardsShown, "translate-x-8")}`}>
                                <ProfileCard profile={BOB} />
                            </div>

                            <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 sm:block">
                                <div className={`relative flex h-12 w-12 items-center justify-center delay-500 ${reveal(cardsShown, "scale-0")}`}>
                                    <span className="absolute inset-0 animate-ping rounded-full bg-blue-400/30 [animation-duration:2.5s] motion-reduce:hidden" />
                                    <span className="absolute inset-0 animate-spin rounded-full bg-[conic-gradient(#2563eb,#22d3ee,#a78bfa,#2563eb)] [animation-duration:5s] motion-reduce:animate-none" />
                                    <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white font-mono text-[10px] font-bold text-blue-700 shadow-md">
                                        VS
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-slate-200 pt-4 text-[11px] text-slate-500">
                            {[ALICE, BOB].map((profile) => (
                                <span key={profile.username} className="flex items-center gap-2">
                                    <span className={`h-2 w-2 animate-pulse rounded-full motion-reduce:animate-none ${profile.accent}`} />
                                    {profile.name} — {profile.type}
                                </span>
                            ))}
                        </div>

                        <p className="mt-2 text-center font-mono text-[9px] uppercase tracking-wide text-slate-500">
                            Illustrative profiles · not real data
                        </p>
                    </div>
                </div>
            </div>
        </section>
    );
}