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
  └─ verification email sent (provider may reject — see below)
  └─ UI → /verify-email?email=...
        └─ if the provider refused the send, UI → /verify-email?email=...&delivery=failed

User clicks the emailed link
  └─ /verify-email?token=...
  └─ POST /api/auth/verify-email
  └─ users.email_verified_at = now()
  └─ token consumed
  └─ session created with HttpOnly medora_session and readable medora_csrf cookies
  └─ UI shows "Email verified" → auto-navigates into the app, already signed in

Login
  └─ pending Medora verification with password → 403 email_not_verified
  └─ pending Medora verification with Google → 202 verificationRequired, no session
  └─ otherwise → normal session
```

Verifying no longer forces a second sign-in. The emailed token is proof enough,
so the response carries `authenticated`, `profileComplete` and a `csrfToken`,
and the frontend navigates to `/patient/dashboard` or
`/patient/profile?complete=1`. The link must still match an active, unverified
patient with the same email and no other role. Stale or consumed links return
`400 invalid_verification_token` without creating a session.

## Database

Migration applied: `database/migrations/018_email_verification.sql`

- `email_verification_tokens` — user id, email snapshot, token hash, expiry, consumed timestamp.
- One live token per user (`uq_email_verification_live`).
- Existing accounts were grandfathered as verified so the migration cannot lock anyone out.
- New accounts explicitly start with `email_verified_at = NULL`.

## Backend

Files:

- `Backend/services/emailVerificationService.js` — issue, verify, resend.
- `Backend/services/emailService.js` — Resend / SMTP adapter with `MAIL_PROVIDER` selection.
- `Backend/controllers/authController.js` — register, Google, verify, resend handlers.
- `Backend/routes/authRoutes.js`:
  - `POST /api/auth/verify-email`
  - `POST /api/auth/verification/resend`
- `Backend/middleware/rateLimiter.js` — `verificationLimiter` (6 requests / 15 min).
- `Backend/scripts/send-test-email.js` — `npm run mail:test -- you@example.com`, sends one
  message through the configured transport without touching the database.

Security:

- Tokens are random 32 bytes, stored only as SHA-256 hashes.
- Single use, 24-hour expiry.
- Resending invalidates the previous live token.
- Resend returns a generic message. Only the local development preview can include a link.
- **Delivery failures never change the resend response.** A provider error is caught,
  logged server-side, and the endpoint still answers `200` with the same generic body.
  It previously returned `500` for a real unverified account and `200` for an unknown
  address — a reliable enumeration oracle whenever the provider was failing.
  Do **not** add `delivered` / `verificationSent` to this endpoint's response.
- `register` and the Google 202 path **do** return `verificationSent`; neither is
  enumeration-safe anyway (registration reports duplicate emails outright).
- Unverified accounts cannot receive a session through login.
- Google accounts still verify their email through Medora, even though Google already verified it.

Response fields the frontend depends on:

| Endpoint | Field | Meaning |
|---|---|---|
| `POST /api/auth/register` | `verificationSent` | provider accepted the message |
| `POST /api/auth/google` (202) | `verificationSent` | provider accepted the message |
| `POST /api/auth/verify-email` | `authenticated`, `profileComplete`, `csrfToken` | session was established |
| `POST /api/auth/verification/resend` | *(generic only)* | must stay identical for every address |

## Frontend

- `src/app/verify-email/page.tsx`
- `src/components/auth/VerifyEmailView.tsx`
- `src/components/auth/SignUpPage.tsx` — registration + Google 202 routing
- `src/components/auth/LoginPage.tsx` — Google 202 routing

States:

- waiting for verification
- verifying token
- verified and already signed in → auto-navigate into the app
- **delivery failed** → "We couldn't send your link" (amber notice)
- invalid/expired (resend)
- resend cooldown

Login and signup redirect to `/verify-email` when verification is required, and
append `&delivery=failed` when `verificationSent === false` so the screen never
tells a patient to check an inbox that will stay empty.

See `Data dump files/FRONTEND_CHANGES_FOR_OMAR.md` for the full frontend handover.

## Email delivery

Set **one** provider in `Backend/.env`, and choose it explicitly with
`MAIL_PROVIDER`.

```env
MAIL_PROVIDER=smtp      # or: resend
```

Without `MAIL_PROVIDER` the adapter auto-detects, and **Resend wins whenever
`RESEND_API_KEY` is present** — so adding SMTP variables alone silently does
nothing. Set it explicitly whenever both are configured. A broken or unknown
value throws `503` in every environment rather than falling back to the
development preview, so a typo can never look like a successful send.

### Resend

```env
APP_URL=http://localhost:3000
RESEND_API_KEY=re_...
MAIL_FROM=Medora <no-reply@your-verified-domain.com>
```

> ⚠️ **Without a verified domain, Resend only delivers to the account owner's own
> address.** Every other recipient is rejected with
> `403 You can only send testing emails to your own email address … verify a domain
> at resend.com/domains`. A free Resend plan allows 3 domains, 3,000 emails/month
> and 100/day. The project currently has **no verified domain**, which is why the
> active transport is SMTP.

### SMTP (currently active — Gmail)

```env
APP_URL=http://localhost:3000
MAIL_PROVIDER=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=you@gmail.com
SMTP_PASS=your-16-char-app-password
MAIL_FROM=Medora <you@gmail.com>
```

For Gmail, use an **App Password** from <https://myaccount.google.com/apppasswords>
(requires 2-Step Verification), not the normal account password. Port `465` implies
implicit TLS; `587` uses STARTTLS.

Two Gmail specifics that will bite if ignored:

- Gmail **rewrites the `From` header to the authenticated account**, so `MAIL_FROM`
  must use that same address. A display name is fine (`Medora <you@gmail.com>`).
- A **brand-new Gmail account has no sending reputation**, so its mail is
  classified as Spam by other Gmail recipients for a while. This is reputation,
  not misconfiguration — it improves with sending history, and the recipient can
  mark it "Not spam". Free Gmail sends to roughly 500 recipients/day.

### Development fallback

If no provider is configured and `NODE_ENV !== "production"`:

- the backend logs a generic warning without the address or link
- the API returns `previewUrl`
- the verify page shows **Open verification link (development)**.

The link grants access to the account. Use this fallback only with synthetic
accounts in isolated development. Production omits it. The absence of a preview
does not prove delivery. Check `verificationSent` for provider acceptance on
registration and Google responses, and use an approved inbox to verify receipt.

## Verification performed

- Register → `201`, `verificationRequired: true`, `verificationSent: true`.
- Register with a recipient the provider refuses → `201`, `verificationSent: false`,
  account still created, error logged.
- Login before verification → `403`, code `email_not_verified`.
- Verify token → `200`, `authenticated: true`, session cookie set.
- Resend → old token `400`, new token `200`.
- Resend with a failing provider → `200`, identical body to an unknown address
  (was `500` before the fix).
- New Google patient → `202`, `verificationRequired: true`, no session.
- After verification → session issued, no second sign-in.
- Full loop proven end to end against a live provider for a **non-Gmail external
  recipient**: register → real email → click link → signed-in `/patient/dashboard`.
- Backend suite: **83/83 pass**.
- `tsc --noEmit` exit 0; `next lint` clean.

## Production checklist

- Set `APP_URL` to the deployed frontend URL.
- Set `MAIL_PROVIDER` explicitly, plus either `RESEND_API_KEY` + `MAIL_FROM` or the
  `SMTP_*` credentials.
- If using Resend, **verify the sending domain** first — otherwise only the account
  owner receives mail.
- If using Gmail SMTP, generate a dedicated App Password and expect initial Spam
  placement on a new account.
- Keep `APP_URL`, `MAIL_FROM` and all credentials server-side.
- Run `npm run db:migrate` on the production database.
- Note: `Backend/.env` is untracked and has silently reverted once. Confirm
  `emailService.isMailConfigured()` before trusting any mail result, and remember
  that nodemon's `*.*` watch glob skips dotfiles — `touch Backend/server.js` after
  editing `.env` or the old environment keeps serving.

