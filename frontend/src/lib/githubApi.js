import { identity, sessionSignal, setCredits, snapshot, subscribe } from "./session.js";
import { safeGetItem, safeSetItem } from "./safeStorage.js";
const local = typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname);
const configured = import.meta.env?.VITE_API_BASE_URL?.split(",")[0]?.trim().replace(/\/+$/, "");
const API_BASE_URL = local ? "http://localhost:5000" : configured || "";
let lastContact = 0;
export function bootstrap() {
  if (Date.now() - lastContact < 120000) return;
  lastContact = Date.now();
  return fetchApi("/api/bootstrap", { signal: AbortSignal.timeout(12000) })
    .then((r) => r.json())
    .then((config) => {
      const input = document.getElementById("github-username");
      if (input && config.usernameMaxLength) input.maxLength = config.usernameMaxLength + 1;
    });
}
const ATTEMPT_TIMEOUT_MS = 18_000;
const COLD_START_DEADLINE_MS = 75_000;
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 8_000;

function isRetryableResponse(response) {
  // Gateway/unavailable responses, e.g. a suspended or cold-starting Render
  // service. Real API errors (4xx, or a 500 with an error payload) from a
  // reachable backend are returned as-is instead of being retried elsewhere.
  return response.status === 502 || response.status === 503 || response.status === 504;
}

export function isRetryableError(error, callerSignal) {
  if (callerSignal?.aborted) return false;
  if (!error) return false;
  if (error.retryable === true) return true;
  if (error.response?.status) return isRetryableResponse({ status: error.response.status });
  if (error.name === "AbortError") return true;
  return (
    error instanceof TypeError ||
    /network|failed to fetch|load failed|timed out/i.test(String(error.message || ""))
  );
}

export function computeRetryDelayMs(attempt, remainingMs, random = Math.random) {
  if (remainingMs <= 0) return 0;
  const base = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, attempt));
  const jitter = Math.floor(random() * 500);
  return Math.min(remainingMs, base + jitter);
}

function createAbortError() {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function sleepWithAbort(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

const isDashboard = (path) => /^\/api\/users\/[a-z0-9-]+(?:\/repos)?$/i.test(path);
async function fetchApi(pathname, init = {}) {
  if (pathname !== "/api/bootstrap") {
    const previous = snapshot().currentUser && sessionSignal();
    const user = await identity();
    previous?.throwIfAborted();
    const scope = sessionSignal();
    if(pathname.startsWith("/api/repos/")&&!snapshot().isRegistered)throw new Error("Sign in to explore this repository.");
    const token = await user.getIdToken().catch(()=>{throw new Error("Please sign in again.")});
    scope.throwIfAborted();
    init = {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([scope, init.signal].filter(Boolean)),
      headers: { ...init.headers, Authorization: "Bearer " + token },
    };
  }
  const result = await fetch(API_BASE_URL + pathname, init);
  lastContact = Date.now();
  return result;
}
const storageKey = ()=> "devdna:public:v3:" + API_BASE_URL+":"+snapshot().currentUser?.uid;
function persisted() {
  try {
    return JSON.parse(safeGetItem(storageKey()) || "[]").filter(
      (row) => row.freshUntil > Date.now() && isDashboard(row.key),
    );
  } catch {
    return [];
  }
}
function remember(key, payload, duration) {
  if (!isDashboard(key) || payload.cache?.stale || payload.cache?.status === "syncing") return;
  try {
    const rows = [
      { key, payload, freshUntil: Date.now() + Math.min(duration, 300000) },
      ...persisted().filter((row) => row.key !== key),
    ].slice(0, 12);
    while (rows.length && JSON.stringify(rows).length > 700000) rows.pop();
    if (rows.length) safeSetItem(storageKey(), JSON.stringify(rows));
  } catch {}
}
let scope = sessionSignal();
function checkScope() {
  if (scope === sessionSignal()) return;
  scope = sessionSignal();
  for (const map of [responseCache, inFlight])
    map.clear();
}
const responseCache = new Map();
const inFlight = new Map();
subscribe(checkScope);

function cacheDuration(pathname) {
  if (/^\/api\/users\/[^/?]+(?:\?|$)/.test(pathname)) return 30_000;
  if (/\/sync(?:\?|$)/.test(pathname)) return 5_000;
  if (/\/branches(?:\?|$)/.test(pathname)) return 30 * 60_000;
  if (/\/architecture/.test(pathname))return 60000;
  if (/\/contents/.test(pathname)) return 60 * 60_000;
  if (/\/preview/.test(pathname)) return 15 * 60_000;
  return 15 * 60_000;
}
function markStale(payload) {
  if (payload && typeof payload === "object")
    Object.defineProperty(payload, "__devdnaStale", { value: true, enumerable: false });
  return payload;
}
function cachePayload(key, payload, duration) {
  if (responseCache.size >= 100) responseCache.delete(responseCache.keys().next().value);
  remember(key, payload, duration);
  responseCache.set(key, {
    payload,
    freshUntil: Date.now() + duration,
    staleUntil: Date.now() + duration * 4,
  });
}

export const repositoryDownloadUrl = (owner, repo, kind, parameters = {}) =>
  `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/download${kind ? `/${kind}` : ""}${queryString(parameters)}`;

async function requestApi(pathname, { signal, force = false, onStatus, retryOnColdStart = true } = {}) {
  const key = pathname;
  await identity();
  checkScope();
  const started = scope;
  const cached = responseCache.get(key) || (isDashboard(key) && (snapshot().isRegistered||snapshot().credits?.authorizedProfiles?.includes(key.split("/")[3])) && persisted().find((row) => row.key === key));
  if (!force && cached?.freshUntil > Date.now()) return cached.payload;
  if (!force && (!signal || isDashboard(key)) && inFlight.has(key)) return inFlight.get(key);

  if (!force && isDashboard(key)) signal = undefined;
  const deadlineAt = Date.now() + (retryOnColdStart ? COLD_START_DEADLINE_MS : ATTEMPT_TIMEOUT_MS);

  const run = async () => {
    let attempt = 0;
    while (true) {
      if (signal?.aborted) throw createAbortError();
      const remainingMs = deadlineAt - Date.now();
      const attemptTimeoutMs = Math.max(1_000, Math.min(ATTEMPT_TIMEOUT_MS, remainingMs));
      const timeoutController = new AbortController();
      const timeout = globalThis.setTimeout(() => timeoutController.abort(), attemptTimeoutMs);
      const requestSignal =
        signal && typeof AbortSignal.any === "function"
          ? AbortSignal.any([signal, timeoutController.signal])
          : timeoutController.signal;

      try {
        const response = await fetchApi(pathname, { signal: requestSignal });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          const error = new Error(payload?.message || "Request failed");
          error.response = { status: response.status, data: payload };
          error.retryAt = payload?.retryAt || "";
          error.retryable = isRetryableResponse(response);
          throw error;
        }
        started.throwIfAborted();
        if (!pathname.includes("/preview") && payload && !payload.syncing && response.status!==202 && !payload.cache?.stale && payload.cache?.status!=="syncing") cachePayload(key, payload, cacheDuration(pathname));
        return payload;
      } catch (error) {
        const canRetry =
          !started.aborted &&
          retryOnColdStart &&
          !signal?.aborted &&
          isRetryableError(error, signal) &&
          Date.now() < deadlineAt - 500;

        if (canRetry) {
          const delayMs = computeRetryDelayMs(attempt, deadlineAt - Date.now());
          if (delayMs > 0) {
            onStatus?.({
              phase: "retrying",
              attempt: attempt + 1,
              message: "Retrying the GitHub request...",
            });
            attempt += 1;
            await sleepWithAbort(delayMs, signal);
            continue;
          }
        }

        if (
          !started.aborted && isDashboard(key) &&
          isRetryableError(error, signal) &&
          !force &&
          cached?.staleUntil > Date.now() &&
          !signal?.aborted
        ) {
          return markStale(cached.payload);
        }
        if (error?.name === "AbortError" && timeoutController.signal.aborted && !signal?.aborted) {
          throw new Error("The GitHub request took too long to complete. Please try again.");
        }
        throw error;
      } finally {
        globalThis.clearTimeout(timeout);
      }
    }
  };

  const request = run().finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  if (!signal && !force) inFlight.set(key, request);
  return request;
}

function queryString(parameters) {
  const query = new URLSearchParams(
    Object.entries(parameters).filter(([, value]) => value !== undefined && value !== null && value !== ""),
  );
  return query.size ? `?${query.toString()}` : "";
}

export function isStaleResponse(value) {
  return Boolean(value?.__devdnaStale);
}
export function clearGitHubClientCache(prefix = "") {
  [...responseCache.keys()]
    .filter((key) => key.startsWith(prefix))
    .forEach((key) => responseCache.delete(key));
}
export function mapProfileToCard(profile) {
  const blogRaw = String(profile?.blog || "").trim();
  const blog = !blogRaw ? "" : /^https?:\/\//i.test(blogRaw) ? blogRaw : `https://${blogRaw}`;
  const socialAccounts = Array.isArray(profile?.socialAccounts)
    ? profile.socialAccounts
        .map((item) => ({
          provider: String(item?.provider || "link")
            .trim()
            .toLowerCase(),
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
export async function fetchProfile(username, options) {
  const cleanUsername = String(username || "").trim();
  if (!cleanUsername) throw new Error("Username is required");
  return requestApi(`/api/users/${encodeURIComponent(cleanUsername.toLowerCase())}`, options);
}
export async function fetchProfileCard(username, options) {
  return mapProfileToCard(await fetchProfile(username, options));
}
export async function fetchRepositories(username, options) {
  const payload = await requestApi(
    `/api/users/${encodeURIComponent(String(username || "").trim())}/repos`,
    options,
  );
  return Array.isArray(payload?.repositories) ? payload.repositories : [];
}
export async function fetchRepository(owner, repo, options) {
  const payload = options?.open
    ? await openRepository(owner, repo)
    : await requestApi(repoPath(owner, repo), options);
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
  const start=sessionSignal();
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
  start.throwIfAborted();
  cachePayload(`${prefix}/sync`, payload, 5_000);
  return payload;
}
export async function fetchBranches(owner, repo, options) {
  const payload = await requestApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
    options,
  );
  return Array.isArray(payload?.branches) ? payload.branches : [];
}
export function fetchRepositoryActivity(
  owner,
  repo,
  { branch = "", contributor = "", since = "", until = "", page = 1 } = {},
  options,
) {
  return requestApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/activity${queryString({ branch, contributor, since, until, page })}`,
    options,
  );
}
export function fetchRepositoryContents(owner, repo, path = "", branch = "", options) {
  return requestApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents${queryString({ path, branch })}`,
    options,
  );
}
export async function warmArchitecture(owner,repo,branch,signal){
 if(!branch||!snapshot().isRegistered)return
 const path=repoPath(owner,repo)+"/architecture"+queryString({branch})
 if(inFlight.has(path)||responseCache.get(path)?.freshUntil>Date.now())return
 const start=sessionSignal()
 const result=await fetchApi(path+"&cached=1",{signal,priority:"low"})
 if(result.status===200){
 const payload=await result.json()
 if(!start.aborted&&!signal.aborted&&!inFlight.has(path)&&!responseCache.has(path)&&payload.views)cachePayload(path,payload,60000)
 }
}
export function fetchRepositoryArchitecture(owner, repo, branch = "", options) {
  return requestApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/architecture${queryString({ branch })}`,
    options,
  );
}
export function fetchComponentPreview(
  owner,
  repo,
  { path, branch = "", exportName = "", component = "", mode = "" } = {},
  options,
) {
  return requestApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/preview${queryString({ path, branch, export: exportName, component, mode })}`,
    options,
  );
}
export async function fetchReadmeSummary(
  owner,
  repo,
  { branch = "", commitSha = "", content = "" } = {},
  options,
) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme-summary`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branch, commitSha, content }),
      ...options,
    },
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.message || "Failed to generate README summary");
  }
  return payload;
}

export async function fetchChatStatus(owner, repo, branch, { retry = false } = {}) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/status${queryString({ branch, retry: retry ? "1" : "" })}`,
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to read repository index status");
  return payload;
}

export async function fetchChatConversations(owner, repo, branch) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/conversations${queryString({ branch })}`,
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to load conversations");
  return Array.isArray(payload?.conversations) ? payload.conversations : [];
}

export async function fetchChatConversation(owner, repo, conversationId) {
  const response = await fetchApi(
    `/api/repos/chat/${encodeURIComponent(conversationId)}${queryString({ owner, repo })}`,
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
    },
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to rename conversation");
  return payload;
}

export async function deleteChatConversation(owner, repo, branch, conversationId) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/conversations/${encodeURIComponent(conversationId)}${queryString({ branch })}`,
    { method: "DELETE" },
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Failed to delete conversation");
  return payload;
}

export async function streamChatMessage(
  owner,
  repo,
  { branch, question, conversationId = "", context = {} },
  { onToken, onStatus, onDone, signal } = {},
) {
  const response = await fetchApi(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/chat/stream`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branch, question, conversationId, context }),
      signal,
    },
  );

  if (response.status === 202) {
    const payload = await response.json().catch(() => null);
    return {
      indexing: true,
      status: payload?.status || "indexing",
      message: payload?.message || "Repository source is indexing.",
    };
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.message || "Unable to answer repository question");
  }

  const authScope = sessionSignal();
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming is not supported in this browser.");

  const decoder = new TextDecoder();
  let buffer = "";
  let finalMeta = null;

  while (true) {
    const { value, done } = await reader.read();
    authScope.throwIfAborted();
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

const repoPath = (owner, repo) => "/api/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo);
async function post(path, body, download = false, signal) {
  const response = await fetchApi(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: signal||AbortSignal.timeout(75000),
  });
  if (download && response.ok) return response;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Object.assign(new Error(data?.message || "Please try again."), {
      code: data?.code,
      response: { status: response.status, data },
    });
  return data;
}
export async function refreshCredits() {
  const prior=snapshot().credits;
  const start = sessionSignal();
  const r = await fetchApi("/api/session", { signal: AbortSignal.timeout(20000) });
  if (r.ok) {
    const data = await r.json();
    if (!start.aborted && prior===snapshot().credits && !data.registered) setCredits(data);
  }
}
export async function openRepository(owner, repo) {
  await identity();
  checkScope();
  const path = repoPath(owner, repo),
    start = scope;
  const entry = responseCache.get(path);
  if (entry?.freshUntil > Date.now()) return entry.payload;
  if (inFlight.has(path)) return inFlight.get(path);
  const promise = post(path + "/open", {})
    .then((data) => {
      start.throwIfAborted();

      cachePayload(path, data, 60000);
      return data;
    })
    .finally(() => {
      if (inFlight.get(path) === promise) inFlight.delete(path);
    });
  inFlight.set(path, promise);
  return promise;
}
async function action(path,body,signal){
 await identity(true);
 const session=AbortSignal.any([sessionSignal(),signal].filter(Boolean));
 for(let i=0;;i++){
  session.throwIfAborted();
  try{
   const result=await post(path,body,false,AbortSignal.any([session,AbortSignal.timeout(24000)]));
   session.throwIfAborted();
   if(result.credits)setCredits(result.credits);
   return result;
  }catch(e){
   session.throwIfAborted();
   if(i>=2||!(isRetryableError(e,session)||e.name==="TimeoutError"||e.code?.endsWith("_PENDING")))throw e;
   await sleepWithAbort(computeRetryDelayMs(i,3000),session)
  }
 }
}
export async function searchProfile(username,key,signal){
 const {profile}=await action("/api/search",{username,key},signal);
 cachePayload("/api/users/"+username.toLowerCase(),profile,30000);
 fetchRepositories(username).catch(()=>{});
 return profile
}
export async function compareProfiles(first,second,key,signal){
 const {profiles}=await action("/api/compare",{first,second,key},signal);
 return profiles.map(mapProfileToCard)
}
async function saveBlob(response, name) {
  if (!response.ok) throw new Error("Download failed. Please try again.");
  const blob = await response.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function downloadSource(path, name) {
  return fetchApi(path)
    .then((r) => saveBlob(r, name))
    .catch((e) => {
      if (e.name !== "AbortError") window.alert(e.message);
    });
}
export async function report(owner, repo, kind, data) {
  const result = await post(repoPath(owner, repo) + "/report", { kind, data }, true);
  await saveBlob(result, repo + "-" + kind + ".pdf");
}
