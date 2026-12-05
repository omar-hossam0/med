const express = require("express");
const authController = require("../controllers/authController");
const accountSecurityController = require("../controllers/accountSecurityController");
const { requireAuth } = require("../middleware/auth");
const {
  loginRateLimiter,
  activationLimiter,
  verificationLimiter,
  securityActionLimiter,
} = require("../middleware/rateLimiter");
const { verifyCsrf } = require("../middleware/csrf");

const router = express.Router();

// Public endpoints
router.post("/register", authController.register);
router.post("/login", loginRateLimiter, authController.login);
router.post("/google", loginRateLimiter, authController.googleLogin);
router.post("/verify-email", verificationLimiter, authController.verifyEmail);
router.post("/verification/resend", verificationLimiter, authController.resendVerification);

// Invitation / password-reset token consumption. Public by design: the token is
// the credential. Rate-limited because every call hashes a password.
router.post("/activate", activationLimiter, authController.activate);

// Authenticated session endpoints
router.get("/me", requireAuth, authController.getMe);
router.post("/logout", requireAuth, verifyCsrf, authController.logout);

/* ------------------------------------------------------------------ */
/* Account security — session required, CSRF on every mutation         */
/* ------------------------------------------------------------------ */

router.get("/security", requireAuth, accountSecurityController.securityStatus);

router.post(
  "/password/change",
  requireAuth,
  securityActionLimiter,
  verifyCsrf,
  accountSecurityController.changePassword
);

router.get("/sessions", requireAuth, accountSecurityController.listSessions);

router.delete(
  "/sessions/:id",
  requireAuth,
  securityActionLimiter,
  verifyCsrf,
  accountSecurityController.revokeSession
);

router.post(
  "/logout-all",
  requireAuth,
  securityActionLimiter,
  verifyCsrf,
  accountSecurityController.revokeAllSessions
);

module.exports = router;
