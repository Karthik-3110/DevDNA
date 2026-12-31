const express = require("express");
const { getUserProfile } = require("../controllers/userController");
const { getUserRepositories } = require("../controllers/repositoryController");

const router = express.Router();
const {identity,profileAccess}=require("../services/access");
router.use(identity());

router.get("/:username/repos", profileAccess, getUserRepositories);
router.get("/:username", profileAccess, getUserProfile);

module.exports = router;
