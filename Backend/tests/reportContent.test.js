const { test } = require("node:test");
const assert = require("node:assert/strict");
const { serializeReport } = require("../utils/clinicalSerializers");
const { reportPresentation, REPORT_1, REPORT_2 } = require("../utils/reportContent");
const { _internal: { buildSessionReportFromApprovedReport } } = require("../services/medicalRagService");
const fixtures = require("./fixtures/report-contracts.json");

for (const sample of fixtures.samples) {
  test("Report 1 projection handles " + sample.name, () => {
    const row = { report_type: REPORT_1, content_schema_version: sample.version,
      content: sample.content, rendered_text: sample.renderedText };
    const original = JSON.stringify(row);
    const doctor = reportPresentation(row);
    const patient = serializeReport(row, { includeContent: true });
    const expected = sample.state ? [] : sample.sections ?? fixtures.sections;
    assert.equal(patient.contentState, sample.state ?? "available");
    assert.deepEqual(doctor.sections, expected);
    assert.deepEqual(patient.sections, expected);
    assert.deepEqual(patient.content, { sections: expected });
    assert.equal(patient.renderedText, doctor.renderedText);
    assert.doesNotMatch(JSON.stringify(patient), /synthetic-private-marker/);
    assert.equal(JSON.stringify(row), original);
  });
}

test("indexing uses approved Report 1 sections and excludes private structured fields", async () => {
  const row = { patient_user_id: "fixture", status: "approved", version_id: "version",
    report_type: REPORT_1, content_schema_version: "v1", content: fixtures.samples[1].content };
  const client = { query: async () => ({ rows: [row] }) };
  const data = await buildSessionReportFromApprovedReport(client, "report", "fixture");
  assert.deepEqual(data, { full_report_text: "Summary\nSynthetic visit.\n\nالمتابعة\nمراجعة بعد أسبوعين. Follow up in two weeks." });
  row.rendered_text = "Inconsistent";
  await assert.rejects(buildSessionReportFromApprovedReport(client, "report", "fixture"), { code: "report_not_indexable" });
});

test("indexing leaves Report 2 rendering to RAG and uses database review metadata", async () => {
  const row = { patient_user_id: "fixture", status: "approved", version_id: "version", report_type: REPORT_2,
    content: { chief_complaint: "Synthetic visit.", assessment_and_diagnosis: null,
      treatment_plan: "Review log.", full_report_text: "Untrusted copy.", approved_at: "Untrusted approval." },
    rendered_text: "Inconsistent", reviewed_at: new Date("2026-12-13T10:00:00.000Z") };
  const client = { query: async () => ({ rows: [row] }) };
  const data = await buildSessionReportFromApprovedReport(client, "report", "fixture");
  assert.deepEqual(data, {
    chief_complaint: "Synthetic visit.", treatment_plan: "Review log.",
    approved_at: "2026-12-13T10:00:00.000Z",
  });
});
