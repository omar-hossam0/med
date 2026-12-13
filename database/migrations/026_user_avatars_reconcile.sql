-- =============================================================================
-- Medora Healthcare — Migration 026: reconcile the profile-picture table
-- =============================================================================
-- `user_avatars` already exists in this database. It was created by a migration
-- recorded as version 025 under the name `025_user_avatars.sql`, but that FILE
-- is no longer in `database/migrations/`. The migration runner compares the
-- checksum of an applied file, so recreating version 025 with different bytes
-- makes every future `db:migrate` fail with a checksum mismatch — the repo was
-- in that state before this migration was written.
--
-- This migration therefore restores the schema under the next free version,
-- idempotently. On the current database every statement is a no-op; on a fresh
-- clone it creates the table that 025 can no longer create.
--
-- THE TABLE
-- ---------
-- Profile pictures are stored as bytes IN PostgreSQL, deliberately unlike
-- medical documents (which live in object storage). A picture is public-facing,
-- small (≤ 2 MB), has no retention or citation history, and is rendered in every
-- directory that lists a person, so one row read is cheaper and simpler than a
-- storage pointer plus orphan cleanup.
--
-- One row per account: a new upload replaces the previous picture. The row is
-- removed with the account.
--
-- WHAT THIS FILE MUST NOT DO
--   * No BEGIN/COMMIT — the migration runner owns the transaction.
--   * No DROP, no data rewrite, no change to migrations 001-024.
--   * Not touch version 025 or its recorded checksum.
-- =============================================================================

CREATE TABLE IF NOT EXISTS user_avatars (
    user_id    UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    mime_type  VARCHAR(32) NOT NULL
        CONSTRAINT user_avatars_mime_check
        CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
    byte_size  INTEGER NOT NULL
        CONSTRAINT user_avatars_size_check
        CHECK (byte_size > 0 AND byte_size <= 2097152),
    bytes      BYTEA NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE user_avatars IS
    'IMPLEMENTED (025/026). One profile picture per account, stored as bytes. Not clinical data.';

CREATE INDEX IF NOT EXISTS idx_user_avatars_updated
    ON user_avatars (updated_at DESC);
