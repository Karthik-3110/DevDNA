const mongoose = require("mongoose");

// Synchronization metadata is deliberately separate from cached repository
// data (GitHubCache) and from snapshot contents (RepositorySnapshot/GridFS).
// One document exists per owner/repository/branch so branches never share a
// commit SHA or freshness state.
const repositorySyncStateSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true },
  owner: { type: String, required: true, index: true },
  repository: { type: String, required: true, index: true },
  branch: { type: String, required: true, index: true },
  defaultBranch: { type: Boolean, default: false },

  // Observed remote HEAD versus the commit whose snapshot is active.
  latestCommitSHA: { type: String, default: "" },
  activeCommitSHA: { type: String, default: "" },
  previousCommitSHA: { type: String, default: "" },
  activeSnapshotId: { type: mongoose.Schema.Types.ObjectId, default: null },

  lastCheckedAt: { type: Date, default: null },
  // Last on-open freshness claim. Kept separate from lastCheckedAt so a queued
  // check does not make stale data look fresh before GitHub is contacted.
  lastOpenCheckAt: { type: Date, default: null },
  lastContentUpdatedAt:{type:Date,default:null},
  lastSyncedAt: { type: Date, default: null },
  lastAttemptedAt: { type: Date, default: null },
  nextSyncAt: { type: Date, default: null, index: true },
  lastAccessedAt: { type: Date, default: Date.now, index: true },

  syncStatus: {
    type: String,
    enum: ["idle", "queued", "checking", "syncing", "ready", "failed", "unauthorized", "not_found", "rate_limited", "network_error", "temporarily_unavailable", "internal_error"],
    default: "idle",
    index: true,
  },
  lastError: { type: String, default: "" },
  // Machine-readable reason for lastError (authentication_failed, rate_limited,
  // network_error, ...). lastError itself is a sanitized user-facing message.
  lastErrorCode: { type: String, default: "" },
  // Live stage/progress of the current synchronization, e.g.
  // { stage: "downloading files", current: 5, total: 12, updatedAt }. Cleared
  // on success; on failure it records the stage where the failure occurred.
  syncProgress: { type: mongoose.Schema.Types.Mixed, default: null },
  consecutiveFailures: { type: Number, default: 0 },
  changeSummary: { type: mongoose.Schema.Types.Mixed, default: null },

  // Short-lived lease used to stop two workers mutating the same branch.
  syncLockUntil: { type: Date, default: null, index: true },
  syncLockOwner: { type: String, default: "" },
}, { timestamps: true, minimize: false });

// The key is lowercase owner/repository plus the exact branch name, so
// "Feature" and "feature" remain independent branch identities.
repositorySyncStateSchema.index({ owner: 1, repository: 1, branch: 1 }, { unique: true });
repositorySyncStateSchema.index({ lastAccessedAt: 1, nextSyncAt: 1, syncStatus: 1 });

module.exports =
  mongoose.models.RepositorySyncState ||
  mongoose.model("RepositorySyncState", repositorySyncStateSchema);
