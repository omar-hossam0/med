const { REPORT_1, REPORT_2, summaryContent, profileDraftContent } = require("./reportContent");

const DRAFT_TYPES = [REPORT_1, REPORT_2];
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const forbidden = /^(?:status|approved|review|publish|publication|generated_by|source_|__proto__|constructor)/i;

function inspectDrafts(reports) {
  if (!record(reports) || Object.keys(reports).some(key => !DRAFT_TYPES.includes(key)) ||
      Buffer.byteLength(JSON.stringify(reports)) > 80000) return null;
  const drafts = {};
  const incomplete = {};
  for (const type of DRAFT_TYPES) {
    if (!Object.hasOwn(reports, type) || reports[type] === null) {
      incomplete[type] = "missing";
      continue;
    }
    const value = reports[type];
    if (record(value) && Object.keys(value).some(key => forbidden.test(key))) return null;
    if (record(value) && value.generated !== false) {
      if (type === REPORT_1) {
        const summary = summaryContent(value);
        if (summary.contentState === "available") drafts[type] = { sections: summary.sections };
      } else {
        const profile = profileDraftContent(value);
        if (profile) drafts[type] = profile;
      }
    }
    if (!Object.hasOwn(drafts, type)) incomplete[type] = "invalid";
  }
  return Object.keys(incomplete).length ? { incomplete } : { drafts };
}

function validIncomplete(details) {
  return record(details) && Object.keys(details).length > 0 &&
    Object.entries(details).every(([type, status]) => DRAFT_TYPES.includes(type) && ["missing", "invalid"].includes(status));
}

class IncompleteDraftsError extends SyntaxError {
  constructor(details) {
    super("One or more report drafts are incomplete.");
    this.details = details;
  }
}

module.exports = { DRAFT_TYPES, inspectDrafts, validIncomplete, IncompleteDraftsError };
