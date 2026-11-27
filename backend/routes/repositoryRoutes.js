const express = require("express");
const {
  getRepository,
  getRepositoryBranches,
  getRepositoryContents,
  getRepositoryArchitecture,
  getRepositoryPreview,
  downloadRepositoryFile,
  downloadRepositoryFolder,
  downloadRepositoryArchive,
} = require("../controllers/repositoryController");

const router = express.Router();

router.get("/:owner/:repo", getRepository);
router.get("/:owner/:repo/branches", getRepositoryBranches);
router.get("/:owner/:repo/contents", getRepositoryContents);
router.get("/:owner/:repo/architecture", getRepositoryArchitecture);
router.get("/:owner/:repo/preview", getRepositoryPreview);
router.get("/:owner/:repo/download/file", downloadRepositoryFile);
router.get("/:owner/:repo/download/folder", downloadRepositoryFolder);
router.get("/:owner/:repo/download", downloadRepositoryArchive);

module.exports = router;
