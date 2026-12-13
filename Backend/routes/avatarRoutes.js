const express = require("express");
const avatarController = require("../controllers/avatarController");
const { requireAuth } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/csrf");
const { clinicalMutationLimiter } = require("../middleware/rateLimiter");
const { singleAvatarFile } = require("../middleware/upload");

// Mounted at /api/avatars. Scoped here rather than at /api on purpose: a blanket
// `requireAuth` at /api would run for every API request and reject the internal
// agent routes, which authenticate with a service token instead of a session.
const router = express.Router();

// Every role manages its own picture. The account is always the session's
// account: there is no route that uploads or deletes a picture for someone
// else, so an administrator cannot impersonate another user's photo.
router.use(requireAuth);

// CSRF runs before multipart parsing: it only needs headers, and rejecting a
// forged request before buffering an image is cheaper.
router.post("/me", clinicalMutationLimiter, verifyCsrf, singleAvatarFile, avatarController.upload);
router.get("/me", avatarController.me);
router.delete("/me", clinicalMutationLimiter, verifyCsrf, avatarController.remove);

// Reading is authenticated but not role-restricted: a picture is identity, not
// clinical data, and it is rendered in directories across every role.
router.get("/:userId", avatarController.get);

module.exports = router;
