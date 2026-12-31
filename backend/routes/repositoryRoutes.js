const express = require("express");
const {
  getRepository,
  getRepositoryBranches,
  getRepositoryActivity,
  getRepositoryContents,
  getRepositoryArchitecture,
  getRepositoryPreview,
  summarizeReadmeRepository,
  syncRepositoryHandler,
  getRepositorySyncStatus,
  downloadRepositoryFile,
  downloadRepositoryFolder,
  downloadRepositoryArchive,
} = require("../controllers/repositoryController");
const { identity, registered, repository } = require("../services/access");
const router = express.Router();
router.use(identity(),registered);
const chat = (name) => (req, res, next) =>
  require("../controllers/chatController")[name](req, res).catch(next);
const access = repository();
router.post("/:owner/:repo/open", access, getRepository);
router.post("/:owner/:repo/report", access, require("../controllers/reportController"));
router.get("/:owner/:repo/chat/status", access, chat("getChatStatus"));
router.get("/:owner/:repo/chat/conversations", access, chat("listChatConversations"));
router.patch(
  "/:owner/:repo/chat/conversations/:conversationId",
  access,
  chat("renameChatConversation"),
);
router.delete(
  "/:owner/:repo/chat/conversations/:conversationId",
  access,
  chat("deleteChatConversation"),
);
router.post("/:owner/:repo/chat/stream", access, chat("postChatStream"));
router.post("/:owner/:repo/chat", access, chat("postChat"));
router.get("/chat/:conversationId", chat("getChatConversation"));
router.get("/:owner/:repo", access, getRepository);
router.get("/:owner/:repo/branches", access, getRepositoryBranches);
router.get("/:owner/:repo/activity", access, getRepositoryActivity);
router.get("/:owner/:repo/contents", access, getRepositoryContents);
router.get("/:owner/:repo/architecture", access, getRepositoryArchitecture);
router.post("/:owner/:repo/readme-summary", access, summarizeReadmeRepository);
router.post("/:owner/:repo/sync", access, syncRepositoryHandler);
router.get("/:owner/:repo/sync", access, getRepositorySyncStatus);
router.get("/:owner/:repo/preview", access, getRepositoryPreview);
router.get("/:owner/:repo/download/file", access, downloadRepositoryFile);
router.get("/:owner/:repo/download/folder", access, downloadRepositoryFolder);
router.get("/:owner/:repo/download", access, downloadRepositoryArchive);

module.exports = router;
