const { getCachedDerived, cacheDerived } = require("../../services/githubService");
const { priority } = require("./fileClassifier");
const { buildArchitecture, ANALYSIS_VERSION } = require("./architectureBuilder");

const { readSnapshotFiles } = require("../../services/repositorySnapshotService");

const MAX_FILES = 250;
const MAX_FILE_SIZE = 180 * 1024;

function architectureCacheKey(owner, repo, branch, commitSha) {
  const config=[MAX_FILES,MAX_FILE_SIZE,process.env.SNAPSHOT_MAX_FILES,process.env.SNAPSHOT_MAX_FILE_BYTES,process.env.SNAPSHOT_MAX_TOTAL_BYTES].join("-");
  return `architecture:v${ANALYSIS_VERSION}:${config}:${owner}/${repo}@${branch}:${commitSha}`;
}

function fileSize(file) {
  const declared = Number(file.size);
  const contentBytes = Buffer.byteLength(
    String(file.content || ""),
    "utf8"
  );

  return Math.max(
    Number.isFinite(declared) && declared > 0 ? declared : 0,
    contentBytes
  );
}

const scans = new Map();
function scanRepository(owner,repo,branch,knownSnapshot=null){
 const key=architectureCacheKey(owner,repo,branch,knownSnapshot?.commitSha||"");
 if(!scans.has(key))scans.set(key,scanOnce(owner,repo,branch,knownSnapshot).finally(()=>scans.delete(key)));
 return scans.get(key);
}
async function scanOnce(owner, repo, branch, knownSnapshot = null) {
  const start = Date.now();
  const commitSha = knownSnapshot?.commitSha || "";

  // 1. FAST PATH: If commitSha is known, check persistent/memory cache FIRST before touching GridFS!
  if (commitSha) {
    const cacheKey = architectureCacheKey(owner, repo, branch, commitSha);
    const cached = await getCachedDerived(cacheKey);
    if (cached) {
      console.log(`[Architecture] Cache HIT in ${Date.now() - start}ms for ${owner}/${repo}@${branch}:${commitSha.slice(0, 7)}`);
      return { ...cached, commitSha };
    }
  }

  // 2. Read snapshot metadata and files
  const tRead = Date.now();
  const {
    snapshot,
    files: storedFiles = [],
  } = await readSnapshotFiles(
    owner,
    repo,
    branch,
    commitSha
  );
  console.log(`[Architecture] Snapshot read took ${Date.now() - tRead}ms (files: ${storedFiles.length})`);

  if(!snapshot){
    const analysis = buildArchitecture([]);

    return {
      ...analysis,
      repository: { owner, repo },
      branch,
      analyzedAt: new Date().toISOString(),
      syncing: true,
      summary:
        "Source snapshot is syncing. Architecture will appear when the local snapshot is ready.",
      partial:true,truncated: true,
      limits: {
        maxFiles: MAX_FILES,
        analyzed: 0,
      },
    };
  }

  // 4. Double check cache with resolved snapshot commitSha
  const resolvedCacheKey = architectureCacheKey(
    owner,
    repo,
    branch,
    snapshot.commitSha
  );

  const cached = commitSha===snapshot.commitSha?null:await getCachedDerived(resolvedCacheKey);
  if (cached) {
    console.log(`[Architecture] Cache HIT (after snapshot resolution) in ${Date.now() - start}ms`);
    return { ...cached, commitSha: snapshot.commitSha };
  }

  // 5. Select the most useful files for architecture analysis

  const loaded = storedFiles
    .filter(
      (file) =>
        file &&
        file.content !== undefined &&
        !require("../aiSafety").sensitivePath(file.path) && fileSize(file) <= MAX_FILE_SIZE
    )
    .sort((a, b) => priority(b.path) - priority(a.path))
    .slice(0, MAX_FILES);

  // Build architecture from the selected repository files
  const analysis = buildArchitecture(loaded);
  const incomplete=storedFiles.length<(snapshot.files?.length||snapshot.fileCount||0);
  const partial=Boolean(incomplete||snapshot.truncated||storedFiles.length>loaded.length||analysis.parseFailures.length);
  const result = {
    ...analysis,
    partial,
    repository: { owner, repo },
    branch,
    // Every analysis is tied to the exact revision it was generated from.
    commitSha: snapshot.commitSha,
    analyzedAt: new Date().toISOString(),

    // Indicates whether some repository files were not analyzed
    truncated: Boolean(
      snapshot.truncated || storedFiles.length > loaded.length
    ),

    limits: {
      maxFiles: MAX_FILES,
      analyzed: loaded.length,
    },
  };

  // Store the derived architecture result
  if(!incomplete)await cacheDerived(resolvedCacheKey, result, {
    resourceType: "architecture",
    owner,
    repository: repo,
    branch,
    sha: snapshot.commitSha,
  });

  console.log(`[Architecture] Full pipeline completed and cached in ${Date.now() - start}ms`);
  return result;
}

module.exports = {
  scanRepository,
  architectureCacheKey,
};