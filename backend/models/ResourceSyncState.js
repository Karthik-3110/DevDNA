const mongoose = require("mongoose");

// Freshness tracking for individual repository resources (metadata, commit
// activity, branch list). Source snapshots keep their richer state in
// RepositorySyncState; this collection only records, per resource, when a
// GitHub fetch last succeeded/failed so the UI never has to guess whether
// cached data is current. One document per owner/repository/resource/branch.
const resourceSyncStateSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true },
  owner: { type: String, required: true, index: true },
  repository: { type: String, required: true, index: true },
  resource: {
    type: String,
    enum: ["metadata", "activity", "branches"],
    required: true,
    index: true,
  },
  branch: { type: String, default: "", index: true },

  lastSuccessfulSyncAt: { type: Date, default: null },
  lastCheckedAt: { type: Date, default: null },
  lastAttemptedAt: { type: Date, default: null },

  syncStatus: {
    type: String,
    enum: ["idle", "queued", "checking", "syncing", "ready", "failed", "unauthorized", "not_found", "rate_limited", "network_error", "temporarily_unavailable", "internal_error"],
    default: "idle",
    index: true,
  },
  lastError: { type: String, default: "" },
  lastErrorCode: { type: String, default: "" },
  consecutiveFailures: { type: Number, default: 0 },
}, { timestamps: true, minimize: false });

resourceSyncStateSchema.index({ owner: 1, repository: 1, resource: 1, branch: 1 }, { unique: true });

module.exports =
  mongoose.models.ResourceSyncState ||
  mongoose.model("ResourceSyncState", resourceSyncStateSchema);
