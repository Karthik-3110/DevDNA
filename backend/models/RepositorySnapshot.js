const mongoose = require("mongoose");

// Source bytes live in MongoDB GridFS (persistent object storage); this
// collection is the small, queryable manifest and never stores code inline.
const repositorySnapshotSchema = new mongoose.Schema({
  owner: { type: String, required: true, index: true },
  repository: { type: String, required: true, index: true },
  branch: { type: String, required: true, index: true },
  commitSha: { type: String, required: true, index: true },
  // Commit whose snapshot the staged file list was derived from. A snapshot is
  // only published as active after validation for its own commit SHA.
  baseCommitSha: { type: String, default: "", index: true },
  status: { type: String, enum: ["queued", "syncing", "ready", "failed"], default: "queued", index: true },
  files: [{ path: String, sha: String, size: Number, language: String, storageId: mongoose.Schema.Types.ObjectId }],
  fileCount: { type: Number, default: 0 },
  totalBytes: { type: Number, default: 0 },
  truncated: { type: Boolean, default: false },
  changeSummary: { type: mongoose.Schema.Types.Mixed, default: null },
  error: { type: String, default: "" },
  syncedAt: Date,
}, { timestamps: true, minimize: false });

repositorySnapshotSchema.index({ owner: 1, repository: 1, branch: 1, commitSha: 1 }, { unique: true });
repositorySnapshotSchema.index({ owner: 1, repository: 1, branch: 1, status: 1, syncedAt: -1 });
module.exports = mongoose.models.RepositorySnapshot || mongoose.model("RepositorySnapshot", repositorySnapshotSchema);
