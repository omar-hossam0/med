const nodemailer = require("nodemailer");
const MAIL_REQUEST_TIMEOUT_MS = 10_000;

/**
 * Transactional email adapter.
 *
 * Supported providers:
 *   • Resend  — RESEND_API_KEY + MAIL_FROM
 *   • SMTP    — SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS + MAIL_FROM
 *
 * Set MAIL_PROVIDER=resend|smtp to choose explicitly. Without it, Resend wins
 * whenever its key is present — which is a trap when both are configured, since
 * a Resend account with no verified domain only delivers to its own owner.
 *
 * In development, when neither is configured, the caller gets a preview
 * URL. The link is a credential and must stay out of logs.
 */

/**
 * Decide which transport to use. A misconfiguration is reported rather than
 * silently downgraded to the development fallback, so a typo in MAIL_PROVIDER
 * can never look like a successful send that quietly emailed nobody.
 */
function selectProvider() {
  const explicit = (process.env.MAIL_PROVIDER || "").trim().toLowerCase();
  const hasResend = Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
  const hasSmtp = Boolean(process.env.SMTP_HOST && process.env.MAIL_FROM);

  if (explicit) {
    if (explicit !== "resend" && explicit !== "smtp") {
      return {
        provider: null,
        error: `MAIL_PROVIDER must be "resend" or "smtp" (got "${process.env.MAIL_PROVIDER}").`,
      };
    }
    if (explicit === "resend" && !hasResend) {
      return {
        provider: null,
        error: "MAIL_PROVIDER=resend, but RESEND_API_KEY and MAIL_FROM are not both set.",
      };
    }
    if (explicit === "smtp" && !hasSmtp) {
      return {
        provider: null,
        error: "MAIL_PROVIDER=smtp, but SMTP_HOST and MAIL_FROM are not both set.",
      };
    }
    return { provider: explicit };
  }

  if (hasResend) return { provider: "resend" };
  if (hasSmtp) return { provider: "smtp" };
  return { provider: null };
}

function isMailConfigured() {
  return selectProvider().provider !== null;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function buildVerificationEmail({ name, verificationUrl }) {
  const safeName = escapeHtml(name || "there");
  const safeUrl = escapeHtml(verificationUrl);

  return {
    subject: "Verify your Medora email",
    text: [
      `Hi ${name || "there"},`,
      "",
      "Thanks for creating a Medora account. Confirm your email address to finish signing up:",
      verificationUrl,
      "",
      "This link expires in 24 hours. If you did not create this account, you can ignore this email.",
      "",
      "— Medora",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:32px 16px;background:#f4faf8;font-family:Arial,Helvetica,sans-serif;color:#0f2d4a">
        <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dcece7;border-radius:18px;overflow:hidden">
          <div style="padding:24px 28px;background:#0a9189;color:#ffffff">
            <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em">Medora</div>
            <div style="margin-top:4px;font-size:12px;opacity:.85">Healthcare, connected.</div>
          </div>
          <div style="padding:28px">
            <h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;color:#0f2d4a">Verify your email</h1>
            <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#4b5f6b">Hi ${safeName},</p>
            <p style="margin:0 0 20px;font-size:14px;line-height:1.65;color:#4b5f6b">
              Thanks for creating a Medora account. Confirm your email address to finish signing up.
            </p>
            <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#0a9189;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">
              Verify email
            </a>
            <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#8a99a8">
              This link expires in 24 hours. If you did not create this account, you can ignore this email.
            </p>
          </div>
        </div>
      </div>
    `,
  };
}

async function sendViaResend({ to, subject, html, text }) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(MAIL_REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      from: process.env.MAIL_FROM,
      to: [to],
      subject,
      html,
      text,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Resend rejected the email (${response.status}): ${detail.slice(0, 200)}`);
  }
}

async function sendViaSmtp({ to, subject, html, text }) {
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    connectionTimeout: MAIL_REQUEST_TIMEOUT_MS,
    greetingTimeout: MAIL_REQUEST_TIMEOUT_MS,
    socketTimeout: MAIL_REQUEST_TIMEOUT_MS,
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
  });

  await transporter.sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject,
    html,
    text,
  });
}

async function sendVerificationEmail({ to, name, verificationUrl }) {
  const message = buildVerificationEmail({ name, verificationUrl });
  const { provider, error } = selectProvider();

  if (provider === "resend") {
    await sendViaResend({ to, ...message });
    return { delivered: true };
  }

  if (provider === "smtp") {
    await sendViaSmtp({ to, ...message });
    return { delivered: true };
  }

  // An explicit but broken MAIL_PROVIDER must fail loudly, in every environment.
  if (error) {
    const misconfigured = new Error(error);
    misconfigured.statusCode = 503;
    throw misconfigured;
  }

  if (process.env.NODE_ENV !== "production") {
    console.warn("[email] Mail is not configured. Using a verification preview.");
    return { delivered: false, previewUrl: verificationUrl };
  }

  const notConfigured = new Error("Email delivery is not configured.");
  notConfigured.statusCode = 503;
  throw notConfigured;
}

function buildActivationEmail({ name, activationUrl, expiresInHours }) {
  const safeName = escapeHtml(name || "there");
  const safeUrl = escapeHtml(activationUrl);
  const hours = Number(expiresInHours) > 0 ? Number(expiresInHours) : 168;
  const expiryText = hours >= 24 && hours % 24 === 0
    ? `${hours / 24} day${hours / 24 === 1 ? "" : "s"}`
    : `${hours} hours`;

  return {
    subject: "Activate your Medora account",
    text: [
      `Hi ${name || "there"},`,
      "",
      "The Medora front desk created a patient account for you. Set your password to activate it:",
      activationUrl,
      "",
      `This link expires in ${expiryText}. If you were not expecting this, contact the clinic.`,
      "",
      "— Medora",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:32px 16px;background:#f4faf8;font-family:Arial,Helvetica,sans-serif;color:#0f2d4a">
        <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dcece7;border-radius:18px;overflow:hidden">
          <div style="padding:24px 28px;background:#0a9189;color:#ffffff">
            <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em">Medora</div>
            <div style="margin-top:4px;font-size:12px;opacity:.85">Healthcare, connected.</div>
          </div>
          <div style="padding:28px">
            <h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;color:#0f2d4a">Activate your account</h1>
            <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#4b5f6b">Hi ${safeName},</p>
            <p style="margin:0 0 20px;font-size:14px;line-height:1.65;color:#4b5f6b">
              The Medora front desk created a patient account for you. Set your password to activate it.
            </p>
            <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#0a9189;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">
              Activate account
            </a>
            <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#8a99a8">
              This link expires in ${escapeHtml(expiryText)}. If you were not expecting this, contact the clinic.
            </p>
          </div>
        </div>
      </div>
    `,
  };
}

/**
 * Send a front-desk activation invite.
 *
 * Uses the SAME provider selection and the SAME honest-failure behaviour as
 * sendVerificationEmail: an explicit but broken MAIL_PROVIDER throws 503 in
 * every environment rather than silently degrading to the dev preview.
 *
 * The caller must never surface `previewUrl` to a receptionist — a link in a
 * response means the real transport did not run.
 */
async function sendActivationEmail({ to, name, activationUrl, expiresInHours = 168 }) {
  const message = buildActivationEmail({ name, activationUrl, expiresInHours });
  const { provider, error } = selectProvider();

  if (provider === "resend") {
    await sendViaResend({ to, ...message });
    return { delivered: true };
  }

  if (provider === "smtp") {
    await sendViaSmtp({ to, ...message });
    return { delivered: true };
  }

  if (error) {
    const misconfigured = new Error(error);
    misconfigured.statusCode = 503;
    throw misconfigured;
  }

  if (process.env.NODE_ENV !== "production") {
    console.warn("[email] Mail is not configured. Using an activation preview.");
    return { delivered: false, previewUrl: activationUrl };
  }

  const notConfigured = new Error("Email delivery is not configured.");
  notConfigured.statusCode = 503;
  throw notConfigured;
}

module.exports = {
  isMailConfigured,
  selectProvider,
  sendVerificationEmail,
  sendActivationEmail,
};
