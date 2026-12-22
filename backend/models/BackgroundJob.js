const mongoose = require("mongoose");

const backgroundJobSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true },
  type: { type: String, enum: ["snapshot", "index", "sync", "architecture", "prefetch"], required: true, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["queued", "running", "complete", "failed"], default: "queued", index: true },
  attempts: { type: Number, default: 0 },
  runAfter: { type: Date, default: Date.now, index: true },
  lockedUntil: { type: Date, default: null, index: true },
  error: { type: String, default: "" },
}, { timestamps: true, minimize: false });

backgroundJobSchema.index({ status: 1, runAfter: 1, lockedUntil: 1 });
module.exports = mongoose.models.BackgroundJob || mongoose.model("BackgroundJob", backgroundJobSchema);
