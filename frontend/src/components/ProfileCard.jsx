import {
  Activity,
  Code2,
  FolderGit2,
  GitBranch,
  Sparkles,
  Users,
} from "lucide-react";

const stats = [
  {
    key: "repos",
    label: "Repositories",
    icon: FolderGit2,
    type: "number",
  },
  {
    key: "followers",
    label: "Followers",
    icon: Users,
    type: "number",
  },
  {
    key: "following",
    label: "Following",
    icon: Users,
    type: "number",
  },
  {
    key: "topSkill",
    label: "Top Skill",
    icon: Code2,
    type: "text",
  },
  {
    key: "engineeringDNA",
    label: "Developer Type",
    icon: Sparkles,
    type: "highlight",
  },
  {
    key: "activityScore",
    label: "Activity Score",
    icon: Activity,
    type: "score",
  },
];

export default function ProfileCard({ user }) {
  const languages = user?.topLanguages || [];

  return (
    <article
      className="
        group
        relative
        overflow-hidden
        rounded-[24px]
        border
        border-[#E4E2F0]
        bg-white
        shadow-[0_8px_30px_rgba(65,57,213,0.06)]
        transition-all
        duration-500
        ease-out
        hover:-translate-y-1
        hover:border-[#B189E6]
        hover:shadow-[0_20px_50px_rgba(65,57,213,0.13)]
        motion-reduce:transition-none
      "
    >
      {/* =====================================================
          DECORATIVE BACKGROUND
      ===================================================== */}

      <div
        className="
          pointer-events-none
          absolute
          -right-28
          -top-28
          h-72
          w-72
          rounded-full
          bg-[#B189E6]/15
          blur-3xl
          transition-all
          duration-700
          ease-out
          group-hover:scale-125
          group-hover:bg-[#B168DF]/20
        "
      />

      <div
        className="
          pointer-events-none
          absolute
          -bottom-24
          -left-24
          h-56
          w-56
          rounded-full
          bg-[#4139D5]/10
          blur-3xl
          transition-all
          duration-700
          group-hover:scale-110
          group-hover:bg-[#4139D5]/15
        "
      />

      {/* =====================================================
          TOP ACCENT LINE
      ===================================================== */}

      <div
        className="
          pointer-events-none
          absolute
          left-0
          top-0
          z-10
          h-[2px]
          w-0
          bg-gradient-to-r
          from-[#4139D5]
          via-[#7155D9]
          to-[#B168DF]
          transition-all
          duration-700
          ease-out
          group-hover:w-full
        "
      />

      {/* =====================================================
          PROFILE HEADER
      ===================================================== */}

      <div
        className="
          relative
          overflow-hidden
          border-b
          border-[#E4E2F0]
          bg-gradient-to-br
          from-[#F4F3FC]
          via-white
          to-[#F5EAFC]
          px-6
          py-7
          sm:px-7
        "
      >
        {/* Header glow */}

        <div
          className="
            pointer-events-none
            absolute
            -right-10
            top-1/2
            h-32
            w-32
            -translate-y-1/2
            rounded-full
            bg-[#4139D5]/5
            blur-2xl
            transition-all
            duration-700
            group-hover:scale-150
            group-hover:bg-[#B168DF]/10
          "
        />

        <div
          className="
            relative
            flex
            flex-col
            gap-5
            sm:flex-row
            sm:items-center
          "
        >
          {/* =================================================
              AVATAR
          ================================================= */}

          <div className="relative shrink-0">
            {/* Avatar glow */}

            <div
              className="
                absolute
                -inset-3
                rounded-[24px]
                bg-gradient-to-br
                from-[#4139D5]/20
                to-[#B168DF]/20
                opacity-0
                blur-xl
                transition-all
                duration-500
                group-hover:opacity-100
              "
            />

            {/* Avatar border */}

            <div
              className="
                relative
                rounded-[21px]
                bg-gradient-to-br
                from-[#4139D5]
                via-[#7155D9]
                to-[#B168DF]
                p-[2px]
                shadow-[0_8px_25px_rgba(65,57,213,0.18)]
                transition-all
                duration-500
                group-hover:scale-[1.04]
                group-hover:rotate-1
                group-hover:shadow-[0_12px_30px_rgba(65,57,213,0.25)]
              "
            >
              <img
                src={user?.avatar}
                alt={user?.name || "GitHub profile"}
                className="
                  h-20
                  w-20
                  rounded-[19px]
                  border-2
                  border-white
                  object-cover
                "
              />
            </div>

            {/* Profile status */}

            <span
              className="
                absolute
                bottom-1
                right-1
                h-3.5
                w-3.5
                rounded-full
                border-2
                border-white
                bg-[#4139D5]
                shadow-[0_0_0_3px_rgba(65,57,213,0.10)]
                transition-all
                duration-300
                group-hover:scale-125
                group-hover:bg-[#B168DF]
              "
              aria-label="GitHub profile available"
            />
          </div>

          {/* =================================================
              PROFILE INFORMATION
          ================================================= */}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p
                className="
                  text-[11px]
                  font-bold
                  uppercase
                  tracking-[0.2em]
                  text-[#4139D5]
                  transition-colors
                  duration-300
                  group-hover:text-[#B168DF]
                "
              >
                GitHub profile
              </p>

              <span
                className="
                  h-1
                  w-1
                  rounded-full
                  bg-[#B189E6]
                "
              />

              <span
                className="
                  text-[11px]
                  font-medium
                  uppercase
                  tracking-[0.12em]
                  text-[#77758A]
                "
              >
                Developer
              </span>
            </div>

            <h2
              className="
                mt-2
                truncate
                text-2xl
                font-extrabold
                tracking-tight
                text-[#03030C]
                transition-all
                duration-300
                group-hover:translate-x-0.5
                group-hover:text-[#4139D5]
                sm:text-[26px]
              "
            >
              {user?.name || "Unknown Developer"}
            </h2>

            <p
              className="
                mt-1
                text-sm
                font-medium
                text-[#6B697C]
                transition-colors
                duration-300
                group-hover:text-[#77758A]
              "
            >
              @{user?.username || "unknown"}
            </p>
          </div>
        </div>
      </div>

      {/* =====================================================
          STATS
      ===================================================== */}

      <div className="relative bg-white px-6 py-6 sm:px-7">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stats.map((stat, index) => {
            const Icon = stat.icon;

            const value = user?.[stat.key] ?? "—";

            const isHighlight =
              stat.type === "highlight";

            const isScore =
              stat.type === "score";

            return (
              <div
                key={stat.key}
                className={`
                  group/stat
                  relative
                  overflow-hidden
                  rounded-2xl
                  border
                  p-4
                  transition-all
                  duration-300
                  ease-out
                  hover:-translate-y-1
                  hover:shadow-[0_10px_28px_rgba(65,57,213,0.10)]

                  ${
                    isHighlight
                      ? `
                        border-[#B189E6]/40
                        bg-[#F5EAFC]
                        hover:border-[#B168DF]
                        hover:bg-[#F1E5FA]
                      `
                      : `
                        border-[#E4E2F0]
                        bg-[#F8F7FC]
                        hover:border-[#B189E6]
                        hover:bg-[#EEEDFF]
                      `
                  }
                `}
                style={{
                  animationDelay: `${index * 50}ms`,
                }}
              >
                {/* Left accent */}

                <span
                  className="
                    absolute
                    left-0
                    top-0
                    h-full
                    w-[2px]
                    bg-gradient-to-b
                    from-[#4139D5]
                    to-[#B168DF]
                    opacity-0
                    transition-opacity
                    duration-300
                    group-hover/stat:opacity-100
                  "
                />

                {/* =================================================
                    TOP ROW
                ================================================= */}

                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`
                      flex
                      h-8
                      w-8
                      items-center
                      justify-center
                      rounded-lg
                      transition-all
                      duration-300

                      ${
                        isHighlight
                          ? `
                            bg-[#E8DDF8]
                            text-[#4139D5]
                            group-hover/stat:bg-[#E2D4F5]
                          `
                          : `
                            bg-white
                            text-[#77758A]
                            group-hover/stat:bg-[#EEEDFF]
                            group-hover/stat:text-[#4139D5]
                          `
                      }
                    `}
                  >
                    <Icon
                      size={15}
                      className="
                        transition-all
                        duration-300
                        group-hover/stat:scale-110
                        group-hover/stat:rotate-3
                      "
                    />
                  </div>

                  {isScore && (
                    <span
                      className="
                        rounded-full
                        border
                        border-[#B189E6]/20
                        bg-[#EEEDFF]
                        px-2
                        py-0.5
                        text-[10px]
                        font-bold
                        text-[#4139D5]
                        transition-all
                        duration-300
                        group-hover/stat:bg-[#E8DDF8]
                        group-hover/stat:scale-105
                      "
                    >
                      SCORE
                    </span>
                  )}
                </div>

                {/* =================================================
                    LABEL
                ================================================= */}

                <p
                  className="
                    mt-4
                    text-[10px]
                    font-bold
                    uppercase
                    tracking-[0.15em]
                    text-[#858397]
                    transition-colors
                    duration-200
                    group-hover/stat:text-[#4139D5]
                  "
                >
                  {stat.label}
                </p>

                {/* =================================================
                    VALUE
                ================================================= */}

                <p
                  title={String(value)}
                  className={`
                    mt-1
                    truncate
                    font-bold
                    transition-all
                    duration-300
                    group-hover/stat:translate-x-0.5
                    ${
                      isHighlight
                        ? "text-base text-[#4139D5]"
                        : "text-lg text-[#03030C]"
                    }
                  `}
                >
                  {value}
                </p>

                {/* =================================================
                    ACTIVITY SCORE
                ================================================= */}

                {isScore &&
                  typeof value === "number" && (
                    <div
                      className="
                        mt-3
                        h-1.5
                        overflow-hidden
                        rounded-full
                        bg-[#E5E3F0]
                      "
                    >
                      <div
                        className="
                          relative
                          h-full
                          rounded-full
                          bg-gradient-to-r
                          from-[#4139D5]
                          via-[#7155D9]
                          to-[#B168DF]
                          shadow-[0_0_10px_rgba(65,57,213,0.18)]
                          transition-all
                          duration-1000
                          ease-out
                          group-hover/stat:shadow-[0_0_15px_rgba(65,57,213,0.30)]
                        "
                        style={{
                          width: `${Math.min(
                            Math.max(value, 0),
                            100
                          )}%`,
                        }}
                      >
                        <span
                          className="
                            absolute
                            right-0
                            top-0
                            h-full
                            w-5
                            rounded-full
                            bg-white/30
                            opacity-0
                            blur-sm
                            transition-opacity
                            duration-300
                            group-hover/stat:opacity-100
                          "
                        />
                      </div>
                    </div>
                  )}

                {/* =================================================
                    HOVER GLOW
                ================================================= */}

                <div
                  className="
                    pointer-events-none
                    absolute
                    -bottom-10
                    -right-10
                    h-24
                    w-24
                    rounded-full
                    bg-[#B168DF]/15
                    opacity-0
                    blur-2xl
                    transition-all
                    duration-500
                    group-hover/stat:scale-125
                    group-hover/stat:opacity-100
                  "
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* =====================================================
          TOP LANGUAGES
      ===================================================== */}

      <div
        className="
          relative
          border-t
          border-[#E4E2F0]
          bg-white
          px-6
          py-6
          sm:px-7
        "
      >
        {/* Section Header */}

        <div
          className="
            flex
            flex-col
            gap-3
            sm:flex-row
            sm:items-center
            sm:justify-between
          "
        >
          <div>
            <div className="flex items-center gap-2">
              <div
                className="
                  flex
                  h-8
                  w-8
                  items-center
                  justify-center
                  rounded-lg
                  bg-[#EEEDFF]
                  text-[#4139D5]
                  transition-all
                  duration-300
                  group-hover:bg-[#F5EAFC]
                  group-hover:text-[#B168DF]
                  group-hover:scale-105
                "
              >
                <GitBranch size={15} />
              </div>

              <h3
                className="
                  text-lg
                  font-bold
                  text-[#03030C]
                  transition-colors
                  duration-300
                  group-hover:text-[#4139D5]
                "
              >
                Top Languages
              </h3>
            </div>

            <p
              className="
                mt-1
                pl-10
                text-xs
                text-[#77758A]
              "
            >
              Most used technologies across public repositories
            </p>
          </div>

          {languages.length > 0 && (
            <span
              className="
                w-fit
                rounded-full
                border
                border-[#B189E6]/30
                bg-[#F5EAFC]
                px-2.5
                py-1
                text-[11px]
                font-bold
                text-[#4139D5]
                transition-all
                duration-300
                group-hover:border-[#B168DF]/40
                group-hover:bg-[#EEEDFF]
              "
            >
              {languages.length}{" "}
              {languages.length === 1
                ? "language"
                : "languages"}
            </span>
          )}
        </div>

        {/* =====================================================
            LANGUAGE CONTENT
        ===================================================== */}

        {languages.length === 0 ? (
          <div
            className="
              mt-5
              rounded-xl
              border
              border-dashed
              border-[#DCD9EA]
              bg-[#F8F7FC]
              px-4
              py-5
              text-center
              transition-all
              duration-300
              hover:border-[#B189E6]
              hover:bg-[#F5EAFC]
            "
          >
            <Code2
              size={20}
              className="
                mx-auto
                text-[#B189E6]
              "
            />

            <p
              className="
                mt-2
                text-sm
                font-medium
                text-[#77758A]
              "
            >
              No language data available.
            </p>
          </div>
        ) : (
          <ul className="mt-5 flex flex-wrap gap-2.5">
            {languages.map((language, index) => (
              <li
                key={language.name}
                className="
                  group/lang
                  inline-flex
                  cursor-default
                  items-center
                  gap-2
                  rounded-xl
                  border
                  border-[#E4E2F0]
                  bg-white
                  px-3
                  py-2
                  text-sm
                  font-semibold
                  text-[#3F3D4D]
                  shadow-sm
                  transition-all
                  duration-300
                  ease-out
                  hover:-translate-y-1
                  hover:border-[#B168DF]
                  hover:bg-[#F5EAFC]
                  hover:text-[#4139D5]
                  hover:shadow-[0_7px_18px_rgba(65,57,213,0.12)]
                  active:scale-95
                "
                style={{
                  animationDelay: `${index * 70}ms`,
                }}
              >
                {/* Language indicator */}

                <span
                  className="
                    h-2
                    w-2
                    rounded-full
                    bg-gradient-to-r
                    from-[#4139D5]
                    to-[#B168DF]
                    transition-all
                    duration-300
                    group-hover/lang:scale-125
                    group-hover/lang:shadow-[0_0_8px_rgba(65,57,213,0.35)]
                  "
                />

                <span>
                  {language.name}
                </span>

                {/* Percentage */}

                <span
                  className="
                    rounded-md
                    bg-[#F1EFF8]
                    px-1.5
                    py-0.5
                    text-[11px]
                    font-bold
                    text-[#77758A]
                    transition-all
                    duration-200
                    group-hover/lang:bg-[#E8DDF8]
                    group-hover/lang:text-[#4139D5]
                  "
                >
                  {language.percentage}%
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* =====================================================
          BOTTOM GLOW
      ===================================================== */}

      <div
        className="
          pointer-events-none
          absolute
          bottom-0
          left-1/2
          h-px
          w-0
          -translate-x-1/2
          bg-gradient-to-r
          from-transparent
          via-[#B168DF]
          to-transparent
          opacity-0
          transition-all
          duration-700
          group-hover:w-2/3
          group-hover:opacity-100
        "
      />
    </article>
  );
}