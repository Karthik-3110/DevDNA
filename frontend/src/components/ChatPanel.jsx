import {
  AlertCircle,
  Bot,
  Check,
  Copy,
  Database,
  FileCode2,
  Loader2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  deleteChatConversation,
  fetchChatConversation,
  fetchChatConversations,
  fetchChatStatus,
  renameChatConversation,
  streamChatMessage,
} from "../lib/githubApi";

const STARTER_PROMPTS = [
  "How does this repository work end-to-end?",
  "What are the main modules and architecture layers?",
  "Which dependencies and APIs does this project rely on?",
  "How do I set up and run this project locally?",
];

function getSessionId() {
  try {
    const key = "devdna:chat:session";
    let id = window.localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID?.() || `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      window.localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return "";
  }
}

function activeStorageKey(owner, repo, branch) {
  return `devdna:chat:active:${owner}/${repo}:${branch}`;
}

/* =========================================================================
   MARKDOWN & SYNTAX-HIGHLIGHTED CODE BLOCK RENDERER
   ========================================================================= */

function CodeBlock({ language, code }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-700/80 bg-[#1e1e1e] shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-700/80 bg-[#252526] px-3.5 py-1.5 text-[11px] text-slate-300">
        <span className="font-mono font-semibold lowercase">{language || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-300 transition hover:bg-slate-700 hover:text-white"
        >
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <SyntaxHighlighter
        language={language || "text"}
        style={vscDarkPlus}
        customStyle={{
          margin: 0,
          padding: "0.85rem 1rem",
          fontSize: "0.78rem",
          lineHeight: "1.55",
          background: "#1e1e1e",
        }}
        wrapLongLines
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

function renderInline(text) {
  const parts = String(text || "").split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] font-semibold text-blue-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function ChatMarkdown({ content }) {
  const blocks = useMemo(() => {
    const raw = String(content || "");
    const segments = [];
    const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = fenceRegex.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: "text", value: raw.slice(lastIndex, match.index) });
      }
      segments.push({
        type: "code",
        language: match[1] || "text",
        value: match[2].replace(/\n$/, ""),
      });
      lastIndex = fenceRegex.lastIndex;
    }

    if (lastIndex < raw.length) {
      segments.push({ type: "text", value: raw.slice(lastIndex) });
    }
    return segments;
  }, [content]);

  return (
    <div className="space-y-2 text-[13.5px] leading-6 text-slate-700">
      {blocks.map((seg, idx) => {
        if (seg.type === "code") {
          return <CodeBlock key={idx} language={seg.language} code={seg.value} />;
        }
        const lines = seg.value.split(/\r?\n/);
        return (
          <div key={idx} className="space-y-1.5">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1" />;
              if (/^###\s+/.test(trimmed)) {
                return (
                  <h4 key={lIdx} className="pt-1 text-sm font-extrabold text-slate-900">
                    {renderInline(trimmed.replace(/^###\s+/, ""))}
                  </h4>
                );
              }
              if (/^##\s+/.test(trimmed)) {
                return (
                  <h3 key={lIdx} className="pt-1.5 text-[15px] font-extrabold text-slate-950">
                    {renderInline(trimmed.replace(/^##\s+/, ""))}
                  </h3>
                );
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                    <span>{renderInline(trimmed.replace(/^[-*]\s+/, ""))}</span>
                  </div>
                );
              }
              if (/^\d+\.\s+/.test(trimmed)) {
                const num = trimmed.match(/^(\d+\.)\s+/)[1];
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span className="shrink-0 font-bold text-blue-700">{num}</span>
                    <span>{renderInline(trimmed.replace(/^\d+\.\s+/, ""))}</span>
                  </div>
                );
              }
              return <p key={lIdx}>{renderInline(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}

/* =========================================================================
   CHAT PANEL COMPONENT
   ========================================================================= */

export default function ChatPanel({ owner, repo, branch, onViewCode }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [conversations, setConversations] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [indexStatus, setIndexStatus] = useState({ status: "queued", stage: "", fileCount: 0, chunkCount: 0, indexedChunks: 0 });
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingStage, setStreamingStage] = useState("");
  const [error, setError] = useState("");

  const [editingId, setEditingId] = useState("");
  const [editingTitle, setEditingTitle] = useState("");

  const scrollRef = useRef(null);
  const abortRef = useRef(null);
  const sessionId = useMemo(() => getSessionId(), []);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, streaming, scrollToBottom]);

  // Poll RAG index status until ready
  const pollIndexStatus = useCallback(
    async (retry = false) => {
      if (!owner || !repo || !branch) return;
      try {
        const data = await fetchChatStatus(owner, repo, branch, { retry });
        setIndexStatus(data);
        return data;
      } catch {
        return null;
      }
    },
    [owner, repo, branch]
  );

  useEffect(() => {
    if (!owner || !repo || !branch) return undefined;
    let live = true;
    let timer = null;

    const checkStatus = async () => {
      const data = await pollIndexStatus(false);
      if (!live || !data) return;
      if (data.status !== "ready" && data.status !== "failed") {
        timer = window.setTimeout(checkStatus, 1500);
      }
    };

    checkStatus();
    return () => {
      live = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [owner, repo, branch, pollIndexStatus]);

  // Load conversation list & restore active conversation for this repo+branch
  const loadConversations = useCallback(async () => {
    if (!owner || !repo || !branch) return;
    setHistoryLoading(true);
    try {
      const list = await fetchChatConversations(owner, repo, branch);
      setConversations(list);

      let savedId = "";
      try {
        savedId = window.localStorage.getItem(activeStorageKey(owner, repo, branch)) || "";
      } catch {
        savedId = "";
      }

      if (savedId && list.some((c) => c.conversationId === savedId)) {
        setActiveId(savedId);
        setMessagesLoading(true);
        const convo = await fetchChatConversation(owner, repo, savedId);
        setMessages(convo.messages || []);
      } else {
        setActiveId("");
        setMessages([]);
      }
    } catch {
      // Keep UI usable even if history list fails
    } finally {
      setHistoryLoading(false);
      setMessagesLoading(false);
    }
  }, [owner, repo, branch]);

  useEffect(() => {
    setError("");
    loadConversations();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadConversations]);

  const selectConversation = async (conversationId) => {
    if (!conversationId || conversationId === activeId) return;
    setError("");
    setActiveId(conversationId);
    try {
      window.localStorage.setItem(activeStorageKey(owner, repo, branch), conversationId);
    } catch {
      // Ignore storage errors
    }
    setMessagesLoading(true);
    try {
      const convo = await fetchChatConversation(owner, repo, conversationId);
      setMessages(convo.messages || []);
    } catch (err) {
      setError(err?.message || "Unable to load conversation.");
    } finally {
      setMessagesLoading(false);
    }
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setError("");
    setActiveId("");
    setMessages([]);
    try {
      window.localStorage.removeItem(activeStorageKey(owner, repo, branch));
    } catch {
      // Ignore storage errors
    }
  };

  const handleRenameSubmit = async (conversationId) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingId("");
      return;
    }
    try {
      const updated = await renameChatConversation(owner, repo, branch, conversationId, trimmed);
      setConversations((prev) =>
        prev.map((c) => (c.conversationId === conversationId ? { ...c, title: updated.title } : c))
      );
    } catch (err) {
      setError(err?.message || "Failed to rename conversation.");
    } finally {
      setEditingId("");
    }
  };

  const handleDeleteConversation = async (e, conversationId) => {
    e.stopPropagation();
    try {
      await deleteChatConversation(owner, repo, branch, conversationId);
      setConversations((prev) => prev.filter((c) => c.conversationId !== conversationId));
      if (activeId === conversationId) {
        handleNewChat();
      }
    } catch (err) {
      setError(err?.message || "Failed to delete conversation.");
    }
  };

  const sendMessage = async (textOverride = "") => {
    const question = (textOverride || input).trim();
    if (!question || streaming) return;

    setError("");
    if (!textOverride) setInput("");

    const userMsg = { role: "user", content: question };
    const placeholderAssistant = { role: "assistant", content: "", sources: [], streaming: true };

    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
    setStreaming(true);
    setStreamingStage("Preparing repository context...");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let accumulated = "";
      const result = await streamChatMessage(
        owner,
        repo,
        {
          branch,
          question,
          conversationId: activeId,
          sessionId,
        },
        {
          signal: controller.signal,
          onStatus: (statusUpdate) => {
            setIndexStatus((prev) => ({ ...prev, ...statusUpdate }));
            if (statusUpdate.chunkCount > 0 && statusUpdate.indexedChunks < statusUpdate.chunkCount) {
              setStreamingStage(
                `${statusUpdate.stage || "Indexing"} (${statusUpdate.indexedChunks}/${statusUpdate.chunkCount} chunks)`
              );
            } else if (statusUpdate.stage) {
              setStreamingStage(statusUpdate.stage);
            }
          },
          onToken: (token) => {
            accumulated += token;
            setMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role === "assistant") {
                next[next.length - 1] = { ...last, content: accumulated };
              }
              return next;
            });
          },
          onDone: (meta) => {
            setMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role === "assistant") {
                next[next.length - 1] = {
                  ...last,
                  content: accumulated || last.content,
                  sources: meta.sources || [],
                  actions: meta.actions || [],
                  streaming: false,
                };
              }
              return next;
            });
          },
        }
      );

      if (result?.indexing) {
        setMessages((prev) => prev.slice(0, -1));
        setError(result.message || "Repository source is still indexing. Please try again in a few seconds.");
        return;
      }

      if (result?.conversationId) {
        setActiveId(result.conversationId);
        try {
          window.localStorage.setItem(activeStorageKey(owner, repo, branch), result.conversationId);
        } catch {
          // Ignore storage errors
        }
        // Refresh sidebar list so new auto-titled conversation appears immediately
        const list = await fetchChatConversations(owner, repo, branch).catch(() => null);
        if (list) setConversations(list);
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      setMessages((prev) => prev.slice(0, -1));
      setError(err?.message || "Failed to get response from Gemini.");
    } finally {
      setStreaming(false);
      setStreamingStage("");
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => (c.title || "").toLowerCase().includes(q));
  }, [conversations, searchQuery]);

  const activeTitle = useMemo(() => {
    const found = conversations.find((c) => c.conversationId === activeId);
    return found?.title || "New Repository Chat";
  }, [conversations, activeId]);

  return (
    <section className="mt-6 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
      <div className="flex h-[680px] flex-col lg:flex-row">
        {/* Conversation History Sidebar */}
        {sidebarOpen && (
          <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/80 lg:w-72 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 p-3.5">
              <button
                type="button"
                onClick={handleNewChat}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0B1735] px-3.5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700"
              >
                <Plus size={15} />
                New Chat
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Hide chat sidebar"
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-200/70 lg:hidden"
              >
                <PanelLeftClose size={16} />
              </button>
            </div>

            <div className="p-3">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 pb-3">
              {historyLoading ? (
                <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                  <Loader2 size={16} className="mr-2 animate-spin" />
                  Loading history...
                </div>
              ) : filteredConversations.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-slate-400">
                  {searchQuery ? "No matching conversations." : "No saved chats for this branch yet."}
                </p>
              ) : (
                <ul className="space-y-1">
                  {filteredConversations.map((convo) => {
                    const isActive = convo.conversationId === activeId;
                    const isEditing = editingId === convo.conversationId;
                    return (
                      <li key={convo.conversationId}>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => !isEditing && selectConversation(convo.conversationId)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !isEditing) selectConversation(convo.conversationId);
                          }}
                          className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs transition ${
                            isActive
                              ? "bg-blue-50 font-bold text-blue-900 ring-1 ring-blue-200"
                              : "text-slate-700 hover:bg-slate-200/60"
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <MessageSquare size={14} className={isActive ? "shrink-0 text-blue-600" : "shrink-0 text-slate-400"} />
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingTitle}
                                autoFocus
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleRenameSubmit(convo.conversationId);
                                  if (e.key === "Escape") setEditingId("");
                                }}
                                onBlur={() => handleRenameSubmit(convo.conversationId)}
                                className="w-full rounded border border-blue-400 bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-900 focus:outline-none"
                              />
                            ) : (
                              <span className="truncate">{convo.title}</span>
                            )}
                          </div>

                          {!isEditing && (
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                              <button
                                type="button"
                                aria-label="Rename conversation"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingId(convo.conversationId);
                                  setEditingTitle(convo.title || "");
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-white hover:text-blue-700"
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete conversation"
                                onClick={(e) => handleDeleteConversation(e, convo.conversationId)}
                                className="rounded p-1 text-slate-400 hover:bg-white hover:text-red-600"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        )}

        {/* Main Conversation Area */}
        <div className="flex min-w-0 flex-1 flex-col bg-white">
          {/* Chat Top Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                aria-label="Toggle chat history"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50"
              >
                {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              </button>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-extrabold text-slate-900">{activeTitle}</h3>
                <p className="truncate text-[11px] text-slate-500">
                  {owner}/{repo} · <span className="font-mono">{branch}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  indexStatus.status === "ready"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : indexStatus.status === "failed"
                    ? "border-amber-200 bg-amber-50 text-amber-700"
                    : "border-blue-200 bg-blue-50 text-blue-700"
                }`}
              >
                {indexStatus.status !== "ready" && indexStatus.status !== "failed" ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Database size={12} />
                )}
                {indexStatus.status === "ready"
                  ? `Indexed (${indexStatus.fileCount || 0} files)`
                  : indexStatus.status === "failed"
                  ? "Index unavailable"
                  : indexStatus.chunkCount > 0
                  ? `Indexing (${indexStatus.indexedChunks || 0}/${indexStatus.chunkCount})`
                  : indexStatus.stage || "Indexing repo..."}
              </span>
              {indexStatus.status === "failed" && (
                <button
                  type="button"
                  onClick={() => pollIndexStatus(true)}
                  className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100"
                >
                  Retry
                </button>
              )}
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            {messagesLoading ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">
                <Loader2 size={18} className="mr-2 animate-spin text-blue-600" />
                Restoring conversation...
              </div>
            ) : messages.length === 0 ? (
              <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0B1735] to-blue-700 text-white shadow-md">
                  <Sparkles size={22} />
                </div>
                <h4 className="mt-4 text-lg font-extrabold text-slate-900">
                  Ask anything about {repo}
                </h4>
                <p className="mt-1.5 max-w-md text-xs leading-5 text-slate-500">
                  Powered by Google Gemini and DevDNA&apos;s repository index. Ask about architecture, routes, functions, dependencies, or setup.
                </p>
                <div className="mt-6 grid w-full gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-left text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-900"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-5">
                {messages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {msg.role === "assistant" && (
                      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B1735] to-blue-700 text-white shadow-xs">
                        <Bot size={16} />
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                        msg.role === "user"
                          ? "bg-[#0B1735] text-white shadow-xs"
                          : "border border-slate-200/80 bg-slate-50/60 text-slate-800"
                      }`}
                    >
                      {msg.role === "user" ? (
                        <p className="whitespace-pre-wrap text-[13.5px] leading-6">{msg.content}</p>
                      ) : msg.content ? (
                        <ChatMarkdown content={msg.content} />
                      ) : (
                        <div className="flex items-center gap-2 py-1 text-xs text-slate-500">
                          <Loader2 size={14} className="animate-spin text-blue-600" />
                          <span>{streamingStage || "Analyzing repository context..."}</span>
                        </div>
                      )}
                    </div>

                    {msg.role === "user" && (
                      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-700">
                        <User size={16} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700 sm:mx-8">
              <div className="flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError("")}
                aria-label="Dismiss error"
                className="rounded p-0.5 hover:bg-red-100"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Fixed Bottom Composer */}
          <div className="border-t border-slate-100 bg-white px-4 py-3 sm:px-8">
            <div className="mx-auto flex max-w-3xl items-end gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-2 focus-within:border-blue-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={`Ask a question about ${repo}... (Enter to send, Shift+Enter for new line)`}
                className="max-h-36 min-h-[38px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => sendMessage()}
                disabled={!input.trim() || streaming}
                aria-label="Send message"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#0B1735] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {streaming ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                <span>Send</span>
              </button>
            </div>
            <p className="mt-1.5 text-center text-[11px] text-slate-400">
              Grounded in indexed files &amp; architecture · Powered by Google Gemini
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
