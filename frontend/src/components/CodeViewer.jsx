import {
  Check,
  Clipboard,
  ExternalLink,
  FileCode2,
  FileWarning,
  Code2,
} from "lucide-react";
import { useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";
import { ErrorState, Skeleton } from "./UIStates";

const LANGUAGE_BY_EXTENSION = {
  css: "css",
  html: "markup",
  htm: "markup",
  java: "java",
  js: "javascript",
  jsx: "jsx",
  json: "json",
  md: "markdown",
  py: "python",
  sh: "bash",
  ts: "typescript",
  tsx: "tsx",
  yml: "yaml",
  yaml: "yaml",
  xml: "markup",
  sql: "sql",
  go: "go",
  rs: "rust",
  php: "php",
  rb: "ruby",
  c: "c",
  cpp: "cpp",
  h: "c",
  hpp: "cpp",
  kt: "kotlin",
  swift: "swift",
  dart: "dart",
};

// Keep the code pane at a stable height. The parent workspace should use the
// same height so the explorer and code/preview column stay aligned.
const PANE_HEIGHT = "h-[62svh] min-h-[360px] max-h-[620px] sm:h-[72vh] sm:min-h-[520px] sm:max-h-[760px]";

function getLanguage(path = "") {
  const extension = path.split(".").pop()?.toLowerCase();
  return LANGUAGE_BY_EXTENSION[extension] || "text";
}

function getFileSize(content = "") {
  const bytes = new Blob([content]).size;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CodeViewer({ fileResult, loading, error, fillHeight = false }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const file = fileResult?.file;
  const content = fileResult?.content || "";
  const language = getLanguage(file?.path);
  const lineCount = content ? content.split(/\r?\n/).length : 0;
  const paneHeight = fillHeight ? "h-full min-h-0" : PANE_HEIGHT;
  const shell = `flex ${paneHeight} min-w-0 flex-col overflow-hidden bg-white`;

  async function copyCode() {
    if (!content) return;

    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setCopyError(false);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyError(true);
      window.setTimeout(() => setCopyError(false), 2200);
    }
  }

  if (loading) {
    return (
      <div className={`${shell}`} aria-busy="true">
        <div className="shrink-0 border-b border-slate-100 px-5 py-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-2 h-3 w-64 max-w-full" />
        </div>
        <div className="flex-1 space-y-4 overflow-hidden p-6">
          {["w-1/4", "w-4/5", "w-3/5", "w-11/12", "w-2/3", "w-4/5", "w-3/4", "w-5/6"].map(
            (width, index) => <Skeleton key={index} className={`h-4 ${width}`} />
          )}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`${shell} p-5`}>
        <div className="my-auto">
          <ErrorState title="File unavailable" message={error} />
        </div>
      </div>
    );
  }

  if (!fileResult) {
    return (
      <div className={`${shell} items-center justify-center px-6 py-12 text-center`}>
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
          <FileCode2 size={30} />
        </div>
        <h3 className="mt-5 text-lg font-bold text-slate-900">Select a source file</h3>
        <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
          Choose a file from the repository explorer to view its source code here.
        </p>
      </div>
    );
  }

  if (fileResult.isBinary || fileResult.isTooLarge || fileResult.isUnsupported) {
    return (
      <div className={`${shell} items-center justify-center px-6 py-12 text-center`}>
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <FileWarning size={29} />
        </div>
        <h3 className="mt-5 text-lg font-bold text-slate-900">File preview unavailable</h3>
        <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
          {fileResult.isTooLarge
            ? "This file exceeds the safe viewer size limit."
            : fileResult.isUnsupported
              ? "This file type cannot be displayed in the code viewer."
              : "This appears to be a binary file and cannot be displayed as text."}
        </p>
        {file?.htmlUrl && (
          <a
            href={file.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-700"
          >
            Open on GitHub <ExternalLink size={15} />
          </a>
        )}
      </div>
    );
  }

  return (
    <div className={`${shell}`}>
      {/* Fixed header: it does not scroll with the source code. */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Code2 size={19} />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-900">{file?.name || "Source file"}</h3>
            <p className="mt-1 truncate text-[11px] font-medium text-slate-400">
              {file?.path || "Repository source"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 sm:inline-flex">
            {language}
          </span>
          <button
            type="button"
            onClick={copyCode}
            disabled={!content}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${
              copied
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
            }`}
          >
            {copied ? <Check size={14} /> : <Clipboard size={14} />}
            {copied ? "Copied" : copyError ? "Copy failed" : "Copy code"}
          </button>
          {file?.htmlUrl && (
            <a
              href={file.htmlUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open file on GitHub"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
            >
              <ExternalLink size={15} />
            </a>
          )}
        </div>
      </div>

      {/* Both vertical and horizontal scrolling stay inside this pane. */}
      <div
        className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-[#0d1117]"
        aria-label="Source code"
      >
        <SyntaxHighlighter
          language={language}
          style={vscDarkPlus}
          showLineNumbers
          wrapLongLines={false}
          lineNumberStyle={{
            color: "#64748b",
            minWidth: "3.5em",
            paddingRight: "1.25em",
            userSelect: "none",
          }}
          customStyle={{
            display: "block",
            margin: 0,
            width: "max-content",
            minWidth: "100%",
            padding: "1rem",
            background: "#0d1117",
            fontSize: "12px",
            lineHeight: "1.8",
          }}
        >
          {content}
        </SyntaxHighlighter>
      </div>

      {/* Fixed footer: only the code region scrolls. */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#161b22] px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-3 text-[10px] font-medium text-slate-400">
          <span>{lineCount.toLocaleString()} lines</span>
          <span className="h-1 w-1 rounded-full bg-slate-600" />
          <span>{getFileSize(content)}</span>
        </div>
        <span className="text-[10px] font-semibold text-slate-500">DevDNA Code Viewer</span>
      </div>
    </div>
  );
}
