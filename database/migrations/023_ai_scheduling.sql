-- =============================================================================
-- Medora Healthcare — Migration 022: AI scheduling runs and triage results
-- =============================================================================
-- The Scheduler Agent (scheduler_api.py) returns a RECOMMENDATION: an urgency
-- classification, a suggested slot, a review flag and a machine-readable
-- outcome. It never books anything and it has no database of its own.
--
-- PostgreSQL is the source of truth, so a recommendation has to be persisted
-- with enough provenance to be reviewed, confirmed, expired and audited. Two
-- tables are added; no existing table is altered.
--
-- WHY NOT REUSE appointment_proposals
-- -----------------------------------
-- appointment_proposals models ONE bookable slot (proposed_start_at is NOT
-- NULL) and its status vocabulary is patient-selection oriented. A scheduling
-- run also produces outcomes that have NO slot at all: 'waiting_list' and
-- 'emergency_escalation'. Forcing those into a proposal row would require
-- inventing a timestamp, which is exactly the unsafe behaviour this migration
-- exists to avoid. appointment_proposals is therefore left untouched and keeps
-- its Agent 3 / follow-up meaning.
--
-- WHY NOT REUSE agent_executions
-- ------------------------------
-- agent_executions is scoped to ONE patient (patient_user_id) and one
-- consultation/report. A scheduling run spans MANY patients and has no
-- consultation. Filling that column with a fake consultation would corrupt the
-- clinical record, so the run is tracked in its own table instead.
--
-- FOUR SEPARATE STATE CONCEPTS (never collapsed into one column):
--   run.status          pending | completed | failed | superseded
--   status_code         proposed | moved_up | review_required |
--                       after_estimated_wait | waiting_list | emergency_escalation
--   review_status       pending | approved | rejected
--   proposal_status     active | expired | superseded | booked | invalidated
--
-- The appointment's own lifecycle (requested -> pending_confirmation ->
-- confirmed -> ...) is unchanged and stays on appointments.status.
--
-- Do NOT add BEGIN/COMMIT: the migration runner wraps this file and its
-- schema_migrations row in one transaction.
-- =============================================================================

CREATE TABLE appointment_scheduling_runs (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    doctor_user_id       UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    clinic_location_id   UUID NULL REFERENCES clinic_locations (id) ON DELETE RESTRICT,
    consultation_type    VARCHAR(20) NOT NULL,

    -- The clinic-local calendar window the run targeted.
    window_from          DATE NOT NULL,
    window_to            DATE NOT NULL,

    requested_by_user_id UUID NULL REFERENCES users (id) ON DELETE SET NULL,
    status               VARCHAR(20) NOT NULL DEFAULT 'pending',

    -- Provider provenance. Never a credential.
    engine               VARCHAR(60) NOT NULL DEFAULT 'scheduler_agent',
    provider_model       VARCHAR(120) NULL,
    request_id           VARCHAR(128) NULL,

    eligible_count       INTEGER NOT NULL DEFAULT 0,
    slot_count           INTEGER NOT NULL DEFAULT 0,

    generated_at         TIMESTAMPTZ NULL,
    expires_at           TIMESTAMPTZ NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at         TIMESTAMPTZ NULL,
    error_code           VARCHAR(80) NULL,

    CONSTRAINT appointment_scheduling_runs_status_check
        CHECK (status IN ('pending', 'completed', 'failed', 'superseded')),

    CONSTRAINT appointment_scheduling_runs_window_check
        CHECK (window_to >= window_from),

    CONSTRAINT appointment_scheduling_runs_type_check
        CHECK (consultation_type IN ('in_person', 'online')),

    CONSTRAINT appointment_scheduling_runs_counts_check
        CHECK (eligible_count >= 0 AND slot_count >= 0)
);

COMMENT ON TABLE appointment_scheduling_runs IS
    'One AI scheduling batch. A recommendation snapshot, never a booking.';

CREATE INDEX idx_scheduling_runs_doctor_created
    ON appointment_scheduling_runs (doctor_user_id, created_at DESC);
CREATE INDEX idx_scheduling_runs_pending
    ON appointment_scheduling_runs (created_at DESC)
    WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- Per-request result
-- ---------------------------------------------------------------------------

CREATE TABLE appointment_scheduling_results (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id                    UUID NOT NULL
                                  REFERENCES appointment_scheduling_runs (id) ON DELETE CASCADE,

    -- The appointment REQUEST this recommendation is about. Not a booking.
    appointment_id            UUID NOT NULL
                                  REFERENCES appointments (id) ON DELETE CASCADE,
    -- The request's version at the moment the batch was built. Confirmation
    -- compares against it so an edited request cannot be booked from stale AI.
    source_appointment_version INTEGER NOT NULL,

    urgency_level             SMALLINT NOT NULL,
    reason                    TEXT NULL,
    red_flags                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    -- Diagnostic metadata only: the assignment algorithm does not rank by it.
    score                     NUMERIC(6, 2) NULL,
    max_safe_wait_hours       INTEGER NULL,
    latest_safe_slot          TIMESTAMPTZ NULL,
    needs_human_review        BOOLEAN NOT NULL DEFAULT false,

    suggested_start_at        TIMESTAMPTZ NULL,
    suggested_end_at          TIMESTAMPTZ NULL,

    status_code               VARCHAR(32) NOT NULL,
    review_status             VARCHAR(20) NOT NULL DEFAULT 'pending',
    reviewed_by_user_id       UUID NULL REFERENCES users (id) ON DELETE SET NULL,
    reviewed_at               TIMESTAMPTZ NULL,
    review_note               TEXT NULL,

    proposal_status           VARCHAR(20) NOT NULL DEFAULT 'active',
    booked_appointment_id     UUID NULL UNIQUE
                                  REFERENCES appointments (id) ON DELETE RESTRICT,

    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT scheduling_results_one_per_run_appointment
        UNIQUE (run_id, appointment_id),

    CONSTRAINT scheduling_results_level_check
        CHECK (urgency_level BETWEEN 1 AND 5),

    CONSTRAINT scheduling_results_wait_check
        CHECK (max_safe_wait_hours IS NULL OR max_safe_wait_hours BETWEEN 0 AND 720),

    CONSTRAINT scheduling_results_score_check
        CHECK (score IS NULL OR (score >= 0 AND score <= 1000)),

    CONSTRAINT scheduling_results_status_check
        CHECK (status_code IN (
            'proposed', 'moved_up', 'review_required',
            'after_estimated_wait', 'waiting_list', 'emergency_escalation'
        )),

    CONSTRAINT scheduling_results_review_status_check
        CHECK (review_status IN ('pending', 'approved', 'rejected')),

    CONSTRAINT scheduling_results_proposal_status_check
        CHECK (proposal_status IN ('active', 'expired', 'superseded', 'booked', 'invalidated')),

    -- Only a real slot may carry times; a waiting-list or escalation outcome
    -- must never acquire an invented appointment time.
    CONSTRAINT scheduling_results_slot_shape_check
        CHECK (
            (status_code IN ('waiting_list', 'emergency_escalation')
                AND suggested_start_at IS NULL AND suggested_end_at IS NULL)
            OR
            (status_code NOT IN ('waiting_list', 'emergency_escalation')
                AND suggested_start_at IS NOT NULL AND suggested_end_at IS NOT NULL
                AND suggested_end_at > suggested_start_at)
        ),

    -- Review provenance exists together or not at all.
    CONSTRAINT scheduling_results_review_pair_check
        CHECK ((review_status = 'pending') = (reviewed_by_user_id IS NULL)),

    CONSTRAINT scheduling_results_reviewed_at_check
        CHECK ((review_status = 'pending') = (reviewed_at IS NULL)),

    -- A proposal is 'booked' only with the appointment it produced.
    CONSTRAINT scheduling_results_booked_check
        CHECK ((proposal_status = 'booked') = (booked_appointment_id IS NOT NULL)),

    CONSTRAINT scheduling_results_version_check
        CHECK (source_appointment_version > 0)
);

COMMENT ON TABLE appointment_scheduling_results IS
    'One AI recommendation per appointment request in a run. Clinical review and proposal lifecycle are separate from the appointment status.';
COMMENT ON COLUMN appointment_scheduling_results.score IS
    'Diagnostic metadata from the scheduler; the current assignment algorithm does not order by it.';
COMMENT ON COLUMN appointment_scheduling_results.booked_appointment_id IS
    'Set only when the recommendation was confirmed through the existing booking transaction.';

CREATE INDEX idx_scheduling_results_run
    ON appointment_scheduling_results (run_id, urgency_level, suggested_start_at);
CREATE INDEX idx_scheduling_results_appointment
    ON appointment_scheduling_results (appointment_id, created_at DESC);

-- The doctor review queue: only rows that still need a decision.
CREATE INDEX idx_scheduling_results_pending_review
    ON appointment_scheduling_results (review_status, created_at DESC)
    WHERE review_status = 'pending';

-- The receptionist confirmation queue: only live proposals.
CREATE INDEX idx_scheduling_results_active
    ON appointment_scheduling_results (proposal_status, suggested_start_at)
    WHERE proposal_status = 'active';
