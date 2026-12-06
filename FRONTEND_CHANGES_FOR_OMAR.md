# Frontend Changes — Handover for Omar

**Date:** 6 December 2026
**Scope:** Frontend only (`src/`). Four files were **modified**; **no new pages, routes or components were added.**
**Status:** Uncommitted working tree.

---

## 1. Summary

| File | Lines changed | Purpose |
|---|---|---|
| `src/components/auth/VerifyEmailView.tsx` | +78 / −17 | Verification now signs the patient in; new honest delivery-failure state |
| `src/components/auth/SignUpPage.tsx` | +24 / −9 | Routes to the failure screen when the mail provider rejects the send |
| `src/components/auth/LoginPage.tsx` | +12 / −4 | Same, for the Google 202 path |
| `src/app/verify-email/page.tsx` | +11 / −2 | Reads `?delivery=failed` and passes it to the view |

Route count is unchanged at **43 `page.tsx` files**. `git status` reports no untracked files under `src/`.

Two independent concerns are covered below.

---

## 2. Change 1 — Email verification now signs the patient in

**Previously:** clicking the emailed link verified the address and then sent the
patient back to `/login` to sign in again — a second credential round-trip for an
action they had already proven.

**Now:** `POST /api/auth/verify-email` establishes the session from the emailed
token, so the patient lands in the app already authenticated.

### Locations — `src/components/auth/VerifyEmailView.tsx`

| Line | What |
|---|---|
| 44–45 | New `signedIn` and `destination` state |
| 81–89 | Reads `data.authenticated` / `data.profileComplete`, picks the target, stores both |
| 90–94 | Message becomes *"You're signed in. Taking you to your account…"* |
| 114–125 | New `useEffect` (comment 114–120, body 121–125) that performs the redirect after 900 ms |
| 211–213 | Verified-state copy branches on `signedIn` |
| 275 | Fallback button `href` is now `destination ?? "/login?verified=1"` |
| 278 | Button label becomes **"Continue to your account"** |

### Destination logic

```
authenticated && profileComplete  → /patient/dashboard
authenticated && !profileComplete → /patient/profile?complete=1
!authenticated                    → /login?verified=1   (unchanged fallback)
```

### Why `window.location.assign` and not `router.replace`

Line 123 deliberately uses a **full navigation**. The session cookie is set by
the verification response itself, but the patient layout's guard would otherwise
run against the auth context fetched *before* verification — still "signed out" —
and bounce the user straight back to `/login`. A hard navigation forces a fresh
auth context. This is commented in place.

### Backend contract this depends on

`POST /api/auth/verify-email` now responds `200` with:

```json
{ "success": true, "authenticated": true, "email": "...", "user": {...},
  "csrfToken": "...", "profileComplete": true }
```

`authenticated: false` is returned when the token is valid but no user could be
resolved; the frontend falls back to `/login?verified=1`.

---

## 3. Change 2 — The UI no longer claims an email was sent when it wasn't

**Previously:** if the mail provider rejected the message, registration still
returned `201` and the UI said *"Check your email to verify your address."* The
patient then waited forever for an email that never existed. This was not
hypothetical — it was the live behaviour for every real patient while the sending
domain was unverified.

**Now:** the API reports whether the provider actually accepted the message
(`verificationSent`), and the frontend shows an explicit failure screen instead.

### Locations — `src/app/verify-email/page.tsx`

| Line | What |
|---|---|
| 12 | `searchParams` gains `delivery?: string` |
| 16 | `const deliveryFailed = searchParams?.delivery === "failed"` |
| 19–24 | Passes `deliveryFailed` into `<VerifyEmailView />` |

### Locations — `src/components/auth/SignUpPage.tsx`

| Line | What |
|---|---|
| 149–157 | Email/password registration: notice text + `&delivery=failed` when `verificationSent === false` |
| 210–219 | Same for the Google 202 (`verificationRequired`) path |

### Locations — `src/components/auth/LoginPage.tsx`

| Line | What |
|---|---|
| 167–177 | Same for the Google 202 path |

### Locations — `src/components/auth/VerifyEmailView.tsx`

| Line | What |
|---|---|
| 20–21 | `DELIVERY_FAILED_NOTICE` constant |
| 26, 30 | New optional `deliveryFailed` prop |
| 37–40 | `undelivered` state; initial `message` seeded from the prop |
| 152 | `setUndelivered(false)` after a successful resend |
| 204–205 | Heading becomes **"We couldn't send your link"** |
| 218–219 | Paragraph explains the mail never left the provider |
| 246–250 | Amber notice palette (light and dark) |
| 252–256 | `AlertCircle` instead of `CheckCircle2` while `undelivered` |

### Why the resend response cannot confirm delivery

Line 152 clears the warning after a `200` from
`POST /api/auth/verification/resend`. That endpoint answers **identically for
every address** so it cannot be used to discover which emails are registered —
which means it also cannot report whether delivery succeeded. The warning is
cleared optimistically and the patient can retry. This is commented in place.

---

## 4. Backend fields the frontend now reads

No frontend file consumes anything the backend does not already send.

| Field | Endpoint | Used by |
|---|---|---|
| `verificationSent` | `POST /api/auth/register`, `POST /api/auth/google` (202) | `SignUpPage.tsx`, `LoginPage.tsx` |
| `authenticated` | `POST /api/auth/verify-email` | `VerifyEmailView.tsx` |
| `profileComplete` | `POST /api/auth/verify-email` | `VerifyEmailView.tsx` |

`verificationSent` is deliberately **not** returned by
`POST /api/auth/verification/resend` — adding it would reopen the
account-enumeration hole that endpoint exists to close.

---

## 5. Verification performed

- `npx tsc --noEmit` → exit 0, no errors.
- Backend suite → **83/83 pass**.
- Full loop exercised in a real browser against a live mail provider:
  register → real email → click link → signed-in `/patient/dashboard`.
- The delivery-failure screen was rendered and screenshotted in **both** light
  and dark themes; no layout breakage, no unstyled text.
- Both Gmail and non-Gmail recipients were tested end to end.

---

## 6. Notes for review

- Nothing here adds a route or a component; every change is inside files that
  already existed.
- `VerifyEmailView.tsx` carries the bulk of the logic. If you would rather split
  the "delivery failed" presentation into its own component, the state it needs
  is only `undelivered` plus the shared `message` box.
- The `window.location.assign` on line 123 is load-bearing, not stylistic. See
  §2 for the reason; replacing it with `router.replace` reintroduces the
  bounce-to-login bug.
- Related backend documentation was updated alongside this work:
  `EMAIL_VERIFICATION_SETUP.md`, `FIREBASE_GOOGLE_AUTH_SETUP.md`,
  `Backend/.env.example`, and `README.md`.
