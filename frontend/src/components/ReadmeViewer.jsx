
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Github,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fetchReadmeSummary } from "../lib/githubApi";
import { EmptyState, Skeleton } from "./UIStates";

function resolveMarkdownUrl(value, baseUrl, raw = false) {
  if (!value) return "";

  // Allow only safe URL protocols.
  if (/^(https?:|mailto:|#)/i.test(value)) return value;

  if (!baseUrl) return value;

  try {
    const base = raw
      ? baseUrl.replace("/blob/", "/raw/")
      : baseUrl;

    return new URL(value, base).toString();
  } catch {
    return value;
  }
}

function inline(value, baseUrl) {
  const pattern =
    /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;

  return String(value).split(pattern).map((chunk, index) => {
    if (
      chunk.startsWith("`") &&
      chunk.endsWith("`")
    ) {
      return (
        <code
          key={index}
          className="rounded-md border border-blue-100 bg-blue-50 px-1.5 py-0.5 font-mono text-[0.88em] text-blue-800"
        >
          {chunk.slice(1, -1)}
        </code>
      );
    }

    const link = chunk.match(/^\[([^\]]+)\]\(([^)]+)\)$/);

    if (link) {
      const href = resolveMarkdownUrl(link[2], baseUrl);

      return (
        <a
          key={index}
          href={href}
          target={href.startsWith("#") ? undefined : "_blank"}
          rel="noreferrer"
          className="font-semibold text-blue-700 underline decoration-blue-200 underline-offset-4 transition hover:text-blue-900 hover:decoration-blue-500"
        >
          {link[1]}
        </a>
      );
    }

    if (
      (chunk.startsWith("**") && chunk.endsWith("**")) ||
      (chunk.startsWith("__") && chunk.endsWith("__"))
    ) {
      return (
        <strong key={index} className="font-bold text-slate-900">
          {chunk.slice(2, -2)}
        </strong>
      );
    }

    if (
      (chunk.startsWith("*") && chunk.endsWith("*")) ||
      (chunk.startsWith("_") && chunk.endsWith("_"))
    ) {
      return (
        <em key={index} className="italic text-slate-700">
          {chunk.slice(1, -1)}
        </em>
      );
    }

    return chunk;
  });
}

function Markdown({ content, baseUrl }) {
  const blocks = useMemo(
    () => String(content || "").split(/\r?\n/),
    [content]
  );

  const nodes = [];

  for (let index = 0; index < blocks.length;) {
    const line = blocks[index];

    // Empty lines
    if (!line.trim()) {
      index++;
      continue;
    }

    // Code blocks
    if (line.startsWith("```")) {
      const language = line.slice(3).trim();
      const code = [];

      index++;

      while (
        index < blocks.length &&
        !blocks[index].startsWith("```")
      ) {
        code.push(blocks[index]);
        index++;
      }

      nodes.push(
        <div
          key={index}
          className="group my-6 overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1220] shadow-lg shadow-slate-900/10"
        >
          <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.04] px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              </div>

              <span className="ml-2 text-xs font-medium text-slate-400">
                {language || "Code"}
              </span>
            </div>

            <FileText size={14} className="text-slate-500" />
          </div>

          <pre className="overflow-x-auto p-5 text-[13px] leading-7 text-slate-200 sm:p-6">
            <code data-language={language}>
              {code.join("\n")}
            </code>
          </pre>
        </div>
      );

      index++;
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,6})\s+(.+)$/);

    if (heading) {
      const level = heading[1].length;
      const Tag = `h${Math.min(level, 3)}`;

      const headingClasses = {
        1: "mt-10 mb-5 text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl",
        2: "mt-9 mb-4 border-b border-slate-100 pb-3 text-2xl font-bold tracking-tight text-slate-900",
        3: "mt-7 mb-3 text-xl font-bold text-slate-900",
      };

      nodes.push(
        <Tag
          key={index}
          className={headingClasses[Math.min(level, 3)]}
        >
          {inline(heading[2], baseUrl)}
        </Tag>
      );

      index++;
      continue;
    }

    // Horizontal divider
    if (/^(\*\s*){3,}$|^(-\s*){3,}$|^(_\s*){3,}$/.test(line)) {
      nodes.push(
        <hr
          key={index}
          className="my-8 border-0 border-t border-slate-200"
        />
      );

      index++;
      continue;
    }

    // Images
    const image = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);

    if (image) {
      nodes.push(
        <figure key={index} className="my-7">
          <img
            src={resolveMarkdownUrl(image[2], baseUrl, true)}
            alt={image[1]}
            loading="lazy"
            className="mx-auto max-h-[520px] max-w-full rounded-2xl border border-slate-200 object-contain shadow-sm"
          />

          {image[1] && (
            <figcaption className="mt-3 text-center text-xs text-slate-400">
              {image[1]}
            </figcaption>
          )}
        </figure>
      );

      index++;
      continue;
    }

    // Tables
    if (
      /^\|/.test(line) &&
      index + 1 < blocks.length &&
      /^\|?[\s:-]+\|/.test(blocks[index + 1])
    ) {
      const header = line.split("|").filter(Boolean);
      index += 2;

      const rows = [];

      while (
        index < blocks.length &&
        /^\|/.test(blocks[index])
      ) {
        rows.push(
          blocks[index].split("|").filter(Boolean)
        );
        index++;
      }

      nodes.push(
        <div
          key={index}
          className="my-7 overflow-x-auto rounded-xl border border-slate-200"
        >
          <table className="w-full min-w-[480px] border-collapse text-left text-sm">
            <thead className="bg-slate-50">
              <tr>
                {header.map((item, i) => (
                  <th
                    key={i}
                    className="border-b border-slate-200 px-5 py-4 font-bold text-slate-800"
                  >
                    {inline(item.trim(), baseUrl)}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {rows.map((row, rowIndex) => (
                <tr
                  key={rowIndex}
                  className="transition hover:bg-blue-50/40"
                >
                  {header.map((_, cellIndex) => (
                    <td
                      key={cellIndex}
                      className="border-b border-slate-100 px-5 py-3.5 text-slate-600 last:border-0"
                    >
                      {inline((row[cellIndex] || "").trim(), baseUrl)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

      continue;
    }

    // Blockquotes
    if (line.startsWith(">")) {
      const quote = [];

      while (
        index < blocks.length &&
        blocks[index].startsWith(">")
      ) {
        quote.push(blocks[index].replace(/^>\s?/, ""));
        index++;
      }

      nodes.push(
        <blockquote
          key={index}
          className="my-6 rounded-r-xl border-l-4 border-blue-500 bg-blue-50/70 px-5 py-4 text-slate-700"
        >
          {quote.map((item, i) => (
            <p key={i} className="leading-7">
              {inline(item, baseUrl)}
            </p>
          ))}
        </blockquote>
      );

      continue;
    }

    // Unordered lists
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];

      while (
        index < blocks.length &&
        /^\s*[-*+]\s+/.test(blocks[index])
      ) {
        items.push(
          blocks[index].replace(/^\s*[-*+]\s+/, "")
        );
        index++;
      }

      nodes.push(
        <ul
          key={index}
          className="my-5 list-disc space-y-2.5 pl-7 text-slate-600 marker:text-blue-500"
        >
          {items.map((item, i) => (
            <li key={i} className="pl-1 leading-7">
              {inline(item, baseUrl)}
            </li>
          ))}
        </ul>
      );

      continue;
    }

    // Ordered lists
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];

      while (
        index < blocks.length &&
        /^\s*\d+\.\s+/.test(blocks[index])
      ) {
        items.push(
          blocks[index].replace(/^\s*\d+\.\s+/, "")
        );
        index++;
      }

      nodes.push(
        <ol
          key={index}
          className="my-5 list-decimal space-y-2.5 pl-7 text-slate-600 marker:font-bold marker:text-blue-600"
        >
          {items.map((item, i) => (
            <li key={i} className="pl-1 leading-7">
              {inline(item, baseUrl)}
            </li>
          ))}
        </ol>
      );

      continue;
    }

    // Regular paragraph
    nodes.push(
      <p
        key={index}
        className="my-4 text-[15px] leading-8 text-slate-600"
      >
        {inline(line, baseUrl)}
      </p>
    );

    index++;
  }

  return (
    <div className="markdown-content min-w-0 break-words">
      {nodes}
    </div>
  );
}

export default function ReadmeViewer({
  result,
  loading,
  error,
  owner = "",
  repo = "",
  branch = "",
  commitSha = "",
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summary, setSummary] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [copied, setCopied] = useState(false);
  const cacheRef = useRef(new Map());

  const cacheKey = `${owner}/${repo}@${commitSha || branch || "default"}`;

  const handleOpenSummary = useCallback(async () => {
    setModalOpen(true);
    setCopied(false);

    if (cacheRef.current.has(cacheKey)) {
      setSummary(cacheRef.current.get(cacheKey));
      setSummaryError("");
      setSummaryLoading(false);
      return;
    }

    if (!result?.content) {
      setSummaryError("No README content available to summarize.");
      return;
    }

    setSummaryLoading(true);
    setSummaryError("");
    setSummary("");

    try {
      const payload = await fetchReadmeSummary(owner, repo, {
        branch,
        commitSha,
        content: result.content,
      });

      if (payload?.summary) {
        cacheRef.current.set(cacheKey, payload.summary);
        setSummary(payload.summary);
      } else {
        throw new Error("No summary could be generated for this README.");
      }
    } catch (err) {
      setSummaryError(err.message || "Failed to generate AI summary.");
    } finally {
      setSummaryLoading(false);
    }
  }, [owner, repo, branch, commitSha, cacheKey, result?.content]);

  const handleCopy = () => {
    if (!summary) return;
    navigator.clipboard?.writeText(summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Close modal on Escape
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && modalOpen) {
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  if (loading) {
    return (
      <div className="overflow-hidden rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-7 flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>

        <div className="space-y-5">
          {["w-2/5", "w-full", "w-11/12", "w-4/5", "w-full", "w-3/4"].map(
            (width, index) => (
              <Skeleton
                key={index}
                className={`h-4 ${width}`}
              />
            )
          )}
        </div>
      </div>
    );
  }

  if (error || !result?.content) {
    return (
      <div className="rounded-[24px] border border-slate-200 bg-white p-8 shadow-sm">
        <EmptyState
          title="No README available"
          message={
            error ||
            "This repository doesn't contain a README.md file."
          }
        />
      </div>
    );
  }

  return (
    <>
      <article className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-[0_12px_40px_rgba(15,23,42,0.045)] transition-shadow duration-300 hover:shadow-[0_16px_45px_rgba(15,23,42,0.07)]">
        {/* README Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-slate-50/90 to-white px-5 py-5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-700 shadow-sm">
              <BookOpen size={20} />
            </div>

            <div>
              <h2 className="text-base font-bold tracking-tight text-slate-950">
                README
              </h2>

              <p className="mt-0.5 text-xs text-slate-500">
                Repository documentation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Summarize README button */}
            <button
              type="button"
              onClick={handleOpenSummary}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-blue-500/30 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Sparkles size={15} />
              Summarize README
            </button>

            {result.file?.htmlUrl && (
              <a
                href={result.file.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 shadow-sm transition-all hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
              >
                <Github size={15} />
                View on GitHub
                <ExternalLink size={13} />
              </a>
            )}
          </div>
        </div>

        {/* README Content */}
        <div className="px-5 py-7 sm:px-8 sm:py-9 lg:px-10">
          <Markdown
            content={result.content}
            baseUrl={result.file?.htmlUrl}
          />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <FileText size={14} />
            <span>Repository documentation</span>
          </div>

          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            DevDNA Viewer
          </span>
        </div>
      </article>

      {/* AI README Summary Modal */}
      {modalOpen && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="summary-modal-title"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="relative flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 id="summary-modal-title" className="text-sm font-extrabold text-slate-900">
                    AI README Summary
                  </h3>
                  <p className="text-[11px] font-medium text-slate-500">
                    {owner && repo ? `${owner}/${repo}` : "Repository documentation"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close summary modal"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {summaryLoading && (
                <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                    <Loader2 size={24} className="animate-spin" />
                  </div>
                  <p className="text-sm font-bold text-slate-800">Generating AI summary...</p>
                  <p className="max-w-xs text-xs text-slate-500">
                    Analyzing README structure, features, architecture, and setup instructions.
                  </p>
                </div>
              )}

              {summaryError && !summaryLoading && (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-600" />
                    <div className="flex-1">
                      <p className="text-xs font-bold text-red-900">Unable to generate summary</p>
                      <p className="mt-1 text-xs text-red-700">{summaryError}</p>
                      <button
                        type="button"
                        onClick={handleOpenSummary}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-700"
                      >
                        Try again
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {summary && !summaryLoading && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5 text-xs text-blue-800">
                    <span className="font-bold">AI Summary</span> · Concise summary based on the repository's README documentation.
                  </div>
                  <div className="prose prose-slate max-w-none text-xs leading-6 text-slate-700">
                    <Markdown content={summary} />
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex shrink-0 items-center justify-between border-t border-slate-100 bg-slate-50/80 px-6 py-3">
              {summary && !summaryLoading ? (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-200 hover:text-blue-700"
                >
                  {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copied ? "Copied to clipboard" : "Copy summary"}</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
