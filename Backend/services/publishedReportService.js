// Keep the same ownership, type, publication and approval checks wherever the
// portal displays a report or links to it. These constants use fixed SQL aliases.
const PUBLISHED_REPORT_JOIN = "JOIN report_versions rv ON rv.id = mr.published_version_id AND rv.report_id = mr.id";
const PUBLISHED_REPORT_FILTER = `mr.report_type = 'report_1_patient_summary'
  AND mr.publication_state = 'published' AND rv.review_decision = 'approved'`;

const VISIBLE_NOTIFICATION_FILTER = `(n.category <> 'report_ready' OR EXISTS (
  SELECT 1 FROM medical_reports mr ${PUBLISHED_REPORT_JOIN}
   WHERE ${PUBLISHED_REPORT_FILTER}
     AND n.related_entity_type = 'medical_report' AND n.related_entity_id = mr.id
     AND n.recipient_user_id = mr.patient_user_id AND n.created_at = mr.published_at
))`;

async function loadPublishedReports(executor, patientId, { reportId = null, consultationId = null, includeContent = false } = {}) {
  const detail = includeContent ? ", rv.content, rv.rendered_text, rv.content_schema_version, rv.version_number, rv.review_decision" : "";
  const params = [patientId];
  const filters = [];
  if (reportId) filters.push(`AND mr.id = $${params.push(reportId)}`);
  if (consultationId) filters.push(`AND mr.consultation_id = $${params.push(consultationId)}`);
  const { rows } = await executor.query(
    `SELECT mr.*, s.name AS specialty, cl.name AS location_name, d.full_name AS doctor_name,
            CASE WHEN c.status = 'completed' AND c.patient_user_id = mr.patient_user_id THEN c.id END AS related_visit_id${detail}
       FROM medical_reports mr
       ${PUBLISHED_REPORT_JOIN}
       LEFT JOIN consultations c ON c.id = mr.consultation_id
       LEFT JOIN users d ON d.id = mr.doctor_user_id
       LEFT JOIN appointments a ON a.id = c.appointment_id
       LEFT JOIN specialties s ON s.id = a.specialty_id
       LEFT JOIN clinic_locations cl ON cl.id = a.clinic_location_id
      WHERE mr.patient_user_id = $1 AND ${PUBLISHED_REPORT_FILTER} ${filters.join(" ")}
      ORDER BY mr.published_at DESC NULLS LAST`, params);
  return rows;
}

module.exports = { loadPublishedReports, PUBLISHED_REPORT_JOIN, PUBLISHED_REPORT_FILTER, VISIBLE_NOTIFICATION_FILTER };
