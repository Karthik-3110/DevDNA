import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileCode2,
  FileText,
  Folder,
  LoaderCircle,
} from "lucide-react";

import { getPreviewCapability } from "../lib/previewCapability";

const CODE_EXTENSIONS = new Set([
  "js", "jsx", "ts", "tsx", "json", "css", "html", "htm",
  "py", "java", "md", "yml", "yaml", "xml", "sql", "go",
  "rs", "php", "rb", "c", "cpp", "h", "hpp", "kt", "swift", "dart",
]);

function FileIcon({ name = "" }) {
  const extension = name.split(".").pop()?.toLowerCase();

  return CODE_EXTENSIONS.has(extension) ? (
    <FileCode2 size={16} className="shrink-0 text-blue-400" />
  ) : (
    <FileText size={16} className="shrink-0 text-slate-400" />
  );
}

function TreeItems({
  items = [],
  expandedPaths,
  directoryEntries,
  loadingPaths,
  selectedPath,
  onToggleFolder,
  onSelectFile,
  onDownloadFolder,
  depth = 0,
}) {
  return (
    <div className="space-y-0.5">
      {items.map((item) => {
        const isDirectory = item.type === "dir" || item.type === "directory";
        const isOpen = expandedPaths?.has(item.path);
        const isLoading = loadingPaths?.has(item.path);
        const children = directoryEntries?.[item.path] || [];
        const isSelected = selectedPath === item.path;
        const preview = isDirectory ? null : getPreviewCapability({ file: item });

        return (
          <div key={item.path} className="min-w-0">
            <div
              className={`group flex min-w-0 items-center rounded-lg transition-colors duration-150 ${
                isSelected
                  ? "bg-blue-500/20 text-white ring-1 ring-inset ring-blue-400/20"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  isDirectory
                    ? onToggleFolder?.(item.path)
                    : onSelectFile?.(item.path)
                }
                title={item.path}
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left text-[13px] leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400"
                style={{ paddingLeft: `${depth * 14 + 8}px` }}
              >
                {isDirectory ? (
                  isOpen ? (
                    <ChevronDown size={14} className="shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight size={14} className="shrink-0 text-slate-400" />
                  )
                ) : (
                  <span className="w-[14px] shrink-0" />
                )}

                {isDirectory ? (
                  <Folder
                    size={16}
                    className={`shrink-0 ${isOpen ? "text-amber-400" : "text-amber-500"}`}
                  />
                ) : (
                  <FileIcon name={item.name} />
                )}

                <span className="min-w-0 flex-1 truncate">{item.name}</span>

                {isLoading ? (
                  <LoaderCircle
                    size={14}
                    className="ml-1 shrink-0 animate-spin text-blue-300"
                    aria-label="Loading folder"
                  />
                ) : !isDirectory && preview?.supported ? (
                  <Eye
                    size={13}
                    className="ml-1 shrink-0 text-blue-300"
                    aria-label="Preview supported"
                  />
                ) : null}
              </button>

              {isDirectory && onDownloadFolder && (
                <button
                  type="button"
                  onClick={() => onDownloadFolder(item.path)}
                  title={`Download ${item.name}`}
                  aria-label={`Download folder ${item.name}`}
                  className="mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 opacity-0 transition hover:bg-slate-700 hover:text-white focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 group-hover:opacity-100"
                >
                  <Download size={13} />
                </button>
              )}
            </div>

            {isDirectory && isOpen && (
              <div className="mt-0.5">
                {isLoading && children.length === 0 ? (
                  <div
                    className="flex items-center gap-2 py-2 text-xs text-slate-500"
                    style={{ paddingLeft: `${(depth + 1) * 14 + 26}px` }}
                  >
                    <LoaderCircle size={12} className="animate-spin" />
                    Loading folder...
                  </div>
                ) : children.length > 0 ? (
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
                ) : !isLoading ? (
                  <p
                    className="py-1.5 text-[11px] text-slate-600"
                    style={{ paddingLeft: `${(depth + 1) * 14 + 26}px` }}
                  >
                    Empty folder
                  </p>
                ) : null}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function FileTree(props) {
  const {
    items = [],
    loading = false,
    error = "",
  } = props;

  if (loading) {
    return (
      <div className="space-y-2 p-2" aria-label="Loading repository files" aria-busy="true">
        {["w-4/5", "w-3/5", "w-11/12", "w-2/3", "w-4/5", "w-1/2"].map((width, index) => (
          <div key={index} className={`h-8 animate-pulse rounded-lg bg-slate-800/90 ${width}`} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="m-2 rounded-lg border border-red-400/20 bg-red-500/10 p-3">
        <p className="text-xs leading-5 text-red-300">{error}</p>
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="px-3 py-8 text-center">
        <Folder size={22} className="mx-auto text-slate-600" />
        <p className="mt-2 text-xs font-medium text-slate-400">
          This repository is empty.
        </p>
      </div>
    );
  }

  return <TreeItems {...props} items={items} />;
}
