const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  content: { type: String, required: true },
  sources: { type: [mongoose.Schema.Types.Mixed], default: [] },
  actions: { type: [mongoose.Schema.Types.Mixed], default: [] },
}, { timestamps: true, _id: false });

const chatConversationSchema = new mongoose.Schema({
  conversationId: { type: String, required: true, unique: true, index: true },
  sessionId: { type: String, default: "", index: true },
  owner: { type: String, required: true, index: true },
  repository: { type: String, required: true, index: true },
  branch: { type: String, required: true, index: true },
  title: { type: String, default: "New Chat" },
  messages: { type: [messageSchema], default: [] },
}, { timestamps: true });

chatConversationSchema.index({ owner: 1, repository: 1, branch: 1, updatedAt: -1 });

module.exports = mongoose.models.ChatConversation || mongoose.model("ChatConversation", chatConversationSchema);
