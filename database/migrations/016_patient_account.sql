-- ===================================================================
-- 016_patient_account.sql
--
-- PREPARED — NOT APPLIED.
--
-- Adds the schema the remaining Patient account features need:
--   • profile avatar reference        (Settings/Profile → Profile picture)
--   • emergency contact               (Profile → Emergency Contact)
--   • patient preferences             (notification + display preferences)
--   • email-change verification       (secure email change)
--   • MFA credentials + recovery codes (TOTP two-factor)
--   • MFA login challenges            (second-factor step during login)
--
-- Nothing here alters an existing table except one nullable column on
-- `patient_profiles`. Every new table is additive, owned by `users.id`, and
-- cascades only with the account (clinical history lives elsewhere and is not
-- touched by this migration).
--
-- Application order: after 015. Safe on a database that already holds
-- accounts — no existing row is rewritten, and every new column is nullable
-- or defaulted.
--
-- Rollback: see the DOWN section at the bottom (commented, for reference).
-- ===================================================================

BEGIN;

-- -------------------------------------------------------------------
-- 1. Avatar reference
--    Only a relative storage key is persisted. The bytes live outside
--    PostgreSQL, so no base64 blob and no filesystem path from the client.
-- -------------------------------------------------------------------
ALTER TABLE patient_profiles
  ADD COLUMN IF NOT EXISTS avatar_key        varchar(200),
  ADD COLUMN IF NOT EXISTS avatar_mime       varchar(40),
  ADD COLUMN IF NOT EXISTS avatar_updated_at timestamptz;

ALTER TABLE patient_profiles
  DROP CONSTRAINT IF EXISTS patient_profiles_avatar_mime_check;
ALTER TABLE patient_profiles
  ADD CONSTRAINT patient_profiles_avatar_mime_check
  CHECK (avatar_mime IS NULL OR avatar_mime IN ('image/png', 'image/jpeg', 'image/webp'));

-- A key must never contain a path separator or a traversal segment.
ALTER TABLE patient_profiles
  DROP CONSTRAINT IF EXISTS patient_profiles_avatar_key_check;
ALTER TABLE patient_profiles
  ADD CONSTRAINT patient_profiles_avatar_key_check
  CHECK (avatar_key IS NULL OR avatar_key ~ '^[A-Za-z0-9_-]{8,200}$');

-- -------------------------------------------------------------------
-- 2. Emergency contact (one primary contact per patient)
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_emergency_contacts (
  patient_user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  contact_name    varchar(150) NOT NULL,
  contact_phone   varchar(32)  NOT NULL,
  relationship    varchar(60)  NOT NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT patient_emergency_contacts_name_check
    CHECK (char_length(btrim(contact_name)) BETWEEN 2 AND 150),
  CONSTRAINT patient_emergency_contacts_phone_check
    CHECK (char_length(btrim(contact_phone)) BETWEEN 7 AND 32),
  CONSTRAINT patient_emergency_contacts_relationship_check
    CHECK (char_length(btrim(relationship)) BETWEEN 2 AND 60)
);

COMMENT ON TABLE patient_emergency_contacts IS
  'Patient-owned primary emergency contact. Not disclosed to clinicians by this migration; an explicit authorization rule is required first.';

-- -------------------------------------------------------------------
-- 3. Patient preferences
--    One row per patient. JSONB keeps the surface small instead of a
--    column (or a table) per switch. Keys are validated in the service
--    layer against an allowlist.
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_preferences (
  patient_user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  notification_prefs  jsonb NOT NULL DEFAULT '{}'::jsonb,
  display_prefs       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_preferences_notifications_object
    CHECK (jsonb_typeof(notification_prefs) = 'object'),
  CONSTRAINT patient_preferences_display_object
    CHECK (jsonb_typeof(display_prefs) = 'object')
);

COMMENT ON TABLE patient_preferences IS
  'Optional preferences only. Security, account and required clinical-service notifications are never suppressible and are not represented here.';

-- -------------------------------------------------------------------
-- 4. Email-change requests
--    The login email is only replaced after the new address proves
--    control. Only the token hash is stored.
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_change_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email         varchar(255) NOT NULL,
  token_hash        char(64) NOT NULL,
  requested_at      timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  consumed_at       timestamptz,
  requested_ip_hash char(64),
  CONSTRAINT email_change_requests_token_unique UNIQUE (token_hash),
  CONSTRAINT email_change_requests_window CHECK (expires_at > requested_at)
);

CREATE INDEX IF NOT EXISTS idx_email_change_requests_user
  ON email_change_requests (user_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_change_requests_live
  ON email_change_requests (user_id) WHERE consumed_at IS NULL;

-- -------------------------------------------------------------------
-- 5. MFA credentials (TOTP)
--    `secret_encrypted` is ciphertext produced with a key from the
--    environment. The plaintext secret is never stored.
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mfa_credentials (
  user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted   bytea       NOT NULL,
  algorithm          varchar(10) NOT NULL DEFAULT 'SHA1',
  digits             smallint    NOT NULL DEFAULT 6,
  period_seconds     smallint    NOT NULL DEFAULT 30,
  confirmed_at       timestamptz,
  last_used_step     bigint,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mfa_credentials_digits_check   CHECK (digits BETWEEN 6 AND 8),
  CONSTRAINT mfa_credentials_period_check   CHECK (period_seconds BETWEEN 15 AND 120),
  CONSTRAINT mfa_credentials_algorithm_check CHECK (algorithm IN ('SHA1', 'SHA256'))
);

-- `confirmed_at IS NULL` means enrolment started but never verified, so the
-- account is NOT MFA-enabled. `last_used_step` is the replay guard.

-- -------------------------------------------------------------------
-- 6. MFA recovery codes (single use, hashed)
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   char(64) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  used_at     timestamptz,
  CONSTRAINT mfa_recovery_codes_hash_unique UNIQUE (user_id, code_hash)
);

CREATE INDEX IF NOT EXISTS idx_mfa_recovery_codes_live
  ON mfa_recovery_codes (user_id) WHERE used_at IS NULL;

-- -------------------------------------------------------------------
-- 7. MFA login challenges
--    A restricted, short-lived challenge created after a correct
--    password and consumed by a correct second factor. It is NOT a
--    session and must never satisfy `requireAuth`.
-- -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auth_challenges (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash     char(64) NOT NULL,
  purpose        varchar(20) NOT NULL DEFAULT 'mfa_login',
  attempts       smallint NOT NULL DEFAULT 0,
  max_attempts   smallint NOT NULL DEFAULT 5,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  consumed_at    timestamptz,
  CONSTRAINT auth_challenges_token_unique UNIQUE (token_hash),
  CONSTRAINT auth_challenges_purpose_check CHECK (purpose IN ('mfa_login')),
  CONSTRAINT auth_challenges_attempts_check CHECK (attempts BETWEEN 0 AND max_attempts)
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_live
  ON auth_challenges (user_id, expires_at) WHERE consumed_at IS NULL;

COMMIT;

-- -------------------------------------------------------------------
-- DOWN (reference only — do not run against a populated database)
--
-- BEGIN;
--   DROP TABLE IF EXISTS auth_challenges;
--   DROP TABLE IF EXISTS mfa_recovery_codes;
--   DROP TABLE IF EXISTS mfa_credentials;
--   DROP TABLE IF EXISTS email_change_requests;
--   DROP TABLE IF EXISTS patient_preferences;
--   DROP TABLE IF EXISTS patient_emergency_contacts;
--   ALTER TABLE patient_profiles
--     DROP CONSTRAINT IF EXISTS patient_profiles_avatar_key_check,
--     DROP CONSTRAINT IF EXISTS patient_profiles_avatar_mime_check,
--     DROP COLUMN IF EXISTS avatar_updated_at,
--     DROP COLUMN IF EXISTS avatar_mime,
--     DROP COLUMN IF EXISTS avatar_key;
-- COMMIT;
-- -------------------------------------------------------------------
