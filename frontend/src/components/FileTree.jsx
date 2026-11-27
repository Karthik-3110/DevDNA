import { ChevronDown, ChevronRight, Download, Eye, FileCode2, FileText, Folder, LoaderCircle } from "lucide-react";
import { getPreviewCapability } from "../lib/previewCapability";

function FileIcon({ name }) {
  const extension = name.split(".").pop()?.toLowerCase();
  return ["js", "jsx", "ts", "tsx", "json", "css", "html", "py", "java", "md"].includes(extension)
    ? <FileCode2 size={16} className="text-blue-600" />
    : <FileText size={16} className="text-slate-500" />;
}

function TreeItems({ items, expandedPaths, directoryEntries, loadingPaths, selectedPath, onToggleFolder, onSelectFile, onDownloadFolder, depth = 0 }) {
  return items.map((item) => {
    const isDirectory = item.type === "dir";
    const isOpen = expandedPaths.has(item.path);
    const children = directoryEntries[item.path] || [];
    const preview = getPreviewCapability({ file: item });

    return (
      <div key={item.path}>
        <div className={`group flex w-full items-center rounded-lg text-sm transition hover:bg-slate-800 ${
            selectedPath === item.path ? "bg-blue-500/20 text-blue-100" : "text-slate-300"
          }`} style={{ paddingLeft: `${depth * 16 + 8}px` }}>
          <button type="button" onClick={() => (isDirectory ? onToggleFolder(item.path) : onSelectFile(item.path))} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left">
            {isDirectory ? (isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />) : <span className="w-[15px]" />}
            {isDirectory ? <Folder size={16} className="text-amber-500" /> : <FileIcon name={item.name} />}
            <span className="min-w-0 truncate">{item.name}</span>
            {!isDirectory && preview.supported && <Eye size={13} className="ml-auto shrink-0 text-blue-300" aria-label="May support preview" />}
            {loadingPaths.has(item.path) && <LoaderCircle size={14} className="ml-auto animate-spin text-blue-600" />}
          </button>
          {isDirectory && <button type="button" onClick={() => onDownloadFolder?.(item.path)} title={`Download ${item.name}`} className="mr-1 hidden rounded p-1.5 text-slate-400 hover:bg-slate-700 hover:text-white group-hover:block"><Download size={14} /></button>}
        </div>
        {isDirectory && isOpen && children.length > 0 && (
          <TreeItems
            items={children}
            expandedPaths={expandedPaths}
            directoryEntries={directoryEntries}
            loadingPaths={loadingPaths}
            selectedPath={selectedPath}
            onToggleFolder={onToggleFolder}
            onSelectFile={onSelectFile}
            onDownloadFolder={onDownloadFolder}
            depth={depth + 1}
          />
        )}
      </div>
    );
  });
}

export default function FileTree(props) {
  const { items, loading, error } = props;
  if (loading) return <div className="space-y-3 p-4">{[1, 2, 3, 4, 5].map((item) => <div key={item} className="h-8 animate-pulse rounded-lg bg-slate-800" />)}</div>;
  if (error) return <p className="p-4 text-sm text-red-300">{error}</p>;
  if (!items.length) return <p className="p-4 text-sm text-slate-400">This repository is empty.</p>;
  return <TreeItems {...props} />;
}
