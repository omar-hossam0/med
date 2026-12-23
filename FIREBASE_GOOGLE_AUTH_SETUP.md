# Firebase Google Sign-In — Medora

Firebase is used **only as an identity provider** (Google sign-in). Medora does **not** use Firestore or any Firebase database. PostgreSQL remains the source of truth.

## Architecture

```
Browser
  └─ Firebase Web SDK → Google popup → Firebase ID token
        └─ POST /api/auth/google { idToken }
              └─ Firebase Admin verifyIdToken()
                    └─ PostgreSQL transaction:
                         - find by firebase_uid
                         - else find by verified email
                         - patient-only check
                         - create/link users + user_roles + patient_profiles
                    └─ PostgreSQL sessions row
                    └─ HttpOnly medora_session + medora_csrf cookies
```

## Database

Migration applied: `database/migrations/017_firebase_auth.sql`

- `users.firebase_uid TEXT NULL`
- `users.auth_provider VARCHAR(20) NOT NULL DEFAULT 'password'`
- Unique partial index on `firebase_uid`
- `password_hash` remains nullable, so Google accounts do not need a fake password.

## Backend

Files:

- `Backend/config/firebase.js` — initializes Firebase Admin lazily, verifies only.
- `Backend/services/authService.js` — `authenticateWithFirebase`, `createSessionForUser`.
- `Backend/controllers/authController.js` — `googleLogin`.
- `Backend/routes/authRoutes.js` — `POST /api/auth/google` with the existing login rate limiter.

Policy:

- Only `patient` accounts may use Google.
- Existing patient with the same verified email is linked by `firebase_uid`.
- Existing staff/doctor/admin email is rejected with `403`.
- Inactive/suspended accounts are rejected.
- New Google users are created as `patient` with an empty `patient_profiles` row.

## Frontend

Files:

- `src/lib/firebase/client.ts` — lazy Firebase Web SDK; no Firestore import.
- `src/components/auth/LoginPage.tsx` — “Continue with Google”.
- `src/components/auth/SignUpPage.tsx` — “Continue with Google”.
- `src/components/patient/profile/ProfileModule.tsx` — opens the editor once when redirected with `?complete=1`.

After Google sign-in:

- new/unverified patient → `/verify-email?email=...` (Medora email verification is required once)
  - `&delivery=failed` is appended when the mail provider refused the send
- verified + profile incomplete → `/patient/profile?complete=1`
- verified + profile complete → `/patient/dashboard`

Completing verification signs the patient in directly, so there is no second trip
through `/login`. See `EMAIL_VERIFICATION_SETUP.md` and
`Data dump files/FRONTEND_CHANGES_FOR_OMAR.md`.

## Environment

Root `.env.local` (public web config):

```env
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
```

Backend `.env` (private):

```env
FIREBASE_PROJECT_ID=medora-fc28c
FIREBASE_SERVICE_ACCOUNT_PATH=C:/Users/Omar/secrets/medora-firebase-admin.json
```

For production, use:

```env
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Never commit the service account JSON or `FIREBASE_PRIVATE_KEY`.

## Firebase Console

1. Authentication → Sign-in method → Google → Enable → Save.
   - This is still required manually; the Admin API cannot enable the provider while its config is uninitialized.
2. Authentication → Settings → Authorized domains:
   - `localhost` (development)
   - production domain after deploy
3. Google Cloud Console → OAuth consent screen / Audience: **nothing to do here.**

   Medora requests only `openid`, `https://www.googleapis.com/auth/userinfo.email`
   and `profile` — the single subset Google exempts from the Testing-mode
   test-user restriction. Per Google's *Manage App Audience* documentation:
   "For such requests, your users do not need to be in the trusted user list,
   they will not see a warning message, and their authorizations will not
   expire after 7 days. If your app uses Sign in with Google to authenticate
   users then this exception also applies."

   Consequences, all verified against this project:
   - No test-user list is needed; any Google account can sign in.
   - No "unverified app" warning is shown on the consent screen.
   - Authorisations do not expire after 7 days.
   - Adding test users would only consume test-user quota for no benefit.

   ⚠️ **The exemption is scope-based, not permanent.** Requesting *any* other
   scope (Calendar, Drive, Gmail, …) removes it: the app would then be limited
   to a test-user list while in Testing, would show the unverified-app screen,
   and would need OAuth verification before production use. The requested
   scopes are determined by `new GoogleAuthProvider()` in
   `src/lib/firebase/client.ts` — it deliberately calls no `addScope()`. Keep
   it that way unless a new scope is genuinely required.

   Publishing status and the test-user list are **console-only**: there is no
   API for either (the IAP brands API does not expose them and is not enabled
   on this project), so any future change here is a manual Console step.

## Verification performed

- Firebase Admin `listUsers(1)` → OK.
- Invalid ID token → `401`.
- Real Firebase ID token with no verified email → `401`.
- New Google patient → `users` + `patient_profiles` + `user_roles` + `sessions`.
- Repeat sign-in → same user, no duplicate.
- Existing password patient → same user, `firebase_uid` linked, password preserved.
- Existing non-patient → `403`.
- Real browser-driven sign-in via the Google popup → single pass to
  `/patient/profile?complete=1`, exactly one `sessions` row.
- Backend suite: **83/83 pass**.
- `tsc --noEmit` exit 0; `next lint` clean.

## Deleting a user

Removing a row from PostgreSQL does **not** remove the Firebase identity. The
Firebase user survives with its `google.com` provider, so a later Google sign-in
with that address silently recreates the Medora account. A permanent deletion
needs both:

1. `DELETE FROM users WHERE ...` (children cascade; `audit_logs` uses
   `ON DELETE SET NULL`, so history is anonymised rather than destroyed).
2. `auth.deleteUser(uid)` — re-read the uid's email first so the wrong account is
   never removed.

Afterwards, sweep every text column for the address to confirm no trace remains.


## Production checklist

- Add the deployed domain to Firebase Authorized domains.
- Set the six `NEXT_PUBLIC_FIREBASE_*` variables in the frontend host.
- Set `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` in the backend host.
- Keep `FIREBASE_PRIVATE_KEY` server-only.
- Do not initialize Firestore.
