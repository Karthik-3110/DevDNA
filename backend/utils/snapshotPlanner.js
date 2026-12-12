// Pure helpers used by the snapshot synchronizer. Keeping the planning logic
// free of I/O makes the add/modify/delete/rename behaviour directly testable.

function normalizePath(value) {
  return String(value || "").trim();
}

/**
 * Decide whether a previous snapshot's blobs can be reused for a new tree.
 *
 * Blobs are content-addressed by SHA, so a renamed file can reuse its stored
 * bytes even though its path changed. Files whose SHA is not present in the
 * previous snapshot must be downloaded.
 */
function planSnapshotFiles({ treeEntries = [], previousFiles = [], isCandidate = () => true } = {}) {
  const previousByPath = new Map();
  const previousBySha = new Map();
  for (const file of previousFiles) {
    const path = normalizePath(file?.path);
    if (!path) continue;
    previousByPath.set(path, file);
    const sha = normalizePath(file?.sha);
    if (sha && file?.storageId && !previousBySha.has(sha)) previousBySha.set(sha, file);
  }

  const candidates = [];
  const candidatePaths = new Set();
  for (const entry of treeEntries) {
    if (!entry || entry.type !== "blob" || !normalizePath(entry.path)) continue;
    if (!isCandidate(entry)) continue;
    candidates.push(entry);
    candidatePaths.add(entry.path);
  }

  const reuse = [];
  const fetch = [];
  const renamed = [];
  const added = [];
  const modified = [];
  let unchanged = 0;

  for (const entry of candidates) {
    const exact = previousByPath.get(entry.path);
    const sha = normalizePath(entry.sha);
    if (exact && exact.storageId && normalizePath(exact.sha) === sha) {
      reuse.push({
        path: entry.path,
        sha,
        size: Number(exact.size || entry.size || 0),
        storageId: exact.storageId,
        previousPath: entry.path,
      });
      unchanged += 1;
      continue;
    }

    const bySha = sha ? previousBySha.get(sha) : null;
    if (bySha?.storageId) {
      const previousPath = normalizePath(bySha.path);
      reuse.push({
        path: entry.path,
        sha,
        size: Number(bySha.size || entry.size || 0),
        storageId: bySha.storageId,
        previousPath,
      });
      if (exact) {
        modified.push(entry.path);
      } else {
        added.push(entry.path);
        if (previousPath && previousPath !== entry.path && !candidatePaths.has(previousPath)) {
          renamed.push({ from: previousPath, to: entry.path, sha });
        }
      }
      continue;
    }

    fetch.push(entry);
    if (exact) modified.push(entry.path);
    else added.push(entry.path);
  }

  const deleted = [];
  for (const previousPath of previousByPath.keys()) {
    if (!candidatePaths.has(previousPath)) deleted.push(previousPath);
  }

  return {
    candidates,
    reuse,
    fetch,
    added,
    modified,
    deleted,
    renamed,
    unchanged,
    counts: {
      candidates: candidates.length,
      reused: reuse.length,
      fetched: fetch.length,
      added: added.length,
      modified: modified.length,
      deleted: deleted.length,
      renamed: renamed.length,
      unchanged,
    },
  };
}

/**
 * GitHub's compare endpoint returns at most 300 changed files and may stop
 * being authoritative for large or diverged comparisons. When in doubt the
 * caller must fall back to walking the complete tree for the target commit.
 */
function isCompareComplete(compare, maxFiles = 300) {
  if (!compare || typeof compare !== "object") return false;
  if (compare.truncated === true) return false;
  const status = String(compare.status || "");
  if (status === "diverged" || status === "behind") return false;
  if (status !== "ahead" && status !== "identical") return false;
  if (!Array.isArray(compare.files)) return false;
  if (compare.files.length >= maxFiles) return false;
  return true;
}

/**
 * Decide whether an observed branch HEAD requires new snapshot work. The
 * active commit, never the newest observed commit, is the comparison point so
 * a failed sync can be retried without losing the last valid snapshot.
 */
function detectBranchChange(state, latestCommitSHA) {
  const latest = normalizePath(latestCommitSHA);
  const active = normalizePath(state?.activeCommitSHA);
  const checked = normalizePath(state?.latestCommitSHA);
  if (!latest) {
    return { changed: false, firstSync: false, activeCommitSHA: active, latestCommitSHA: "" };
  }
  return {
    changed: !active || active !== latest,
    // Re-observing a failed target commit should not be treated as "no change".
    retryPending: Boolean(checked && checked === latest && active !== latest),
    firstSync: !active,
    activeCommitSHA: active,
    latestCommitSHA: latest,
  };
}

function summarizeCompare(compare) {
  const status = String(compare?.status || "");
  const files = Array.isArray(compare?.files) ? compare.files : [];
  const summary = { added: 0, modified: 0, deleted: 0, renamed: 0, status };
  for (const file of files) {
    if (file?.status === "added") summary.added += 1;
    else if (file?.status === "removed") summary.deleted += 1;
    else if (file?.status === "renamed") summary.renamed += 1;
    else summary.modified += 1;
  }
  summary.files = files.length;
  summary.totalCommits = Number(compare?.total_commits || 0);
  summary.complete = isCompareComplete(compare);
  return summary;
}

module.exports = {
  planSnapshotFiles,
  isCompareComplete,
  detectBranchChange,
  summarizeCompare,
};
