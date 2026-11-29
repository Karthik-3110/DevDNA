const express = require("express");
const {
  getRepository,
  getRepositoryBranches,
  getRepositoryActivity,
  getRepositoryContents,
  getRepositoryArchitecture,
  getRepositoryPreview,
  summarizeReadmeRepository,
  downloadRepositoryFile,
  downloadRepositoryFolder,
  downloadRepositoryArchive,
} = require("../controllers/repositoryController");
const { getChatStatus, postChat, getChatConversation } = require("../controllers/chatController");

const router = express.Router();

router.get("/:owner/:repo/chat/status", getChatStatus);
router.post("/:owner/:repo/chat", postChat);
router.get("/chat/:conversationId", getChatConversation);
router.get("/:owner/:repo", getRepository);
router.get("/:owner/:repo/branches", getRepositoryBranches);
router.get("/:owner/:repo/activity", getRepositoryActivity);
router.get("/:owner/:repo/contents", getRepositoryContents);
router.get("/:owner/:repo/architecture", getRepositoryArchitecture);
router.post("/:owner/:repo/readme-summary", summarizeReadmeRepository);
router.get("/:owner/:repo/preview", getRepositoryPreview);
router.get("/:owner/:repo/download/file", downloadRepositoryFile);
router.get("/:owner/:repo/download/folder", downloadRepositoryFolder);
router.get("/:owner/:repo/download", downloadRepositoryArchive);

module.exports = router;
