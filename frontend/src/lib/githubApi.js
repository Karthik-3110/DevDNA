const LOCAL_API_BASE_URL = "http://localhost:5000";
const DEPLOYED_API_BASE_URL = "https://devdna-1.onrender.com";
// Old backend deployment, kept as a fallback if the new one is unreachable.
const FALLBACK_API_BASE_URL = "https://devdna.onrender.com";

// A local UI should always use the local API. This prevents a production URL
// left in a developer's .env file from silently sending local testing traffic
// to the deployed backend. The deployed build receives its API URLs from
// VITE_API_BASE_URL in Render (see render.yaml), which may list several
// comma-separated URLs. Configured URLs are tried in order, then the new
// backend, then the old backend kept as a fallback (see fetchApi below).
const isLocalBrowser =
  typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname);

function normalizeBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function parseBaseUrls(value) {
  return String(value || "")
    .split(",")
    .map(normalizeBaseUrl)
    .filter(Boolean);
}

const configuredApiBaseUrls = parseBaseUrls(import.meta.env?.VITE_API_BASE_URL);
const API_BASE_URLS = isLocalBrowser
  ? [LOCAL_API_BASE_URL]
  : [...new Set([...configuredApiBaseUrls, DEPLOYED_API_BASE_URL, FALLBACK_API_BASE_URL])];
// Primary backend URL, used for direct links (e.g. file downloads) that
// cannot retry against a fallback.
const API_BASE_URL = API_BASE_URLS[0];

function isRetryableResponse(response) {
  // Gateway/unavailable responses, e.g. a suspended or cold-starting Render
  // service. Real API errors (4xx, or a 500 with an error payload) from a
  // reachable backend are returned as-is instead of being retried elsewhere.
  return response.status === 502 || response.status === 503 || response.status === 504;
}

async function fetchApi(pathname, init = {}) {
  let lastError;
  for (let index = 0; index < API_BASE_URLS.length; index += 1) {
    const isLastBackend = index === API_BASE_URLS.length - 1;
    try {
      const response = await fetch(`${API_BASE_URLS[index]}${pathname}`, init);
      if (!isLastBackend && isRetryableResponse(response)) continue;
      return response;
    } catch (error) {
      // An aborted signal (caller cancellation or the request timeout in
      // requestApi) cannot be retried against another backend.
      if (error?.name === "AbortError" || isLastBackend) throw error;
      lastError = error;
    }
  }
  throw lastError || new Error("Request failed");
}
const responseCache = new Map();
const inFlight = new Map();

function cacheDuration(pathname) {
  if (/^\/api\/users\/[^/?]+(?:\?|$)/.test(pathname)) return 30_000;
  if (/\/sync(?:\?|$)/.test(pathname)) return 5_000;
  if (/\/branches(?:\?|$)/.test(pathname)) return 30 * 60_000;
  if (/\/contents|\/architecture/.test(pathname)) return 60 * 60_000;
  if (/\/preview/.test(pathname)) return 15 * 60_000;
  return 15 * 60_000;
}
function markStale(payload) {
  if (payload && typeof payload === "object") Object.defineProperty(payload, "__devdnaStale", { value: true, enumerable: false });
  return payload;
}
function cachePayload(key, payload, duration) { responseCache.set(key, { payload, freshUntil: Date.now() + duration, staleUntil: Date.now() + duration * 4 }); }

export const repositoryDownloadUrl = (owner, repo, kind, parameters = {}) =>
  `${API_BASE_URL}/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/download${kind ? `/${kind}` : ""}${queryString(parameters)}`;

async function requestApi(pathname, { signal, force = false } = {}) {
  const key = pathname;
  const cached = responseCache.get(key);
  if (!force && cached?.freshUntil > Date.now()) return cached.payload;
  if (!force && inFlight.has(key)) return inFlight.get(key);

  const timeoutController = new AbortController();
  const timeout = window.setTimeout(() => timeoutController.abort(), 15_000);
  const requestSignal = signal && typeof AbortSignal.any === "function"
    ? AbortSignal.any([signal, timeoutController.signal])
    : timeoutController.signal;
  const request = fetchApi(pathname, { signal: requestSignal })
    .then(async (response) => {
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const error = new Error(payload?.message || "Request failed");
        error.response = { status: response.status, data: payload };
        error.retryAt = payload?.retryAt || "";
        throw error;
      }
      cachePayload(key, payload, cacheDuration(pathname));
      return payload;
    })
    .catch((error) => {
      // Stale data keeps navigation usable while the backend is waiting for a
      // GitHub reset; it is explicitly marked for consumers that display it.
      if (!force && cached?.staleUntil > Date.now() && error.name !== "AbortError") return markStale(cached.payload);
      if (error.name === "AbortError" && timeoutController.signal.aborted) throw new Error("The backend request timed out. Please try again.");
      throw error;
    })
    .finally(() => { window.clearTimeout(timeout); inFlight.delete(key); });
  inFlight.set(key, request);
  return request;
}

function queryString(parameters) {
  const query = new URLSearchParams(Object.entries(parameters).filter(([, value]) => value !== undefined && value !== null && value !== ""));
  return query.size ? `?${query.toString()}` : "";
}

export function isStaleResponse(value) { return Boolean(value?.__devdnaStale); }
export function clearGitHubClientCache(prefix = "") { [...responseCache.keys()].filter((key) => key.startsWith(prefix)).forEach((key) => responseCache.delete(key)); }
export function mapProfileToCard(profile) {
  const blogRaw = String(profile?.blog || "").trim();
  const blog = !blogRaw ? "" : /^https?:\/\//i.test(blogRaw) ? blogRaw : `https://${blogRaw}`;
  const socialAccounts = Array.isArray(profile?.socialAccounts)
    ? profile.socialAccounts
        .map((item) => ({
          provider: String(item?.provider || "link").trim().toLowerCase(),
          url: String(item?.url || "").trim(),
        }))
        .filter((item) => /^https?:\/\//i.test(item.url))
    : [];

  return {
    githubId: profile?.githubId || undefined,
    avatar: profile?.avatar_url || "",
    name: profile?.name || profile?.login || "Unknown Developer",
    username: profile?.login || "",
    profileUrl: profile?.html_url || "",
    bio: profile?.bio || "No bio available for this GitHub profile.",
    blog,
    location: profile?.location || "",
    company: profile?.company || "",
    twitterUsername: profile?.twitterUsername || "",
    socialAccounts,
    repos: Number(profile?.repoCount || 0),
    followers: Number(profile?.followers || 0),
    following: Number(profile?.following || 0),
    topSkill: profile?.topSkill || "Unknown",
    engineeringDNA: profile?.dna || "Full Stack Developer",
    topLanguages: Array.isArray(profile?.topLanguages) ? profile.topLanguages : [],
    activityScore: Number(profile?.activityScore || 0),
    cacheStale: Boolean(profile?.cache?.stale),
    syncStatus: profile?.cache?.status || "updated",
    fetchedAt: profile?.cache?.fetchedAt || null,
  };
}
export async function fetchProfile(username, options) { const cleanUsername = String(username || "").trim(); if (!cleanUsername) throw new Error("Username is required"); return requestApi(`/api/users/${encodeURIComponent(cleanUsername)}`, options); }
export async function fetchProfileCard(username, options) { return mapProfileToCard(await fetchProfile(username, options)); }
export async function fetchRepositories(username, options) { const payload = await requestApi(`/api/users/${encodeURIComponent(String(username || "").trim())}/repos`, options); return Array.isArray(payload?.repositories) ? payload.repositories : []; }
export async function fetchRepository(owner, repo, options) {
  const payload = await requestApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, options);
  const sync = payload?.sync || null;
  return {
    ...payload.repository,
    cacheStale: Boolean(payload?.cache?.stale),
    syncStatus: payload?.cache?.status || sync?.syncStatus || "updated",
    snapshotStatus: payload?.snapshot?.status || "queued",
    sync,
    lastSyncedAt: sync?.lastSyncedAt || payload?.cache?.lastSyncedAt || null,
    lastCheckedAt: sync?.lastCheckedAt || payload?.cache?.lastCheckedAt || null,
    latestCommitSHA: sync?.latestCommitSHA || payload?.cache?.latestCommitSHA || "",
    activeCommitSHA: sync?.activeCommitSHA || payload?.snapshot?.commitSha || "",
    nextSyncAt: sync?.nextSyncAt || payload?.cache?.nextSyncAt || null,
    isStale: Boolean(sync?.isStale ?? payload?.cache?.isStale),
    lastError: sync?.lastError || "",
    errorCode: sync?.errorCode || payload?.cache?.errorCode || "",
    errorMessage: sync?.errorMessage || payload?.cache?.errorMessage || sync?.lastError || "",
    overallStatus: sync?.overallStatus || "",
    resources: sync?.resources || null,
  };
}

export function fetchRepositorySyncStatus(owner, repo, branch = "") {
  return requestApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/sync${queryString({ branch })}`,
    { force: true },
  );
}

export async function requestRepositorySync(owner, repo, branch = "") {
  const prefix = `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  clearGitHubClientCache(prefix);
  const response = await fetchApi(`${prefix}/sync${queryString({ branch })}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // force=true: a manual refresh revalidates repository metadata (stars,
    // forks, pushed_at, ...) instead of serving the 12h cache entry as-is.
    body: JSON.stringify({ branch, force: true }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || "Unable to start repository refresh");
    error.errorCode = payload?.errorCode || "";
    error.errorMessage = payload?.errorMessage || payload?.message || "";
    error.status = response.status;
    throw error;
  }
  cachePayload(`${prefix}/sync`, payload, 5_000);
  return payload;
}
export async function fetchBranches(owner, repo, options) { const payload = await requestApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`, options); return Array.isArray(payload?.branches) ? payload.branches : []; }
export function fetchRepositoryActivity(owner, repo, { branch = "", contributor = "", since = "", until = "", page = 1 } = {}, options) { return requestApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/activity${queryString({ branch, contributor, since, until, page })}`, options); }
export function fetchRepositoryContents(owner, repo, path = "", branch = "", options) { return requestApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents${queryString({ path, branch })}`, options); }
export function fetchRepositoryArchitecture(owner, repo, branch = "", options) { return requestApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/architecture${queryString({ branch })}`, options); }
export function fetchComponentPreview(owner, repo, { path, branch = "", exportName = "", component = "", mode = "" } = {}, options) { return requestApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/preview${queryString({ path, branch, export: exportName, component, mode })}`, options); }
export async function fetchReadmeSummary(owner, repo, { branch = "", commitSha = "", content = "" } = {}, options) {
  const response = await fetchApi(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme-summary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ branch, commitSha, content }),
    ...options,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.message || "Failed to generate README summary");
  }
  return payload;
}

export async function fetchChatStatus(owner, repo, branch, { retry = false } = {}) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/status${queryString({ branch, retry: retry ? "1" : "" })}`
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to read repository index status");
  return payload;
}

export async function fetchChatConversations(owner, repo, branch) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/conversations${queryString({ branch })}`
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to load conversations");
  return Array.isArray(payload?.conversations) ? payload.conversations : [];
}

export async function fetchChatConversation(owner, repo, conversationId) {
  const response = await fetchApi(
    `/api/repos/chat/${encodeURIComponent(conversationId)}${queryString({ owner, repo })}`
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to load conversation");
  return payload;
}

export async function renameChatConversation(owner, repo, branch, conversationId, title) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branch, title }),
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to rename conversation");
  return payload;
}

export async function deleteChatConversation(owner, repo, branch, conversationId) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/conversations/${encodeURIComponent(conversationId)}${queryString({ branch })}`,
    { method: "DELETE" }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to delete conversation");
  return payload;
}

export async function streamChatMessage(
  owner,
  repo,
  { branch, question, conversationId = "", sessionId = "", context = {} },
  { onToken, onStatus, onDone, signal } = {}
) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/stream`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branch, question, conversationId, sessionId, context }),
      signal,
    }
  );

  if (response.status === 202) {
    const payload = await response.json().catch(() => null);
    return { indexing: true, status: payload?.status || "indexing", message: payload?.message || "Repository source is indexing." };
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.message || "Unable to answer repository question");
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming is not supported in this browser.");

  const decoder = new TextDecoder();
  let buffer = "";
  let finalMeta = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";

    for (const frame of frames) {
      const lines = frame.split("\n");
      let event = "message";
      let dataStr = "";
      for (const line of lines) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (event === "token" && parsed.token) {
        onToken?.(parsed.token);
      } else if (event === "status") {
        onStatus?.(parsed);
      } else if (event === "error") {
        throw new Error(parsed.message || "Unable to generate response.");
      } else if (event === "done") {
        finalMeta = parsed;
        onDone?.(parsed);
      }
    }
  }

  return finalMeta || { conversationId, sources: [], actions: [] };
}
