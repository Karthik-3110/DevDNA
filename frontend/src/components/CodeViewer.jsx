import { Check, Clipboard, ExternalLink, FileCode2, FileWarning } from "lucide-react";
import { useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";
import { ErrorState, Skeleton } from "./UIStates";

const LANGUAGE_BY_EXTENSION = {
  css: "css", html: "markup", htm: "markup", java: "java", js: "javascript", jsx: "jsx", json: "json", md: "markdown", py: "python", sh: "bash", ts: "typescript", tsx: "tsx", yml: "yaml", yaml: "yaml",
};

function getLanguage(path) {
  const extension = path.split(".").pop()?.toLowerCase();
  return LANGUAGE_BY_EXTENSION[extension] || "text";
}

export default function CodeViewer({ fileResult, loading, error }) {
  const [copied, setCopied] = useState(false);
  const file = fileResult?.file;

  async function copyCode() {
    if (!fileResult?.content) return;
    await navigator.clipboard.writeText(fileResult.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  if (loading) return <div className="space-y-3 p-5">{["w-1/4", "w-4/5", "w-3/5", "w-11/12", "w-2/3", "w-4/5"].map((width, index) => <Skeleton key={index} className={`h-5 ${width}`} />)}</div>;
  if (error) return <div className="p-5"><ErrorState title="File unavailable" message={error} /></div>;
  if (!fileResult) return <div className="flex min-h-72 flex-col items-center justify-center bg-[#0d1117] p-6 text-center"><FileCode2 size={28} className="text-blue-300" /><p className="mt-3 font-semibold text-slate-100">Choose a source file</p><p className="mt-1 text-sm text-slate-400">Select a file from the explorer to view its code.</p></div>;

  if (fileResult.isBinary || fileResult.isTooLarge || fileResult.isUnsupported) {
    return (
      <div className="flex min-h-72 flex-col items-center justify-center gap-3 p-8 text-center">
        <FileWarning className="text-blue-700" size={32} />
        <p className="font-semibold text-slate-900">This file cannot be displayed as text.</p>
        <p className="max-w-sm text-sm text-slate-500">{fileResult.isTooLarge ? "It is larger than the safe viewer limit." : fileResult.isUnsupported ? "GitHub returned a file type that this viewer does not support." : "It appears to be a binary file."}</p>
        <a href={file.htmlUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"><ExternalLink size={15} /> Open on GitHub</a>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 bg-[#161b22] px-4 py-3">
        <div className="min-w-0"><p className="truncate font-semibold text-slate-900">{file.name}</p><p className="truncate text-xs text-slate-500">{file.path} · {getLanguage(file.path)}</p></div>
        <button type="button" onClick={copyCode} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-slate-700">
          {copied ? <Check size={15} className="text-emerald-600" /> : <Clipboard size={15} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="max-h-[64vh] overflow-auto bg-[#0d1117] text-sm">
        <SyntaxHighlighter language={getLanguage(file.path)} style={vscDarkPlus} showLineNumbers wrapLongLines={false} lineNumberStyle={{ color: "#64748b", minWidth: "3em", paddingRight: "1.25em" }} customStyle={{ margin: 0, minWidth: "max-content", padding: "1.25rem", background: "#0d1117" }}>
          {fileResult.content}
        </SyntaxHighlighter>
      </div>
    </div>
  );
}
