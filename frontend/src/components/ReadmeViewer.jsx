import { BookOpen, ExternalLink } from "lucide-react";
import { useMemo } from "react";
import { EmptyState, Skeleton } from "./UIStates";

function resolveMarkdownUrl(value, baseUrl, raw = false) {
  if (!baseUrl || /^(https?:|mailto:|#)/i.test(value)) return value;
  try { return new URL(value, raw ? baseUrl.replace("/blob/", "/raw/") : baseUrl).toString(); } catch { return value; }
}

function inline(value, baseUrl) {
  const chunks = String(value).split(/(`[^`]+`|\[[^\]]+\]\([^\s)]+\))/g);
  return chunks.map((chunk, index) => {
    if (chunk.startsWith("`") && chunk.endsWith("`")) return <code key={index} className="rounded bg-slate-100 px-1.5 py-0.5 text-[.9em] text-slate-800">{chunk.slice(1, -1)}</code>;
    const link = chunk.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
    if (link) return <a key={index} href={resolveMarkdownUrl(link[2], baseUrl)} target="_blank" rel="noreferrer" className="font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900">{link[1]}</a>;
    return chunk;
  });
}

function Markdown({ content, baseUrl }) {
  const blocks = useMemo(() => String(content || "").split(/\r?\n/), [content]);
  const nodes = [];
  for (let index = 0; index < blocks.length;) {
    const line = blocks[index];
    if (line.startsWith("```")) {
      const language = line.slice(3).trim(); const code = []; index += 1;
      while (index < blocks.length && !blocks[index].startsWith("```")) code.push(blocks[index++]);
      nodes.push(<pre key={index} className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-sm leading-6 text-slate-100"><code data-language={language}>{code.join("\n")}</code></pre>); index += 1; continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) { const Tag = `h${heading[1].length}`; nodes.push(<Tag key={index} className={heading[1].length === 1 ? "mt-8 text-3xl font-bold tracking-tight text-slate-950" : heading[1].length === 2 ? "mt-7 text-2xl font-bold text-slate-900" : "mt-6 text-lg font-bold text-slate-900"}>{inline(heading[2], baseUrl)}</Tag>); index += 1; continue; }
    if (/^[-*+]\s+/.test(line)) { const items = []; while (index < blocks.length && /^[-*+]\s+/.test(blocks[index])) items.push(blocks[index++].replace(/^[-*+]\s+/, "")); nodes.push(<ul key={index} className="my-4 list-disc space-y-2 pl-6 text-slate-600">{items.map((item, itemIndex) => <li key={itemIndex}>{inline(item, baseUrl)}</li>)}</ul>); continue; }
    if (/^\|/.test(line) && blocks[index + 1]?.includes("---")) { const header = line.split("|").filter(Boolean); index += 2; const rows = []; while (index < blocks.length && /^\|/.test(blocks[index])) rows.push(blocks[index++].split("|").filter(Boolean)); nodes.push(<div key={index} className="my-5 overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-100"> <tr>{header.map((item, itemIndex) => <th key={itemIndex} className="px-3 py-2 font-semibold text-slate-800">{inline(item.trim(), baseUrl)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="border-b border-slate-100">{row.map((item, itemIndex) => <td key={itemIndex} className="px-3 py-2 text-slate-600">{inline(item.trim(), baseUrl)}</td>)}</tr>)}</tbody></table></div>); continue; }
    if (!line.trim()) { index += 1; continue; }
    const image = line.match(/^!\[([^\]]*)\]\(([^\s)]+)\)$/);
    if (image) { nodes.push(<img key={index} src={resolveMarkdownUrl(image[2], baseUrl, true)} alt={image[1]} className="my-5 max-w-full rounded-xl border border-slate-200" />); index += 1; continue; }
    nodes.push(<p key={index} className="my-3 leading-7 text-slate-600">{inline(line, baseUrl)}</p>); index += 1;
  }
  return <div className="markdown-content">{nodes}</div>;
}

export default function ReadmeViewer({ result, loading, error }) {
  if (loading) return <div className="space-y-4 p-6">{["w-2/5", "w-full", "w-11/12", "w-4/5"].map((width) => <Skeleton key={width} className={`h-5 ${width}`} />)}</div>;
  if (error || !result) return <EmptyState title="No README available" message={error || "This repository doesn't contain a README.md file."} />;
  return <article className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-[0_14px_34px_rgba(15,23,42,0.05)] sm:p-8"><div className="mb-6 flex items-center justify-between border-b border-slate-100 pb-4"><div className="flex items-center gap-2"><BookOpen className="text-blue-700" size={19} /><h2 className="font-bold text-slate-950">README</h2></div>{result.file?.htmlUrl && <a href={result.file.htmlUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900">GitHub <ExternalLink size={14} /></a>}</div><Markdown content={result.content} baseUrl={result.file?.htmlUrl} /></article>;
}
