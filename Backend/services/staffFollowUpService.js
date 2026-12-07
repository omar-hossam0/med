/**
 * Receptionist follow-up read model.
 *
 * READ-ONLY by design. A follow-up originates only from the real clinical
 * chain (doctor → Agent 1 → approved report version), because follow_ups
 * requires both consultation_id and source_report_version_id NOT NULL. There is
 * deliberately no staff-created proposal endpoint: the UI has no action for it,
 * and inventing one would let a receptionist manufacture a clinical
 * recommendation.
 *
 * This tab will legitimately be EMPTY until the clinical chain produces
 * follow-ups. That is honest, not a bug.
 *
 * Stage mapping is persisted-state → UI stage. No state is invented: declined,
 * cancelled and expired rows are returned with their real state rather than
 * being hidden.
 */
const pool = require("../config/db");
const { httpError } = require("../utils/httpError");
const { Validator } = require("../utils/validators");
const { optionalText, pagination, iso, dateOnly } = require("../utils/dbHelpers");

/** UI stages, in the order the tab bar shows them. */
const STAGES = [
  "recommended",
  "awaiting_selection",
  "ready_to_book",
  "booked",
  "completed",
];

/**
 * Persisted state → UI stage.
 *
 * Derived in SQL so the stage and the rows can never disagree.
 *   recommended                      -> Recommended
 *   accepted/scheduling + proposed   -> Awaiting Selection
 *   a selected proposal exists       -> Ready to Book
 *   scheduled                        -> Booked
 *   completed                        -> Completed
 */
const STAGE_SQL = `
  CASE
    WHEN f.status = 'completed' THEN 'completed'
    WHEN f.status = 'scheduled' THEN 'booked'
    WHEN EXISTS (
      SELECT 1 FROM appointment_proposals ap
       WHERE ap.follow_up_id = f.id AND ap.status = 'selected'
    ) THEN 'ready_to_book'
    WHEN f.status IN ('accepted', 'scheduling') THEN 'awaiting_selection'
    WHEN f.status = 'recommended' THEN 'recommended'
    ELSE 'other'
  END
`;

async function listFollowUps({ query }) {
  const { limit, offset } = pagination(query, { defaultLimit: 25 });
  const v = new Validator();
  const stage = v.oneOf(query.stage, "stage", STAGES, { required: false, label: "Stage" });
  v.done();
  const search = optionalText(query.q, 120);

  const where = `
      ($1::text IS NULL OR (${STAGE_SQL}) = $1)
      AND ($2::text IS NULL
           OR pat.full_name ILIKE '%' || $2 || '%'
           OR doc.full_name ILIKE '%' || $2 || '%'
           OR f.recommendation ILIKE '%' || $2 || '%')`;

  const params = [stage, search];

  const [rows, total, counts] = await Promise.all([
    pool.query(
      `SELECT f.id, f.patient_user_id, f.doctor_user_id, f.recommendation,
              f.recommended_interval_days, f.due_on, f.status, f.created_at,
              (${STAGE_SQL}) AS stage,
              pat.full_name AS patient_name,
              doc.full_name AS doctor_name,
              s.name AS specialty,
              (
                SELECT json_agg(json_build_object(
                  'id', ap.id,
                  'status', ap.status,
                  'proposedStartAt', ap.proposed_start_at,
                  'proposedEndAt', ap.proposed_end_at,
                  'consultationType', ap.consultation_type,
                  'expiresAt', ap.expires_at,
                  'bookedAppointmentId', ap.booked_appointment_id
                ) ORDER BY ap.proposed_start_at)
                  FROM appointment_proposals ap
                 WHERE ap.follow_up_id = f.id
              ) AS proposals
         FROM follow_ups f
         JOIN users pat ON pat.id = f.patient_user_id
         JOIN users doc ON doc.id = f.doctor_user_id
         LEFT JOIN doctor_profiles dp ON dp.user_id = f.doctor_user_id
         LEFT JOIN specialties s ON s.id = dp.specialty_id
        WHERE ${where}
        ORDER BY f.due_on NULLS LAST, f.created_at DESC
        LIMIT $3 OFFSET $4`,
      [...params, limit, offset]
    ),
    pool.query(
      `SELECT count(*)::int AS total
         FROM follow_ups f
         JOIN users pat ON pat.id = f.patient_user_id
         JOIN users doc ON doc.id = f.doctor_user_id
        WHERE ${where}`,
      params
    ),
    // Stage counts share the search predicate with the rows, so a tab count can
    // never disagree with the list it labels.
    pool.query(
      `SELECT (${STAGE_SQL}) AS stage, count(*)::int AS n
         FROM follow_ups f
         JOIN users pat ON pat.id = f.patient_user_id
         JOIN users doc ON doc.id = f.doctor_user_id
        WHERE ($1::text IS NULL
                OR pat.full_name ILIKE '%' || $1 || '%'
                OR doc.full_name ILIKE '%' || $1 || '%'
                OR f.recommendation ILIKE '%' || $1 || '%')
        GROUP BY 1`,
      [search]
    ),
  ]);

  const totalCount = total.rows[0].total;
  const countMap = new Map(counts.rows.map((row) => [row.stage, row.n]));

  return {
    followUps: rows.rows.map((row) => ({
      id: row.id,
      stage: row.stage,
      status: row.status,
      recommendation: row.recommendation,
      recommendedIntervalDays: row.recommended_interval_days,
      dueOn: dateOnly(row.due_on),
      patientId: row.patient_user_id,
      patientName: row.patient_name,
      doctorId: row.doctor_user_id,
      doctorName: row.doctor_name,
      specialty: row.specialty || null,
      createdAt: iso(row.created_at),
      proposals: (row.proposals || []).map((proposal) => ({
        id: proposal.id,
        status: proposal.status,
        proposedStartAt: iso(proposal.proposedStartAt),
        proposedEndAt: iso(proposal.proposedEndAt),
        consultationType: proposal.consultationType,
        expiresAt: iso(proposal.expiresAt),
        bookedAppointmentId: proposal.bookedAppointmentId || null,
      })),
    })),
    pagination: {
      total: totalCount,
      limit,
      offset,
      returned: rows.rowCount,
      hasMore: offset + rows.rowCount < totalCount,
    },
    counts: {
      recommended: countMap.get("recommended") || 0,
      awaitingSelection: countMap.get("awaiting_selection") || 0,
      readyToBook: countMap.get("ready_to_book") || 0,
      booked: countMap.get("booked") || 0,
      completed: countMap.get("completed") || 0,
      other: countMap.get("other") || 0,
    },
  };
}

module.exports = { listFollowUps, STAGES };
