# Email Verification — Medora

Email verification is required **once**, when a patient creates an account. Later sign-ins go straight to the dashboard.

It applies to both:

- email/password patient registration
- first-time Google patient sign-in

Staff, doctors and admins are not affected.

## Flow

```
Sign up (email/password or Google)
  └─ PostgreSQL account created with email_verified_at = NULL
  └─ 64-char token generated; only SHA-256 hash stored
  └─ verification email sent
  └─ UI → /verify-email?email=...

User clicks the emailed link
  └─ /verify-email?token=...
  └─ POST /api/auth/verify-email
  └─ users.email_verified_at = now()
  └─ token consumed
  └─ UI shows "Email verified" → Sign in

Login
  └─ password/Google credential verified
  └─ email_verified_at IS NULL → 403 email_not_verified
  └─ otherwise → normal session
```

## Database

Migration applied: `database/migrations/018_email_verification.sql`

- `email_verification_tokens` — user id, email snapshot, token hash, expiry, consumed timestamp.
- One live token per user (`uq_email_verification_live`).
- Existing accounts were grandfathered as verified so the migration cannot lock anyone out.
- New accounts explicitly start with `email_verified_at = NULL`.

## Backend

Files:

- `Backend/services/emailVerificationService.js` — issue, verify, resend.
- `Backend/services/emailService.js` — Resend / SMTP adapter.
- `Backend/controllers/authController.js` — register, Google, verify, resend handlers.
- `Backend/routes/authRoutes.js`:
  - `POST /api/auth/verify-email`
  - `POST /api/auth/verification/resend`
- `Backend/middleware/rateLimiter.js` — `verificationLimiter` (6 requests / 15 min).

Security:

- Tokens are random 32 bytes, stored only as SHA-256 hashes.
- Single use, 24-hour expiry.
- Resending invalidates the previous live token.
- Resend always returns a generic message (no account enumeration).
- Unverified accounts cannot receive a session.
- Google accounts still verify their email through Medora, even though Google already verified it.

## Frontend

- `src/app/verify-email/page.tsx`
- `src/components/auth/VerifyEmailView.tsx`

States:

- waiting for verification
- verifying token
- verified (button → sign in)
- invalid/expired (resend)
- resend cooldown

Login and signup redirect to `/verify-email` when verification is required.

## Email delivery

Set **one** provider in `Backend/.env`.

### Resend (recommended)

```env
APP_URL=http://localhost:3000
RESEND_API_KEY=re_...
MAIL_FROM=Medora <no-reply@your-verified-domain.com>
```

### SMTP

```env
APP_URL=http://localhost:3000
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@gmail.com
SMTP_PASS=your-app-password
MAIL_FROM=Medora <you@gmail.com>
```

For Gmail, use an **App Password**, not your normal password.

### Development fallback

If no provider is configured and `NODE_ENV !== "production"`:

- the verification URL is printed in the backend console;
- the API returns `previewUrl`;
- the verify page shows **Open verification link (development)**.

This fallback is never returned in production.

## Verification performed

- Register → `201`, `verificationRequired: true`, preview URL.
- Login before verification → `403`, code `email_not_verified`.
- Verify token → `200`.
- Login after verification → `200`, patient session.
- Resend → old token `400`, new token `200`.
- New Google patient → `verificationRequired: true`, no session.
- After verification → Google session issued.
- Auth tests: 8/8 pass.
- Offline tests: 52/52 pass.
- `next lint` clean; `tsc` clean.

## Production checklist

- Set `APP_URL` to the deployed frontend URL.
- Set `RESEND_API_KEY` + `MAIL_FROM` or SMTP credentials.
- Verify the sender domain with Resend before using it.
- Keep `APP_URL` and `MAIL_FROM` server-side.
- Run `npm run db:migrate` on the production database.
