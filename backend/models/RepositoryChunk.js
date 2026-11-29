const mongoose = require("mongoose");

const repositoryChunkSchema = new mongoose.Schema({
  owner: { type: String, required: true, index: true },
  repository: { type: String, required: true, index: true },
  branch: { type: String, required: true, index: true },
  commitSha: { type: String, default: "", index: true },
  path: { type: String, required: true },
  language: { type: String, default: "" },
  fileType: { type: String, default: "source" },
  symbol: { type: String, default: "" },
  chunkIndex: { type: Number, required: true },
  startLine: { type: Number, required: true },
  endLine: { type: Number, required: true },
  content: { type: String, required: true },
  contentHash: { type: String, required: true },
  embedding: { type: [Number], default: undefined },
  embeddingModel: { type: String, default: "" },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  indexedAt: { type: Date, default: Date.now },
}, { timestamps: true });

repositoryChunkSchema.index({ owner: 1, repository: 1, branch: 1, commitSha: 1, path: 1, chunkIndex: 1 }, { unique: true });
repositoryChunkSchema.index({ owner: 1, repository: 1, branch: 1, commitSha: 1, path: 1 });

module.exports = mongoose.models.RepositoryChunk || mongoose.model("RepositoryChunk", repositoryChunkSchema);
