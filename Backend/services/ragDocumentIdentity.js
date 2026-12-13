/**
 * Document identity shared by the backend and the Medical RAG service.
 *
 * The RAG stores an opaque string `document_id` and trusts the backend to have
 * authorised it. PostgreSQL stays the source of truth, so the string has to be
 * reversible: a citation that cannot be mapped back to a row the doctor is
 * allowed to open is a citation we must not present as a link.
 *
 * Two namespaces exist today:
 *
 *   report:<medical_reports.id>   an approved clinical report. The id is the
 *                                 PostgreSQL primary key, so re-ingesting the
 *                                 same report always produces the same
 *                                 document_id — no random id per retry, and no
 *                                 collision between two patients because a
 *                                 primary key is unique across the table.
 *
 *   doc:<version-uuid>            an uploaded patient document. The id is the
 *                                 document VERSION (patient_document_versions),
 *                                 not the logical document: a re-upload indexes
 *                                 under a new id, so a citation always names the
 *                                 exact file that was indexed. Resolution maps
 *                                 it back through that table, so a citation is
 *                                 only linkable when the row exists, belongs to
 *                                 the same patient, and has not been revoked.
 *
 * The namespace is a trust boundary, not a naming convention: only the
 * approved-report path may mint a `report:` id, so synthetic or OCR content can
 * never masquerade as an approved clinical record during citation resolution.
 */

const REPORT_NAMESPACE = "report";
const DOCUMENT_NAMESPACE = "doc";
const SEPARATOR = ":";

/** Document ids are capped at 128 characters by the RAG contract. */
const DOCUMENT_ID_MAX = 128;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value);
}

/** `report:<uuid>` for an approved clinical report. */
function reportDocumentId(reportId) {
  if (!isUuid(reportId)) {
    throw new Error("reportDocumentId requires a UUID report id");
  }
  return `${REPORT_NAMESPACE}${SEPARATOR}${reportId}`;
}

/** `doc:<id>` for an uploaded document. The id may be a UUID or a fixture id. */
function uploadDocumentId(id) {
  const text = String(id || "").trim();
  if (!text || text.length > DOCUMENT_ID_MAX - (DOCUMENT_NAMESPACE.length + 1)) {
    throw new Error("uploadDocumentId requires a non-empty id within the length limit");
  }
  if (!/^[A-Za-z0-9._-]+$/.test(text)) {
    throw new Error("uploadDocumentId accepts only [A-Za-z0-9._-]");
  }
  return `${DOCUMENT_NAMESPACE}${SEPARATOR}${text}`;
}

/**
 * Parse a document id into `{ namespace, id }`, or `null` when it carries no
 * recognised namespace. A null result is not an error: it simply means the
 * backend cannot vouch for the document, so the citation stays unresolved.
 */
function parseDocumentId(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > DOCUMENT_ID_MAX) return null;
  const index = text.indexOf(SEPARATOR);
  if (index <= 0) return null;
  const namespace = text.slice(0, index);
  const id = text.slice(index + 1);
  if (!id) return null;
  if (namespace !== REPORT_NAMESPACE && namespace !== DOCUMENT_NAMESPACE) return null;
  return { namespace, id };
}

/**
 * A document id the internal ingestion path is allowed to accept.
 *
 * `report:` is reserved: it can only be produced by the approved-report path
 * inside `ingestApprovedReport`, never supplied by a caller.
 */
function isAcceptableIngestDocumentId(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text || text.length > DOCUMENT_ID_MAX) return false;
  if (text.startsWith(`${REPORT_NAMESPACE}${SEPARATOR}`)) return false;
  return true;
}

module.exports = {
  REPORT_NAMESPACE,
  DOCUMENT_NAMESPACE,
  DOCUMENT_ID_MAX,
  isUuid,
  reportDocumentId,
  uploadDocumentId,
  parseDocumentId,
  isAcceptableIngestDocumentId,
};
