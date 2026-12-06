#!/usr/bin/env node
/**
 * Verify outbound email configuration in isolation.
 *
 *   npm run mail:test -- you@example.com
 *
 * Uses the same adapter as the real verification flow, so a success here means
 * actual verification emails will be delivered too. Nothing is written to the
 * database and no account is created.
 */
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const emailService = require("../services/emailService");

async function main() {
  const to = process.argv[2];

  if (!to || !to.includes("@")) {
    console.error("Usage: npm run mail:test -- you@example.com");
    process.exit(1);
  }

  const { provider } = emailService.selectProvider();

  const transport =
    provider === "resend"
      ? "Resend (HTTP API)"
      : provider === "smtp"
        ? `SMTP ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}`
        : "none";

  console.log("MAIL_PROVIDER:    ", process.env.MAIL_PROVIDER || "(auto)");
  console.log("MAIL_FROM:        ", process.env.MAIL_FROM || "(not set)");
  console.log("Transport:        ", transport);
  console.log("isMailConfigured: ", emailService.isMailConfigured());
  console.log("Recipient:        ", to);
  console.log("");

  const result = await emailService.sendVerificationEmail({
    to,
    name: "Test Patient",
    verificationUrl: `${process.env.APP_URL || "http://localhost:3000"}/verify-email?token=mail-test`,
  });

  if (result.delivered) {
    console.log("Sent. Check the inbox for", to, "— the subject is \"Verify your Medora email\".");
    console.log("If it does not arrive within a minute, check the spam folder and the provider dashboard for bounces.");
    return;
  }

  console.log("Not sent: no provider is configured, so the adapter fell back to development mode.");
  console.log("The link it would have emailed:");
  console.log("  " + result.previewUrl);
  console.log("");
  console.log("Set MAIL_PROVIDER plus either RESEND_API_KEY + MAIL_FROM, or SMTP_HOST/PORT/USER/PASS + MAIL_FROM, in Backend/.env.");
  process.exitCode = 2;
}

main().catch((error) => {
  console.error("Delivery failed:", error.message);
  process.exitCode = 1;
});
