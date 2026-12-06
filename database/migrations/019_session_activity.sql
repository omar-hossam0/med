-- ===================================================================
-- 019_session_activity.sql
--
-- Session activity tracking.
--
-- A session row is only useful if its token reached a browser. When the
-- response that carried it never arrived — a closed sign-in popup, a
-- cancelled fetch, a crash between the insert and the flush — the row is an
-- unreachable credential: no client holds the token, so nothing can ever
-- present it again. Those rows used to sit until their 7-day expiry.
--
-- `last_used_at` records the first authenticated request made with a session,
-- which is precisely the proof that the token was delivered. A session that
-- never reaches that state can be pruned with confidence.
--
-- Additive and nullable. The backfill marks every pre-existing session as
-- used so the pruner can never delete a session a real person is holding.
-- ===================================================================

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ NULL;

UPDATE sessions
   SET last_used_at = created_at
 WHERE last_used_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
  ON sessions (expires_at);

-- Tiny partial index: only never-used rows are candidates for orphan pruning.
CREATE INDEX IF NOT EXISTS idx_sessions_never_used
  ON sessions (created_at)
  WHERE last_used_at IS NULL;
