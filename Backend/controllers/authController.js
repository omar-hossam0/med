const authService = require("../services/authService");
const invitationService = require("../services/invitationService");
const { SESSION_COOKIE_NAME, extractToken } = require("../middleware/auth");
const { getFirebaseAuth } = require("../config/firebase");
const emailVerificationService = require("../services/emailVerificationService");
const {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  setCsrfCookie,
} = require("../middleware/csrf");

/**
 * Helper to build secure cookie options for session token.
 */
function getSessionCookieOptions(expiresAt) {
  const isProduction = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "strict" : "lax",
    path: "/",
    expires: expiresAt || new Date(Date.now() + authService.SESSION_TTL_MS),
  };
}

/**
 * A session row is only useful if its token actually reaches the browser. When
 * the client disconnects before the response is flushed — a closed sign-in
 * popup, a cancelled fetch, a tab closed mid-request — the freshly minted row
 * would otherwise sit in `sessions` until expiry with no client able to use it.
 * Revoke it the moment we know delivery failed.
 */
function revokeSessionIfUndelivered(res, token) {
  res.on("close", () => {
    if (!res.writableEnded) {
      authService.revokeSession(token).catch(() => {});
    }
  });
}

/**
 * POST /api/auth/register
 * Public patient self-registration.
 */
async function register(req, res, next) {
  try {
    const { full_name, email, password, date_of_birth, phone, gender } = req.body;

    // Only the three credential fields are read by name; any other body key
    // (role, roles, status, created_by, …) is ignored, so public registration
    // can never assign a privileged account.
    const user = await authService.registerPatient({
      fullName: full_name,
      email,
      password,
      dateOfBirth: date_of_birth,
      phone,
      gender,
    });

    let verification = null;
    try {
      verification = await emailVerificationService.issueVerification({
        userId: user.id,
        email: user.email,
        fullName: user.full_name,
      });
    } catch (mailError) {
      console.error("[email] Verification email could not be sent:", mailError.message);
    }

    res.status(201).json({
      success: true,
      message:
        "Account created. Check your email to verify your address before signing in.",
      user,
      verificationRequired: true,
      email: user.email,
      verificationSent: Boolean(verification?.delivered),
      previewUrl: verification?.previewUrl,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/login
 * Common sign-in endpoint for Patient and Admin accounts.
 */
async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    const { token, expiresAt, user, profileComplete } =
      await authService.authenticateUser({
        email,
        password,
      });

    // Send session token in HttpOnly cookie
    revokeSessionIfUndelivered(res, token);
    res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(expiresAt));

    // Provide a session-bound, signed CSRF token for state-changing requests
    const csrfToken = generateCsrfToken(token);
    setCsrfCookie(res, csrfToken);

    res.status(200).json({
      success: true,
      message: "Signed in successfully.",
      user,
      csrfToken,
      profileComplete,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/auth/me
 * Retrieves the currently authenticated user's profile and roles.
 */
async function getMe(req, res, next) {
  try {
    // req.user was populated by requireAuth middleware
    res.status(200).json({
      authenticated: true,
      user: req.user,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/logout
 * Revokes current session in PostgreSQL and clears cookies.
 */
async function logout(req, res, next) {
  try {
    const token = extractToken(req);

    if (token) {
      await authService.revokeSession(token);
    }

    const isProduction = process.env.NODE_ENV === "production";
    const clearOptions = {
      path: "/",
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
    };

    res.clearCookie(SESSION_COOKIE_NAME, clearOptions);
    res.clearCookie(CSRF_COOKIE_NAME, {
      ...clearOptions,
      httpOnly: false,
    });

    res.status(200).json({
      success: true,
      message: "Signed out successfully.",
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/activate
 * Public: consumes a single-use invitation or password-reset token and sets
 * the account password. The token is the credential, so this endpoint does not
 * require a session.
 */
async function activate(req, res, next) {
  try {
    const { token, password } = req.body;

    const result = await invitationService.activate({
      token,
      password,
      context: {
        ip: req.ip || null,
        userAgent: req.get("user-agent") || null,
      },
    });

    res.status(200).json({
      success: true,
      message: "Your password is set. You can now sign in.",
      user: result,
    });
  } catch (err) {
    next(err);
  }
}


/**
 * POST /api/auth/google
 * Verifies a Firebase Google ID token, links/creates the PostgreSQL patient
 * account, then issues the same HttpOnly session + CSRF cookie as password
 * login. Firebase is not used as a database.
 */
async function googleLogin(req, res, next) {
  try {
    const { idToken } = req.body;

    if (!idToken || typeof idToken !== "string") {
      return res.status(400).json({
        success: false,
        message: "A Firebase ID token is required.",
      });
    }

    let decoded;
    try {
      decoded = await getFirebaseAuth().verifyIdToken(idToken, true);
    } catch {
      return res.status(401).json({
        success: false,
        message: "Google sign-in could not be verified. Please try again.",
      });
    }

    if (!decoded.email || !decoded.email_verified) {
      return res.status(401).json({
        success: false,
        message: "Your Google email is not verified.",
      });
    }

    if (decoded.firebase?.sign_in_provider !== "google.com") {
      return res.status(401).json({
        success: false,
        message: "Please sign in with Google.",
      });
    }

    const result = await authService.authenticateWithFirebase({
      uid: decoded.uid,
      email: decoded.email,
      fullName: decoded.name,
      emailVerified: decoded.email_verified,
    });

    if (result.verificationRequired) {
      let verification = null;
      try {
        verification = await emailVerificationService.issueVerification({
          userId: result.user.id,
          email: result.user.email,
          fullName: result.user.full_name,
        });
      } catch (mailError) {
        console.error("[email] Verification email could not be sent:", mailError.message);
      }

      return res.status(202).json({
        success: true,
        message:
          "Check your email to verify your address before signing in.",
        verificationRequired: true,
        email: result.user.email,
        verificationSent: Boolean(verification?.delivered),
        previewUrl: verification?.previewUrl,
      });
    }

    const { token, expiresAt, user, profileComplete, isNewUser } = result;

    revokeSessionIfUndelivered(res, token);
    res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(expiresAt));

    const csrfToken = generateCsrfToken(token);
    setCsrfCookie(res, csrfToken);

    res.status(200).json({
      success: true,
      message: isNewUser
        ? "Account created with Google. Complete your profile to continue."
        : "Signed in with Google.",
      user,
      csrfToken,
      profileComplete,
      isNewUser,
    });
  } catch (err) {
    next(err);
  }
}


/**
 * POST /api/auth/verify-email
 * Consume a single-use email verification token.
 */
async function verifyEmail(req, res, next) {
  try {
    const { token } = req.body;
    const result = await emailVerificationService.verifyEmailToken(token);

    // Possession of the emailed token already proves control of the mailbox, so
    // verification is a sign-in in its own right. Issuing the session here
    // removes the old "verify, then sign in a second time" detour that left
    // every new Google patient staring at the login form again.
    if (!result.user) {
      return res.status(200).json({
        success: true,
        message: "Email verified. You can now sign in.",
        authenticated: false,
        email: result.email,
      });
    }

    const session = await authService.createSessionForUser(result.user);
    revokeSessionIfUndelivered(res, session.token);

    res.cookie(SESSION_COOKIE_NAME, session.token, getSessionCookieOptions(session.expiresAt));

    const csrfToken = generateCsrfToken(session.token);
    setCsrfCookie(res, csrfToken);

    res.status(200).json({
      success: true,
      message: "Email verified. Welcome to Medora.",
      authenticated: true,
      email: session.user.email,
      user: session.user,
      csrfToken,
      profileComplete: Boolean(session.profileComplete),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/verification/resend
 * Generic response to avoid account enumeration.
 */
async function resendVerification(req, res, next) {
  try {
    const { email } = req.body;
    const result = await emailVerificationService.resendVerification(email);

    res.status(200).json({
      success: true,
      message:
        "If an unverified patient account exists for this email, a new verification link has been sent.",
      previewUrl: result.previewUrl,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  register,
  login,
  googleLogin,
  verifyEmail,
  resendVerification,
  getMe,
  logout,
  activate,
};
