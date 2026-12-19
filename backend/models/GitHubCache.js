const mongoose = require("mongoose");

// One cache collection is deliberately shared by every GitHub resource.  The
// key contains the canonical API path and parameters, so branch/path/blob-SHA
// scoped values cannot be confused with data from a different revision.
const githubCacheSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true },
  resourceType: { type: String, required: true, index: true },
  owner: { type: String, default: "", index: true },
  repository: { type: String, default: "", index: true },
  branch: { type: String, default: "", index: true },
  path: { type: String, default: "" },
  sha: { type: String, default: "", index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  etag: { type: String, default: "" },
  lastModified: { type: String, default: "" },
  payloadHash: { type: String, default: "" },
  fetchedAt: { type: Date, default: Date.now, index: true },
  lastSyncedAt: { type: Date, default: Date.now, index: true },
  syncStatus: { type: String, enum: ["cached", "syncing", "updated", "stale", "failed"], default: "updated", index: true },
  lastError: { type: String, default: "" },
  freshUntil: { type: Date, required: true, index: true },
  staleUntil: { type: Date, required: true },
}, { timestamps: true, minimize: false });

githubCacheSchema.index({ owner: 1, repository: 1, branch: 1, resourceType: 1 });
githubCacheSchema.index({ resourceType: 1, lastSyncedAt: 1, syncStatus: 1 });

module.exports = mongoose.models.GitHubCache || mongoose.model("GitHubCache", githubCacheSchema);
