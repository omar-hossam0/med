const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const fixtures = require("../Backend/tests/fixtures/report-contracts.json");
const { reportPresentation, REPORT_1 } = require("../Backend/utils/reportContent");
const { serializeReport } = require("../Backend/utils/clinicalSerializers");

// Compile the app's actual TypeScript adapters for this standalone test.
const previous = require.extensions[".ts"];
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
};
const { toConsultationState } = require("../src/lib/consultation/server.ts");
const { toUiReport } = require("../src/lib/patient/recordAdapters.ts");
if (previous) require.extensions[".ts"] = previous;
else delete require.extensions[".ts"];

function doctorBody(version) {
  const state = toConsultationState({
    consultation: { consents: [], recordings: [] }, transcript: null, proposals: [], followUps: [],
    reports: [{ reportType: REPORT_1, versions: [version] }],
  });
  return state.reports.report1.body;
}

function join(sections) {
  return sections.map(({ heading, body }) => heading + "\n" + body).join("\n\n");
}

for (const sample of fixtures.samples) {
  test("doctor and patient render the same sections for " + sample.name, () => {
    const row = { report_type: REPORT_1, content_schema_version: sample.version,
      content: sample.content, rendered_text: sample.renderedText };
    const doctor = { ...reportPresentation(row), content: row.content, contentSchemaVersion: sample.version };
    const patient = toUiReport(serializeReport(row, { includeContent: true }));
    const expected = sample.state ? [] : sample.sections ?? fixtures.sections;
    assert.deepEqual(patient.sections, expected);
    assert.equal(doctorBody(doctor), join(expected));
  });
}

test("legacy API responses remain readable before the new projections arrive", () => {
  for (const name of ["legacy doctor", "legacy patient", "rendered only"]) {
    const legacy = fixtures.samples.find(sample => sample.name === name);
    const expected = legacy.sections ?? fixtures.sections;
    assert.equal(doctorBody(legacy), join(expected));
    assert.deepEqual(toUiReport(legacy).sections, expected);
  }
});
