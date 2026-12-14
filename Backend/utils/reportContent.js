const REPORT_1 = "report_1_patient_summary";
const REPORT_2 = "report_2_structured_profile";
const SUMMARY_VERSION = "v2";
const PROFILE_SECTIONS = [
  ["chief_complaint", "Chief Complaint"],
  ["history_of_present_illness", "History of Present Illness"],
  ["assessment_and_diagnosis", "Diagnosis"],
  ["treatment_plan", "Treatment Plan"],
];

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const trim = value => value.replace(/\r\n?/g, "\n").trim();
const text = (value, limit) => typeof value === "string" && !value.includes("\0") &&
  trim(value).length <= limit ? trim(value) : null;
const renderSections = sections => sections.map(({ heading, body }) => `${heading}\n${body}`).join("\n\n");
const validDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function readSection(section, legacy) {
  if (!isObject(section)) return null;
  if (!legacy && (Object.hasOwn(section, "title") || Object.hasOwn(section, "content"))) return null;
  const heading = text(section.heading ?? (legacy ? section.title : undefined), 160);
  const body = text(section.body ?? (legacy ? section.content : undefined), 50000);
  if (!heading || !body ||
      (legacy && Object.hasOwn(section, "title") && text(section.title, 160) !== heading) ||
      (legacy && Object.hasOwn(section, "content") && text(section.content, 50000) !== body)) return null;
  return { heading, body };
}

// Colab v1 outputs named patient-facing fields. Copy only those fields.
function colabSections(content) {
  if (content.report_type !== "patient_friendly") return null;
  const sections = [];
  const fields = [
    ["Consultation summary", content.consultation_summary],
    ["Symptoms and diagnosis", content.symptoms_and_diagnosis_simple],
    ["Medications and treatment", content.medications_and_treatment, true],
    ["Required tests", content.required_tests, true],
  ];
  if (content.follow_up != null && !isObject(content.follow_up)) return null;
  fields.push(["Follow-up instructions", content.follow_up?.instructions]);
  const date = content.follow_up?.suggested_date;
  if (date != null) {
    if (!validDate(date)) return null;
    fields.push(["Suggested follow-up date", date]);
  }
  for (const [heading, value, list] of fields) {
    if (value == null) continue;
    const items = list && Array.isArray(value) && value.length <= 100
      ? value.map(item => text(item, 50000))
      : null;
    if (list && (!items || items.some(item => !item))) return null;
    const body = list ? items.join("\n") : text(value, 50000);
    if (body === null) return null;
    if (body) sections.push({ heading, body });
  }
  return sections;
}

function summaryContent(content, renderedText, version = "v1") {
  const unavailable = contentState => ({ contentState, sections: [], renderedText: null });
  if (!["v1", SUMMARY_VERSION].includes(version)) return unavailable("unsupported");
  if (!isObject(content)) return unavailable("invalid");
  const legacy = version === "v1";
  const rendered = renderedText == null ? "" : text(renderedText, 100000);
  if (rendered === null) return unavailable("invalid");
  let sections;
  let plainText = false;
  if (Object.hasOwn(content, "sections")) {
    if (!Array.isArray(content.sections) || content.sections.length > 30) return unavailable("invalid");
    sections = content.sections.map(section => readSection(section, legacy));
  } else if (!legacy) {
    return unavailable("invalid");
  } else if (Object.hasOwn(content, "report_type")) {
    sections = colabSections(content);
  } else {
    const legacyText = content.note ?? content.text;
    const body = text(legacyText ?? rendered, 50000);
    if (body === null) return unavailable("invalid");
    plainText = true;
    sections = body ? [{ heading: "Report", body }] : [];
  }
  if (!sections?.length || sections.some(section => !section || section.body.length > 50000)) {
    return unavailable("invalid");
  }
  const canonical = renderSections(sections);
  if (canonical.length > 100000) return unavailable("invalid");
  if (rendered && rendered !== canonical && !(plainText && rendered === sections[0].body)) {
    return unavailable("conflict");
  }
  return { contentState: "available", sections, renderedText: canonical };
}

function profileDraftContent(content) {
  if (!isObject(content)) return null;
  const result = {};
  const sections = [];
  for (const [key, heading] of PROFILE_SECTIONS) {
    if (!Object.hasOwn(content, key)) continue;
    const value = content[key];
    if (value === null) {
      result[key] = null;
      continue;
    }
    const body = text(value, 8000);
    if (!body) return null;
    result[key] = body;
    sections.push(`${heading}:\n${body}`);
  }
  if (!sections.length) return null;
  if (Object.hasOwn(content, "consultation_date")) {
    if (content.consultation_date !== null && !validDate(content.consultation_date)) return null;
    result.consultation_date = content.consultation_date;
  }
  return { ...result, full_report_text: sections.join("\n\n") };
}

function reportPresentation(row, reportType = row.report_type) {
  if (reportType === REPORT_1) return summaryContent(row.content, row.rendered_text, row.content_schema_version);
  if (reportType === REPORT_2 && row.content_schema_version === "v1") {
    const sections = PROFILE_SECTIONS.flatMap(([field, heading]) => {
      const body = text(row.content?.[field], 50000);
      return body ? [{ heading, body }] : [];
    });
    if (sections.length) return { sections, renderedText: renderSections(sections) };
  }
  return { renderedText: row.rendered_text || null };
}

module.exports = { REPORT_1, REPORT_2, SUMMARY_VERSION, PROFILE_SECTIONS, summaryContent, profileDraftContent, reportPresentation };
