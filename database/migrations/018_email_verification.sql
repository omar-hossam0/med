-- Email verification for first-time patient accounts.
--
-- Only the SHA-256 hash of the emailed token is stored. Existing accounts are
-- grandfathered as verified so this migration cannot lock out current users;
-- new patient registrations start with users.email_verified_at = NULL.

BEGIN;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email        VARCHAR(255) NOT NULL,
    token_hash   CHAR(64) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at   TIMESTAMPTZ NOT NULL,
    consumed_at  TIMESTAMPTZ,
    CONSTRAINT email_verification_tokens_hash_unique UNIQUE (token_hash),
    CONSTRAINT email_verification_tokens_window CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_email_verification_user
    ON email_verification_tokens (user_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_verification_live
    ON email_verification_tokens (user_id)
    WHERE consumed_at IS NULL;

-- Existing accounts keep working; verification is enforced for accounts
-- created after this migration.
UPDATE users
SET email_verified_at = COALESCE(email_verified_at, now())
WHERE email_verified_at IS NULL;

COMMIT;
