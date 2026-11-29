const mongoose = require("mongoose");

const repositoryKnowledgeSchema = new mongoose.Schema({
  owner: { type: String, required: true, index: true },
  repository: { type: String, required: true, index: true },
  branch: { type: String, required: true, index: true },
  commitSha: { type: String, default: "", index: true },
  status: { type: String, enum: ["queued", "indexing", "ready", "failed"], default: "queued" },
  stage: { type: String, default: "" },
  fileCount: { type: Number, default: 0 },
  totalFiles: { type: Number, default: 0 },
  chunkCount: { type: Number, default: 0 },
  indexedChunks: { type: Number, default: 0 },
  architecture: { type: mongoose.Schema.Types.Mixed, default: null },
  contentHash: { type: String, default: "" },
  error: { type: String, default: "" },
  indexedAt: { type: Date },
}, { timestamps: true });

repositoryKnowledgeSchema.index({ owner: 1, repository: 1, branch: 1, commitSha: 1 }, { unique: true });

module.exports = mongoose.models.RepositoryKnowledge || mongoose.model("RepositoryKnowledge", repositoryKnowledgeSchema);
