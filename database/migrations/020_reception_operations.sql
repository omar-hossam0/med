-- =============================================================================
-- Medora Healthcare — Migration 020: Reception Operations
-- =============================================================================
-- Makes the Receptionist workspace database-backed. The approved UI shows
-- fields and states the schema cannot currently express, so this migration is
-- ADDITIVE ONLY:
--
--   patient_profiles.address        — the UI's single Address field
--   patient_profiles.patient_code   — the UI's "P-10284" Patient ID (read-only)
--   appointments.visit_type         — General Checkup / Consultation / Follow-up
--   appointments.room               — free-text room label
--   appointments.waiting_at         — timestamp for the new 'waiting' state
--   appointments.status += 'waiting'
--   appointment_notes               — multi-author, timestamped front-desk notes
--   three receptionist permissions
--
-- WHAT THIS FILE MUST NOT DO
-- --------------------------
-- No DROP TABLE, no column rename, no data deletion, no constraint change other
-- than the three status CHECKs listed in section 3, and no demo data (that is
-- the opt-in script scripts/seed-reception-demo.js).
--
-- WHY 'waiting' TOUCHES THREE CONSTRAINTS, NOT ONE
-- ------------------------------------------------
-- 'waiting' is only ever reachable from 'checked_in', which already implies a
-- real confirmed slot and a confirmed_at stamp. If only appointments_status_check
-- were extended, a row could reach status='waiting' with scheduled_start_at NULL
-- or confirmed_at NULL and satisfy the letter of the CHECKs while breaking the
-- invariant they exist to protect. Both status-aware CHECKs are therefore
-- extended in the same migration.
--
-- WHY NOT VALID + VALIDATE
-- ------------------------
-- Other developers run separate database instances that may already hold
-- appointments. Adding a CHECK and validating it in one statement takes an
-- ACCESS EXCLUSIVE lock for the whole table scan. NOT VALID adds the constraint
-- for new/updated rows immediately, then VALIDATE takes only SHARE UPDATE
-- EXCLUSIVE and fails loudly rather than silently corrupting.
--
-- Do NOT add BEGIN/COMMIT: the migration runner wraps this file and its
-- schema_migrations row in one transaction.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. patient_profiles — address and the staff-facing patient code
-- -----------------------------------------------------------------------------
-- address is deliberately ONE free-text column. The UI renders a single
-- "Address" input (e.g. "Cairo, Egypt"); a structured
-- address_line1 / city / country_code split would force a UI change, which is
-- out of scope. Revisit only alongside an approved UI change.

ALTER TABLE patient_profiles
    ADD COLUMN address       VARCHAR(255) NULL,
    ADD COLUMN patient_code  VARCHAR(20)  NULL;

COMMENT ON COLUMN patient_profiles.address IS
    'Single free-text postal address as entered at the front desk. Not normalised; a structured split is deferred until the UI asks for one.';
COMMENT ON COLUMN patient_profiles.patient_code IS
    'Human-readable patient identifier shown to staff as "P-10284". Immutable once issued. Distinct from the derived PT-XXXXXX reference used by patient/doctor surfaces, which is unchanged.';

-- The sequence starts at 10285 so the first code matches the "P-10284" style the
-- approved UI already displays (10285 is simply the next free value after the
-- illustrative 10284).
CREATE SEQUENCE patient_code_seq START WITH 10285 INCREMENT BY 1;

ALTER TABLE patient_profiles
    ALTER COLUMN patient_code
        SET DEFAULT ('P-' || lpad(nextval('patient_code_seq')::text, 5, '0'));

-- Backfill existing rows in creation order so codes are stable and monotonic
-- with account age, then advance the sequence past the maximum actually issued
-- so a later INSERT can never collide.
WITH ordered AS (
    SELECT user_id,
           'P-' || lpad((10284 + row_number() OVER (ORDER BY created_at, user_id))::text, 5, '0') AS code
      FROM patient_profiles
     WHERE patient_code IS NULL
)
UPDATE patient_profiles pp
   SET patient_code = ordered.code
  FROM ordered
 WHERE pp.user_id = ordered.user_id;

SELECT setval(
    'patient_code_seq',
    GREATEST(
        10284,
        COALESCE((SELECT max(substr(patient_code, 3)::bigint)
                    FROM patient_profiles
                   WHERE patient_code ~ '^P-[0-9]+$'), 10284)
    )
);

ALTER TABLE patient_profiles
    ALTER COLUMN patient_code SET NOT NULL;

ALTER TABLE patient_profiles
    ADD CONSTRAINT uq_patient_profiles_patient_code UNIQUE (patient_code);

ALTER TABLE patient_profiles
    ADD CONSTRAINT patient_profiles_patient_code_format_check
        CHECK (patient_code ~ '^P-[0-9]{5,}$');

-- Identity is never re-issued. The UI shows Patient ID as a read-only field, and
-- a staff edit that silently renumbered a patient would break every printed
-- record and every audit reference to the old code.
CREATE OR REPLACE FUNCTION enforce_patient_code_immutable()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.patient_code IS DISTINCT FROM OLD.patient_code THEN
        RAISE EXCEPTION 'patient_profiles.patient_code is immutable: % cannot become %',
            OLD.patient_code, NEW.patient_code
            USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION enforce_patient_code_immutable() IS
    'BEFORE UPDATE on patient_profiles: refuses any change to patient_code. A patient identifier is issued once and never re-issued.';

CREATE TRIGGER trg_patient_profiles_patient_code_immutable
    BEFORE UPDATE ON patient_profiles
    FOR EACH ROW EXECUTE FUNCTION enforce_patient_code_immutable();


-- -----------------------------------------------------------------------------
-- 2. appointments — visit type, room, waiting timestamp
-- -----------------------------------------------------------------------------
-- visit_type is a DIFFERENT concept from consultation_type. consultation_type
-- is the channel (in_person | online); visit_type is the reason for the visit
-- (General Checkup / Consultation / Follow-up) and is what the receptionist
-- books against. DEFAULT 'consultation' keeps the existing patient booking flow
-- working without sending the field.

ALTER TABLE appointments
    ADD COLUMN visit_type  VARCHAR(20) NULL DEFAULT 'consultation',
    ADD COLUMN room        VARCHAR(40) NULL,
    ADD COLUMN waiting_at  TIMESTAMPTZ NULL;

ALTER TABLE appointments
    ADD CONSTRAINT appointments_visit_type_check
        CHECK (visit_type IN ('general_checkup', 'consultation', 'follow_up'));

COMMENT ON COLUMN appointments.visit_type IS
    'Reason for the visit as chosen at the front desk: general_checkup, consultation or follow_up. Distinct from consultation_type, which is the channel (in_person | online).';
COMMENT ON COLUMN appointments.room IS
    'Free-text room or bay label. Deliberately not a foreign key: no rooms table exists and inventing one is out of scope.';
COMMENT ON COLUMN appointments.waiting_at IS
    'When the checked-in patient was moved into the waiting area. Set by POST /api/staff/appointments/:id/wait; NULL for every other status.';


-- -----------------------------------------------------------------------------
-- 3. appointments — the 'waiting' status
-- -----------------------------------------------------------------------------
-- 'waiting' means: the patient is in the building, checked in, and has not been
-- called into the consultation yet. It is a live visit, so it must occupy its
-- slot — BLOCKING_STATUSES in schedulingService is deliberately unchanged.

ALTER TABLE appointments
    DROP CONSTRAINT appointments_status_check,
    ADD  CONSTRAINT appointments_status_check CHECK (status IN (
        'requested', 'pending_confirmation', 'confirmed', 'checked_in', 'waiting',
        'in_progress', 'completed', 'cancelled', 'no_show', 'rescheduled')) NOT VALID;

ALTER TABLE appointments
    DROP CONSTRAINT appointments_confirmed_slot_check,
    ADD  CONSTRAINT appointments_confirmed_slot_check CHECK (
        status NOT IN ('confirmed', 'checked_in', 'waiting', 'in_progress', 'completed')
        OR (scheduled_start_at IS NOT NULL AND scheduled_end_at IS NOT NULL)) NOT VALID;

ALTER TABLE appointments
    DROP CONSTRAINT appointments_confirmed_at_check,
    ADD  CONSTRAINT appointments_confirmed_at_check CHECK (
        status NOT IN ('confirmed', 'checked_in', 'waiting', 'in_progress', 'completed')
        OR confirmed_at IS NOT NULL) NOT VALID;

ALTER TABLE appointments VALIDATE CONSTRAINT appointments_status_check;
ALTER TABLE appointments VALIDATE CONSTRAINT appointments_confirmed_slot_check;
ALTER TABLE appointments VALIDATE CONSTRAINT appointments_confirmed_at_check;


-- -----------------------------------------------------------------------------
-- 4. appointment_notes — multi-author front-desk notes
-- -----------------------------------------------------------------------------
-- appointments.internal_notes is a single TEXT column, but the approved UI
-- renders a timestamped, multi-author note list. A note that can be silently
-- rewritten is not an operational record, so this table is append-only.
--
-- internal_notes is intentionally KEPT. The existing PATCH /notes endpoint and
-- the unit test asserting internalNotes stays staff-only both remain valid.
--
-- These are operational front-desk records. They are never clinical
-- documentation and must never carry diagnosis, medication or report content.

CREATE TABLE appointment_notes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID NOT NULL
                     REFERENCES appointments (id) ON DELETE RESTRICT,
    author_user_id UUID NOT NULL
                     REFERENCES users (id) ON DELETE RESTRICT,
    body           TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT appointment_notes_body_check
        CHECK (char_length(btrim(body)) BETWEEN 3 AND 2000)
);

COMMENT ON TABLE appointment_notes IS
    'Append-only operational notes attached to an appointment, authored by front-desk staff. Never clinical documentation; never edited or deleted.';
COMMENT ON COLUMN appointment_notes.body IS
    'Operational note text, 3-2000 characters after trimming. Must never contain diagnosis, medication, transcript or report content.';

CREATE INDEX idx_appointment_notes_appointment
    ON appointment_notes (appointment_id, created_at DESC);

CREATE INDEX idx_appointment_notes_author
    ON appointment_notes (author_user_id);

-- Mirrors the audit_logs append-only enforcement from migration 006: the rule
-- lives in the database, not only in the service layer.
CREATE OR REPLACE FUNCTION enforce_appointment_notes_append_only()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'appointment_notes is append-only: note % cannot be deleted', OLD.id
            USING ERRCODE = 'restrict_violation';
    END IF;
    RAISE EXCEPTION 'appointment_notes is append-only: note % cannot be edited', OLD.id
        USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION enforce_appointment_notes_append_only() IS
    'BEFORE UPDATE OR DELETE on appointment_notes: refuses every edit and delete. A front-desk note is evidence and is never rewritten.';

CREATE TRIGGER trg_appointment_notes_append_only
    BEFORE UPDATE OR DELETE ON appointment_notes
    FOR EACH ROW EXECUTE FUNCTION enforce_appointment_notes_append_only();


-- -----------------------------------------------------------------------------
-- 5. Receptionist permissions
-- -----------------------------------------------------------------------------
-- permissions and role_permissions are seeded in migration 001, which is applied
-- and must never be edited, so the new codes are seeded here.
--
-- Appointment operations deliberately keep the existing 'appointments.manage'
-- permission. No new appointment permission is added, to avoid permission sprawl.

INSERT INTO permissions (code, description) VALUES
    ('patients.view_directory',      'List and search patient administrative records'),
    ('patients.register',            'Register a patient at the front desk'),
    ('patients.update_demographics', 'Edit patient administrative details')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r
  JOIN permissions p
    ON p.code IN ('patients.view_directory', 'patients.register', 'patients.update_demographics')
 WHERE r.name = 'receptionist'
ON CONFLICT DO NOTHING;


-- =============================================================================
-- DOWN (rollback) — COMMENTED OUT ON PURPOSE
-- =============================================================================
-- Apply ONLY on a database where the new receptionist endpoints are no longer
-- running, and ONLY with explicit authorisation. This is destructive: it drops
-- appointment_notes and every note ever written.
--
--   DROP TRIGGER IF EXISTS trg_appointment_notes_append_only ON appointment_notes;
--   DROP FUNCTION IF EXISTS enforce_appointment_notes_append_only();
--   DROP TABLE IF EXISTS appointment_notes;
--
--   ALTER TABLE appointments
--       DROP CONSTRAINT appointments_status_check,
--       ADD  CONSTRAINT appointments_status_check CHECK (status IN (
--           'requested', 'pending_confirmation', 'confirmed', 'checked_in',
--           'in_progress', 'completed', 'cancelled', 'no_show', 'rescheduled'));
--   ALTER TABLE appointments
--       DROP CONSTRAINT appointments_confirmed_slot_check,
--       ADD  CONSTRAINT appointments_confirmed_slot_check CHECK (
--           status NOT IN ('confirmed', 'checked_in', 'in_progress', 'completed')
--           OR (scheduled_start_at IS NOT NULL AND scheduled_end_at IS NOT NULL));
--   ALTER TABLE appointments
--       DROP CONSTRAINT appointments_confirmed_at_check,
--       ADD  CONSTRAINT appointments_confirmed_at_check CHECK (
--           status NOT IN ('confirmed', 'checked_in', 'in_progress', 'completed')
--           OR confirmed_at IS NOT NULL);
--   -- Any row still in 'waiting' must be moved first or the CHECK above fails:
--   --   UPDATE appointments SET status = 'checked_in' WHERE status = 'waiting';
--
--   ALTER TABLE appointments
--       DROP CONSTRAINT appointments_visit_type_check,
--       DROP COLUMN visit_type,
--       DROP COLUMN room,
--       DROP COLUMN waiting_at;
--
--   DROP TRIGGER IF EXISTS trg_patient_profiles_patient_code_immutable ON patient_profiles;
--   DROP FUNCTION IF EXISTS enforce_patient_code_immutable();
--   ALTER TABLE patient_profiles
--       DROP CONSTRAINT uq_patient_profiles_patient_code,
--       DROP CONSTRAINT patient_profiles_patient_code_format_check,
--       DROP COLUMN patient_code,
--       DROP COLUMN address;
--   DROP SEQUENCE IF EXISTS patient_code_seq;
--
--   DELETE FROM role_permissions WHERE permission_id IN (
--       SELECT id FROM permissions
--        WHERE code IN ('patients.view_directory', 'patients.register',
--                       'patients.update_demographics'));
--   DELETE FROM permissions
--    WHERE code IN ('patients.view_directory', 'patients.register',
--                   'patients.update_demographics');
-- =============================================================================
