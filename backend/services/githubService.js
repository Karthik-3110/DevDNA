const crypto = require("crypto");
const { isDatabaseConnected } = require("../config/db");
const GitHubCache = require("../models/GitHubCache");
const { mongoWriteLog } = require("../utils/mongoWriteLogger");

const GITHUB_API_URL = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 15_000;
// Bounded GitHub concurrency. Measured snapshot downloads were throttled by
// this cap (3) far below the snapshot fetcher's nominal batch size.
const MAX_CONCURRENT_REQUESTS = 5;
const MEMORY_CACHE_LIMIT = 400;
const PLACEHOLDER_TOKENS = new Set(["your_github_token", "token", "tokens", "github_token"]);
const inFlight = new Map();
const memoryCache = new Map();
const queue = [];
const blockedUntil = new Map();
const stalePayloads = new WeakSet();
let activeRequests = 0;
let sequence = 0;
let rejectedToken = "";
const diagnostics = { requests: 0, cacheHits: 0, cacheMisses: 0, notModifiedHits: 0, deduplicated: 0, retries: 0, staleServed: 0, rateLimitHits: 0, avgResponseMs: 0, rate: {} };

function getGitHubToken() {
  const token = String(process.env.GITHUB_TOKEN || "").trim();
  return token && !PLACEHOLDER_TOKENS.has(token.toLowerCase()) ? token : "";
}

function getGitHubHeaders(includeTopics = false) {
  const headers = { Accept: includeTopics ? "application/vnd.github+json, application/vnd.github.mercy-preview+json" : "application/vnd.github+json", "User-Agent": "devdna-app" };
  const token = getGitHubToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function priorityValue(priority) { return priority === "interactive" ? 0 : priority === "background" ? 2 : 1; }
function runQueue() {
  while (activeRequests < MAX_CONCURRENT_REQUESTS && queue.length) {
    queue.sort((a, b) => a.priority - b.priority || a.id - b.id);
    const job = queue.shift(); activeRequests += 1;
    Promise.resolve().then(job.work).then(job.resolve, job.reject).finally(() => { activeRequests -= 1; runQueue(); });
  }
}
function enqueue(work, priority = "normal") { return new Promise((resolve, reject) => { queue.push({ work, resolve, reject, priority: priorityValue(priority), id: sequence++ }); runQueue(); }); }

function resourceFor(pathname) {
  if (/\/git\/blobs\//.test(pathname)) return "file-content";
  if (/\/git\/trees\//.test(pathname)) return "repository-tree";
  if (/\/branches$/.test(pathname)) return "branches";
  if (/\/commits(?:\/|$)/.test(pathname)) return "commits";
  if (/\/contents(?:\/|$)/.test(pathname)) return "contents";
  if (/\/users\/[^/]+\/repos$/.test(pathname)) return "repository-list";
  if (/\/users\/[^/]+$/.test(pathname)) return "profile";
  if (/^\/repos\/[^/]+\/[^/]+$/.test(pathname)) return "repository";
  return "github-response";
}
function ttlFor(resource) {
  // Profile and repository metadata are deliberately long lived. A stale copy
  // is still useful during an upstream outage and is revalidated in background.
  if (["profile", "repository-list", "repository"].includes(resource)) return 12 * 60 * 60_000;
  if (resource === "branches") return 30 * 60_000;
  if (resource === "commits") return 5 * 60_000;
  if (resource === "repository-tree") return 60 * 60_000;
  if (resource === "file-content") return 24 * 60 * 60_000;
  return 10 * 60_000;
}
function canonical(pathname, searchParams) { return `${pathname}?${Object.entries(searchParams).filter(([, value]) => value !== undefined && value !== null && value !== "").sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&")}`; }
function cacheScope(pathname, searchParams, resource) {
  const match = pathname.match(/^\/repos\/([^/]+)\/([^/]+)(?:\/(.*))?$/); const user = pathname.match(/^\/users\/([^/]+)/); const tail = match?.[3] || "";
  // Commit-history calls identify the branch with `sha`, not `ref`; include it
  // so branch-scoped invalidation and activity tracking stay branch-accurate.
  return { resourceType: resource, owner: decodeURIComponent(match?.[1] || user?.[1] || ""), repository: decodeURIComponent(match?.[2] || ""), branch: String(searchParams.ref || searchParams.sha || ""), path: resource === "contents" ? tail.replace(/^contents\/?/, "") : "", sha: resource === "file-content" ? tail.split("/").pop() || "" : "" };
}

// Maps internal cache resources to the tracked per-resource sync records.
// Everything else (contents, trees, blobs, profiles) is intentionally untracked.
const TRACKED_RESOURCE_NAMES = { repository: "metadata", branches: "branches", commits: "activity", commit: "activity" };
function resourceSyncTarget(resource, scope) {
  const name = TRACKED_RESOURCE_NAMES[resource];
  if (!name || !scope?.owner || !scope?.repository) return null;
  return {
    owner: scope.owner,
    repository: scope.repository,
    resource: name,
    branch: name === "activity" ? String(scope.branch || "") : "",
  };
}
// Best-effort by contract: freshness bookkeeping must never break a GitHub
// request. Success/failure are awaited by callers that need ordering.
async function recordResourceSync(kind, resource, scope, error) {
  try {
    const target = resourceSyncTarget(resource, scope);
    if (!target || !isDatabaseConnected()) return;
    const service = require("./resourceSyncStateService");
    if (kind === "success") await service.recordResourceSuccess(target.owner, target.repository, target.resource, target.branch);
    else if (kind === "failure") await service.recordResourceFailure(target.owner, target.repository, target.resource, target.branch, error);
    else if (kind === "attempt") await service.recordResourceAttempt(target.owner, target.repository, target.resource, target.branch);
    else if (kind === "validated") await service.recordResourceValidated(target.owner, target.repository, target.resource, target.branch);
  } catch {
    // Ignore: cache behavior is unchanged when tracking is unavailable.
  }
}
function remember(key, value) { memoryCache.set(key, value); if (memoryCache.size > MEMORY_CACHE_LIMIT) memoryCache.delete(memoryCache.keys().next().value); }
function markStale(payload) { if (payload && typeof payload === "object") stalePayloads.add(payload); return payload; }
function isStaleGitHubData(payload) { return Boolean(payload && typeof payload === "object" && stalePayloads.has(payload)); }
function databaseUnavailableError() { const error = new Error("Persistent cache database is unavailable."); error.status = 503; error.databaseUnavailable = true; return error; }
function requirePersistentCache() {
  // A production process must not quietly turn into an uncached GitHub proxy.
  if (process.env.NODE_ENV === "production" && !isDatabaseConnected()) throw databaseUnavailableError();
}
function hashPayload(payload) {
  try {
    return crypto.createHash("sha256").update(JSON.stringify(payload ?? null)).digest("hex");
  } catch {
    return "";
  }
}

async function readCache(key) { requirePersistentCache(); const local = memoryCache.get(key); if (local) return local; if (!isDatabaseConnected()) return null; const stored = await GitHubCache.findOne({ key }).lean(); if (stored) remember(key, stored); return stored; }
async function writeCache(key, scope, payload, headers, resource, previous = null, notModified = false) {
  requirePersistentCache(); const now = Date.now();
  const payloadHash = notModified && previous?.payloadHash ? previous.payloadHash : hashPayload(payload);
  const item = {
    key,
    ...scope,
    payload: notModified && previous ? previous.payload : payload,
    payloadHash,
    etag: headers?.get?.("etag") || previous?.etag || "",
    lastModified: headers?.get?.("last-modified") || previous?.lastModified || "",
    fetchedAt: new Date(now),
    lastSyncedAt: new Date(now),
    syncStatus: "updated",
    lastError: "",
    freshUntil: new Date(now + ttlFor(resource)),
    staleUntil: new Date(now + ttlFor(resource) * 4),
  };
  remember(key, item);
  if (isDatabaseConnected()) {
    if (notModified && previous) {
      await GitHubCache.updateOne(
        { key },
        {
          $set: {
            etag: item.etag,
            lastModified: item.lastModified,
            fetchedAt: item.fetchedAt,
            lastSyncedAt: item.lastSyncedAt,
            syncStatus: "updated",
            lastError: "",
            freshUntil: item.freshUntil,
            staleUntil: item.staleUntil,
          },
        },
      );
    } else {
      await GitHubCache.findOneAndUpdate({ key }, item, { upsert: true, setDefaultsOnInsert: true });
    }
    mongoWriteLog("githubcaches", notModified ? "revalidated-304" : "saved", { resource, owner: scope.owner, repository: scope.repository });
  }
  // A 200 or 304 through the cache is a successful synchronization of that
  // resource (304 proves the cached payload is still current).
  await recordResourceSync("success", resource, scope);
  return item;
}
function rateFrom(headers) {
  const rate = { limit: Number(headers.get("x-ratelimit-limit") || 0), remaining: Number(headers.get("x-ratelimit-remaining") || 0), used: Number(headers.get("x-ratelimit-used") || 0), reset: Number(headers.get("x-ratelimit-reset") || 0), resource: headers.get("x-ratelimit-resource") || "core", retryAfter: Number(headers.get("retry-after") || 0) };
  diagnostics.rate[rate.resource] = rate; return rate;
}
function createGitHubError(status, response, payload) {
  const rate = response ? rateFrom(response.headers) : {}; const error = new Error("GitHub request failed");
  error.status = status; error.isGitHubError = true; error.githubMessage = payload?.message || ""; error.rateLimitReset = rate.reset || response?.headers?.get("x-ratelimit-reset") || ""; error.retryAfter = rate.retryAfter || 0; error.rateLimitResource = rate.resource || "core";
  error.rateLimited = status === 429 || (status === 403 && (rate.remaining === 0 || /rate limit/i.test(error.githubMessage))); error.secondaryRateLimit = error.rateLimited && rate.remaining !== 0;
  // The error message shown to users (and stored as sync lastError) must say
  // what actually failed. The raw upstream message stays in githubMessage for
  // server logs only and is never returned to clients.
  error.message = classifySyncError(error).message;
  return error;
}

// Single source of truth for turning a failure into a synchronization status.
// Messages are static, user-friendly strings: they never contain tokens,
// upstream payloads, or internal error text.
function classifySyncError(error) {
  if (!error) {
    return { status: "internal_error", code: "internal_error", message: "Repository update failed due to an internal error", permanent: false };
  }
  if (error.status === 401) {
    return { status: "unauthorized", code: "authentication_failed", message: "GitHub authentication failed", permanent: true };
  }
  if (error.rateLimited || error.status === 429) {
    return { status: "rate_limited", code: "rate_limited", message: "GitHub rate limit reached", permanent: false };
  }
  if (error.status === 403) {
    return { status: "unauthorized", code: "access_denied", message: "Access to this repository was denied", permanent: true };
  }
  if (error.status === 404) {
    return { status: "not_found", code: "not_found", message: "Repository not found on GitHub", permanent: true };
  }
  if (error.networkError) {
    return error.timedOut
      ? { status: "network_error", code: "timeout", message: "GitHub request timed out", permanent: false }
      : { status: "network_error", code: "network_error", message: "Network connection to GitHub failed", permanent: false };
  }
  if (error.status >= 500 && error.status <= 599) {
    return { status: "temporarily_unavailable", code: "temporarily_unavailable", message: "GitHub is temporarily unavailable", permanent: false };
  }
  if (error.isGitHubError) {
    return { status: "failed", code: "github_error", message: "GitHub could not complete this request", permanent: false };
  }
  return { status: "internal_error", code: "internal_error", message: "Repository update failed due to an internal error", permanent: false };
}
function blockedError(resource, until) { const error = createGitHubError(429, null, { message: "GitHub API temporarily rate limited." }); error.rateLimited = true; error.rateLimitResource = resource; error.rateLimitReset = Math.ceil(until / 1000); return error; }
function blockFrom(error) { if (!error.rateLimited) return; diagnostics.rateLimitHits += 1; const retryDelay = error.retryAfter ? error.retryAfter * 1000 : error.secondaryRateLimit ? 60_000 : 0; const resetDelay = error.rateLimitReset ? Math.max(0, Number(error.rateLimitReset) * 1000 - Date.now()) : 0; blockedUntil.set(error.rateLimitResource || "core", Date.now() + Math.max(retryDelay, resetDelay, 60_000)); }
async function fetchWithPolicy(url, headers, options) {
  if (rejectedToken && rejectedToken === getGitHubToken()) {
    const error = createGitHubError(401, null, { message: "Bad credentials" });
    error.githubMessage = "Bad credentials";
    throw error;
  }
  const blocked = blockedUntil.get(options.resource || "core") || 0; if (blocked > Date.now()) throw blockedError(options.resource || "core", blocked);
  const coreRate = diagnostics.rate.core;
  // Interactive requests retain the last available quota. Background snapshot
  // and refresh work waits instead of consuming the final requests.
  if (options.priority === "background" && coreRate?.remaining > 0 && coreRate.remaining <= 10 && coreRate.reset * 1000 > Date.now()) {
    const error = blockedError("core", coreRate.reset * 1000); error.message = "Background GitHub work paused while API quota is low."; throw error;
  }
  let attempt = 0;
  while (true) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), options.timeout || REQUEST_TIMEOUT_MS);
    try {
      const startedAt = Date.now();
      diagnostics.requests += 1; const response = await fetch(url, { headers, signal: controller.signal }); clearTimeout(timer); rateFrom(response.headers);
      const elapsed = Date.now() - startedAt;
      diagnostics.avgResponseMs = diagnostics.requests === 1 ? elapsed : Math.round(diagnostics.avgResponseMs * 0.8 + elapsed * 0.2);
      if ([502, 503, 504].includes(response.status) && attempt++ < 1) { diagnostics.retries += 1; await new Promise((resolve) => setTimeout(resolve, 250 * (2 ** attempt))); continue; }
      return response;
    } catch (cause) {
      clearTimeout(timer); if (attempt++ < 1) { diagnostics.retries += 1; await new Promise((resolve) => setTimeout(resolve, 250 * (2 ** attempt))); continue; }
      const error = createGitHubError(503);
      error.networkError = true;
      error.timedOut = cause?.name === "AbortError";
      error.message = classifySyncError(error).message;
      error.cause = cause; throw error;
    }
  }
}
function buildUrl(pathname, searchParams) { const url = new URL(`${GITHUB_API_URL}${pathname}`); Object.entries(searchParams).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value)); }); return url; }

async function githubRequest(pathname, searchParams = {}, options = {}) {
  const resource = options.resourceType || resourceFor(pathname); const key = canonical(pathname, searchParams); const cached = options.noCache ? null : await readCache(key);
  const forceRevalidate = Boolean(options.revalidate || options.force || (options.requireFresh && cached && Date.now()-new Date(cached.fetchedAt).getTime()>60000));
  if (cached && !forceRevalidate && new Date(cached.freshUntil).getTime() > Date.now()) {
    diagnostics.cacheHits += 1;
    void recordResourceSync("validated", resource, cacheScope(pathname, searchParams, resource));
    return cached.payload;
  }
  // A repository page must never wait for GitHub when any valid cached copy
  // exists. `allowExpiredCache` extends stale-while-revalidate beyond the
  // normal stale window and refreshes in the background instead.
  if (cached && !options.requireFresh && (new Date(cached.staleUntil).getTime() > Date.now() || options.allowExpiredCache) && !forceRevalidate) {
    diagnostics.cacheHits += 1; diagnostics.staleServed += 1;
    if (isDatabaseConnected()) GitHubCache.updateOne({ key }, { $set: { syncStatus: "syncing" } }).catch(() => null);
    githubRequest(pathname, searchParams, { ...options, revalidate: true, priority: "background" }).catch(async (error) => {
      if (isDatabaseConnected()) await GitHubCache.updateOne({ key }, { $set: { syncStatus: "failed", lastError: String(error.message || "GitHub refresh failed").slice(0, 300) } }).catch(() => null);
    });
    return markStale(cached.payload);
  }
  // All callers share one in-flight request per canonical resource. This also
  // deduplicates simultaneous manual refreshes instead of allowing each force
  // refresh to consume another GitHub request.
  const flightKey = key;
  if (inFlight.has(flightKey)) { diagnostics.deduplicated += 1; return inFlight.get(flightKey); }
  diagnostics.cacheMisses += 1;
  void recordResourceSync("attempt", resource, cacheScope(pathname, searchParams, resource));
  const request = enqueue(async () => {
    const url = buildUrl(pathname, searchParams); const headers = getGitHubHeaders(options.includeTopics); if (cached?.etag) headers["If-None-Match"] = cached.etag; if (cached?.lastModified) headers["If-Modified-Since"] = cached.lastModified;
    try {
      const response = await fetchWithPolicy(url, headers, { ...options, resource: "core" });
      if (response.status === 304 && cached) {
        diagnostics.notModifiedHits += 1;
        return (await writeCache(key, cacheScope(pathname, searchParams, resource), cached.payload, response.headers, resource, cached, true)).payload;
      }
      if (!response.ok) { const payload = await response.json().catch(() => null); if (response.status === 401 && getGitHubToken()) rejectedToken = getGitHubToken(); const error = createGitHubError(response.status, response, payload); blockFrom(error); throw error; }
      const payload = await response.json(); await writeCache(key, cacheScope(pathname, searchParams, resource), payload, response.headers, resource, cached, false); return payload;
    } catch (error) {
      // A failed fetch is a failed refresh of that resource even when stale
      // cached data is served below; record it before deciding to fall back.
      await recordResourceSync("failure", resource, cacheScope(pathname, searchParams, resource), error);
      if (cached && isDatabaseConnected()) {
        await GitHubCache.updateOne({ key }, { $set: { syncStatus: "failed", lastError: String(error.message || "GitHub refresh failed").slice(0, 300) } }).catch(() => null);
      }
      if (cached && new Date(cached.staleUntil).getTime() > Date.now() && error.isGitHubError && ![401, 404].includes(error.status)) {
        // The stale-while-revalidate caller records a failed state. Its
        // foreground sibling still receives the previously cached payload.
        if (options.requireFresh || forceRevalidate && !options.allowStaleOnFailure) throw error;
        diagnostics.staleServed += 1; return markStale(cached.payload);
      }
      throw error;
    }
  }, options.priority || "normal");
  inFlight.set(flightKey, request); try { return await request; } finally { inFlight.delete(flightKey); }
}
async function githubStreamRequest(pathname, searchParams = {}, options = {}) {
  requirePersistentCache();
  return enqueue(async () => { const response = await fetchWithPolicy(buildUrl(pathname, searchParams), { ...getGitHubHeaders(), Accept: options.accept || "application/vnd.github.raw" }, { ...options, resource: "core" }); if (!response.ok) { const payload = await response.json().catch(() => null); if (response.status === 401 && getGitHubToken()) rejectedToken = getGitHubToken(); const error = createGitHubError(response.status, response, payload); blockFrom(error); throw error; } return response; }, options.priority || "interactive");
}
async function getCachedDerived(key) {
  const cached = await readCache(`derived:${key}`);
  return cached && new Date(cached.freshUntil).getTime() > Date.now() ? cached.payload : null;
}
async function cacheDerived(key, payload, scope = {}) {
  const cacheKey = `derived:${key}`;
  const item = { key: cacheKey, resourceType: scope.resourceType || "derived", owner: scope.owner || "", repository: scope.repository || "", branch: scope.branch || "", path: scope.path || "", sha: scope.sha || "", payload, etag: "", lastModified: "", freshUntil: new Date(Date.now() + 24 * 60 * 60_000), staleUntil: new Date(Date.now() + 7 * 24 * 60 * 60_000) };
  remember(cacheKey, item);
  requirePersistentCache(); if (isDatabaseConnected()) { await GitHubCache.findOneAndUpdate({ key: cacheKey }, item, { upsert: true, setDefaultsOnInsert: true }); mongoWriteLog("githubcaches", "saved-derived", { resource: item.resourceType, owner: item.owner, repository: item.repository }); }
  return payload;
}
function encodePath(path) { return String(path || "").split("/").filter(Boolean).map((part) => encodeURIComponent(part)).join("/"); }
function getGitHubErrorPayload(error, resourceName = "resource") {
  if (error.status === 404) return { status: 404, message: `${resourceName} not found` };
  if (error.rateLimited || error.status === 429) return { status: 429, message: "GitHub rate limit reached. Please try again after the reset time.", retryAt: error.rateLimitReset ? new Date(Number(error.rateLimitReset) * 1000).toISOString() : "", rateLimited: true, secondary: Boolean(error.secondaryRateLimit) };
  if (error.status === 401) return { status: 502, message: "GitHub authentication failed. Check GITHUB_TOKEN on the server." };
  if (error.status === 403) return { status: 403, message: "Access to this repository was denied." };
  if (error.networkError) return { status: 503, message: error.timedOut ? "GitHub request timed out. Please try again." : "Network connection to GitHub failed. Please try again." };
  if (error.status >= 500 && error.status <= 599) return { status: 503, message: "GitHub is temporarily unavailable. Please try again shortly." };
  return { status: 502, message: "GitHub could not load this resource right now." };
}
async function verifyGitHubToken() { if (!getGitHubToken()) return { configured: false, valid: false }; try { const rate = await githubRequest("/rate_limit", {}, { noCache: true, priority: "background" }); return { configured: true, valid: true, rate: rate.resources?.core || null }; } catch (error) { return { configured: true, valid: false, status: error.status || 0 }; } }
function getGitHubDiagnostics() { return { ...diagnostics, queue: { active: activeRequests, pending: queue.length, concurrency: MAX_CONCURRENT_REQUESTS }, blockedUntil: Object.fromEntries(blockedUntil), tokenConfigured: Boolean(getGitHubToken()) }; }

async function invalidateCacheByScope({ owner = "", repository = "", branch = "", resourceTypes = [] } = {}) {
  const escape = (v) => String(v || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [key, item] of memoryCache.entries()) {
    const ownerMatch = !owner || String(item.owner || "").toLowerCase() === owner.toLowerCase();
    const repoMatch = !repository || String(item.repository || "").toLowerCase() === repository.toLowerCase();
    const branchMatch = !branch || !item.branch || item.branch === branch;
    const typeMatch = !resourceTypes.length || resourceTypes.includes(item.resourceType);
    if (ownerMatch && repoMatch && branchMatch && typeMatch) memoryCache.delete(key);
  }
  if (!isDatabaseConnected()) return 0;
  const query = {};
  if (owner) query.owner = { $regex: new RegExp(`^${escape(owner)}$`, "i") };
  if (repository) query.repository = { $regex: new RegExp(`^${escape(repository)}$`, "i") };
  if (branch) query.$or = [{ branch }, { branch: "" }];
  if (resourceTypes.length) query.resourceType = { $in: resourceTypes };
  const result = await GitHubCache.deleteMany(query);
  mongoWriteLog("githubcaches", "invalidated", { owner, repository, branch, count: result.deletedCount || 0 });
  return result.deletedCount || 0;
}

// Read-only access to an already cached GitHub payload. Used for access
// decisions that must never trigger an upstream request.
async function getCachedGitHubPayload(pathname, searchParams = {}) {
  try {
    const cached = await readCache(canonical(pathname, searchParams));
    return cached?.payload || null;
  } catch {
    return null;
  }
}

async function getCacheEntryMeta(pathname, searchParams = {}) {
  const key = canonical(pathname, searchParams);
  const entry = await readCache(key);
  if (!entry) return null;
  return {
    key: entry.key,
    etag: entry.etag || "",
    lastModified: entry.lastModified || "",
    payloadHash: entry.payloadHash || "",
    fetchedAt: entry.fetchedAt || null,
    lastSyncedAt: entry.lastSyncedAt || entry.fetchedAt || null,
    syncStatus: entry.syncStatus || "cached",
    lastError: entry.lastError || "",
    freshUntil: entry.freshUntil || null,
    staleUntil: entry.staleUntil || null,
  };
}

module.exports = { githubRequest, githubStreamRequest, encodePath, getGitHubErrorPayload, getGitHubDiagnostics, verifyGitHubToken, getCachedDerived, cacheDerived, isStaleGitHubData, requirePersistentCache, invalidateCacheByScope, getCacheEntryMeta, getCachedGitHubPayload, classifySyncError };
