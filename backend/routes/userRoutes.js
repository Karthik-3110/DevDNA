const express = require("express");
const { getUserProfile } = require("../controllers/userController");
const { getUserRepositories } = require("../controllers/repositoryController");

const router = express.Router();

router.get("/:username/repos", getUserRepositories);
router.get("/:username", getUserProfile);

module.exports = router;
