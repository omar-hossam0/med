const nodemailer = require("nodemailer");

/**
 * Transactional email adapter.
 *
 * Supported providers:
 *   • Resend  — RESEND_API_KEY + MAIL_FROM
 *   • SMTP    — SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS + MAIL_FROM
 *
 * In development, when neither is configured, the verification link is logged
 * to the backend console and returned to the caller as a preview URL so the
 * flow can still be tested end-to-end.
 */

function isMailConfigured() {
  return Boolean(
    (process.env.RESEND_API_KEY && process.env.MAIL_FROM) ||
      (process.env.SMTP_HOST && process.env.MAIL_FROM)
  );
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

  if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) {
    await sendViaResend({ to, ...message });
    return { delivered: true };
  }

  if (process.env.SMTP_HOST && process.env.MAIL_FROM) {
    await sendViaSmtp({ to, ...message });
    return { delivered: true };
  }

  if (process.env.NODE_ENV !== "production") {
    console.warn(`[email] Mail is not configured. Verification link for ${to}:\n${verificationUrl}`);
    return { delivered: false, previewUrl: verificationUrl };
  }

  const error = new Error("Email delivery is not configured.");
  error.statusCode = 503;
  throw error;
}

module.exports = {
  isMailConfigured,
  sendVerificationEmail,
};
