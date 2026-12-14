[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T09 · Unify doctor and patient report content

Make one approved summary render identically for the doctor reviewing it and the patient receiving it.

| Planning field | Details |
| --- | --- |
| Status | Report 1 implemented · Report 2 evidence contract pending owner review |
| Proposed responsibility | Backend + frontend + AI |
| Inputs | No task prerequisite |
| Used by | [T10](10-agent-1.md) |
| Guide coverage | B0 |

## Current behavior

The doctor adapter previously read `sections[].title/content`, while the patient adapter read `sections[].heading/body`. A synthetic probe found a blank body on the opposite reader and on both readers for Colab's named fields. The backend now supplies the same Report 1 sections to both readers.

## Scope and decisions

The backend owns the Report 1 content contract. Colab can continue returning `report_1` with `report_type: "patient_friendly"` and its existing named fields. The backend maps them to sections before saving a new version. Report 3 remains reserved pending its scope decision.

## Report 1 content contract

New Report 1 versions store `content_schema_version: "v2"` and `content: { sections: [{ heading, body }] }`. Arrays retain their order. Headings use 1–160 UTF-16 code units and bodies use 1–50,000 after trimming and normalizing line endings. A report requires 1–30 sections and the joined display text is limited to 100,000 code units. Each section needs a non-empty heading and body. Text is plain and supports mixed languages.

For Colab, the backend maps the consultation summary, symptoms and diagnosis, medications and treatment, required tests, follow-up instructions, and suggested follow-up date in that order. Missing and empty fields add no section. Lists become newline-separated text. Only those patient-facing fields are copied.

The doctor workflow and version detail, patient published detail, and patient record detail expose `sections`, `renderedText` and `contentState`. The stored schema identifier is returned as `contentSchemaVersion`. Display text joins each heading and body with a newline and separates sections with a blank line. The compatibility alias `content` contains only the normalized sections for Report 1.

```json
{
  "contentSchemaVersion": "v2",
  "contentState": "available",
  "sections": [
    { "heading": "Summary", "body": "Synthetic visit." },
    { "heading": "المتابعة", "body": "مراجعة بعد أسبوعين. Follow up in two weeks." }
  ],
  "renderedText": "Summary\nSynthetic visit.\n\nالمتابعة\nمراجعة بعد أسبوعين. Follow up in two weeks."
}
```

For a manual revision, send the canonical `content`, `content_schema_version: "v2"`, and the approved `source_transcript_version_id` to `POST /api/doctor/reports/:id/versions`. The backend derives the display text from the sections. Older `v1` requests can still use legacy content and are saved as `v2`.

Historical `v1` reads accept either section format, named Colab fields, legacy `note` or `text`, and rendered-only content. Legacy plain text is displayed under “Report.” If structured content and supplied rendered text both exist, the rendered text must match the deterministic projection after trimming and line-ending normalization. An explicitly malformed sections array cannot fall back to rendered text. Historical versions and hashes stay as stored.

| Content state | Details | Write or review result |
| --- | --- | --- |
| `available` | Valid sections in display order. | Normal authorization, review and publication rules apply. |
| `invalid` | Empty or malformed content. | `report_content_invalid` |
| `conflict` | Structured content and rendered text differ. | `report_content_conflict` |
| `unsupported` | Schema version is unknown. | `report_schema_unsupported` |

The last three states return empty display sections. Manual creation returns 422 and approval or publication returns 409. The doctor can reject an unusable draft. Already-published legacy rows remain in history and choose no display text if unsafe to interpret.

## Report 2 and RAG

Colab and the existing Report 2 `v1` input use nullable text fields `chief_complaint`, `history_of_present_illness`, `assessment_and_diagnosis`, and `treatment_plan`. The notebook can also return `consultation_date`, `approved_at`, and `full_report_text`. Provider approval timestamps carry no approval authority. The backend uses the doctor review and consultation metadata for indexing.

The draft keeps the current Report 2 wire format. An explicit null can represent an unknown value. An omitted field supplies no value, and contradictory evidence requires an explicit conflict representation. The Agent 2 owner still needs to approve how fact-level evidence references and conflicts will be represented and validated. The report indexing projection omits empty fields and does not infer facts from any missing value.

For eligible approved summaries, the RAG mapping uses the same Report 1 display text. For Report 2 with named clinical fields, it sends the clipped field values so the RAG chunker derives headings and text from those same values. An absent named field adds no heading. The projection excludes provider RAG instructions and does not send a document to RAG by itself.

## Implementation checklist

- [x] Define and implement Report 1 `v2` with ordered, validated `{ heading, body }` sections and an explicit unsupported-version state.
- [ ] Specify Report 2’s typed fields and evidence references with the Agent 2 owner. Keep unknown, omitted and conflicting values distinguishable. Exclude internal reasoning and unapproved structured fields from Report 1.
- [x] Normalize historical shapes without editing immutable versions. Reject conflicting structured and rendered text.
- [x] Align the consultation snapshot, version detail, published detail, record detail and TypeScript adapters. Map eligible approved text for RAG.
- [x] Provide synthetic fixtures for both legacy shapes, canonical sections, Colab, rendered-only content, empty scaffolding, mixed language and malformed content.

## Acceptance checks

- [x] The same synthetic section reaches doctor review, published detail and patient record detail with identical content and ordering.
- [x] Empty or malformed sections cannot pass as publishable content. A legitimate legacy record remains readable with its original stored hash.
- [x] Synthetic unknown fields and Report 2 data are excluded from patient summaries. Eligible report text maps deterministically for indexing.

## Completion evidence

Use the [synthetic payloads](../../Backend/tests/fixtures/report-contracts.json) with `npm --prefix Backend run test:offline` and `node --test scripts/report-adapters.test.cjs` from the repository root. The disposable database checks live in `Backend/tests/clinical.test.js`. Deploy the tolerant frontend adapters first, then deploy the API that emits normalized reads and writes `v2` versions. The frontend accepts both response formats during that transition.

Verification passed with 238 offline backend checks, 10 TypeScript adapter tests, and 46 tests across the clinical, transcription, report dispatch and doctor workspace suites in disposable PostgreSQL. A separate live run used a fresh Colab tunnel and the pinned synthetic WAV. Whisper and Agent 1 both returned HTTP 200. The resulting Report 1 `v2` version stayed private through draft and approval, then appeared with identical ordered sections in doctor review and both patient detail APIs after publication. The run also checked the stored hash, the approved report’s indexing projection, and the exclusion of Report 2 from patient access. The disposable database was removed.

## Repository starting points

- `Backend/services/clinicalReviewService.js`
- `Backend/services/consultationWorkflowService.js`
- `Backend/utils/clinicalSerializers.js`
- `Backend/services/medicalRagService.js`
- `src/lib/consultation/server.ts`
- `src/lib/patient/recordAdapters.ts`
- `src/lib/api/doctor.ts`
- `src/lib/api/patient.ts`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
