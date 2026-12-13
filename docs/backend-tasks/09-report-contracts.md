[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T09 · Unify doctor and patient report content

Make one approved summary render identically for the doctor reviewing it and the patient receiving it.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + frontend + AI |
| Inputs | No task prerequisite |
| Used by | [T10](10-agent-1.md) |
| Guide coverage | B0 |

## Current behavior

The doctor adapter reads `sections[].title/content`. The patient adapter and report detail serializer read `sections[].heading/body`. A synthetic probe reproduced a blank body on opposite readers. Both can use rendered text but initial agent versions may omit it.

## Scope and decisions

The contract belongs to the backend, with frontend and model producers reviewing samples together. Do not define Report 3 fields before its scope is approved.

## Implementation checklist

- [ ] Agree a versioned schema for each supported report type. A proposed Report 1 section is `{ heading, body }` with trimmed strings, deterministic order and at least one meaningful body. Define lengths and safe handling of unsupported schema versions.
- [ ] Specify Report 2’s typed fields and evidence references with the Agent 2 owner. Keep unknown, omitted and conflicting values distinguishable. Exclude internal reasoning and unapproved structured fields from Report 1.
- [ ] Normalize historical shapes on read without editing immutable versions. Define precedence for structured and rendered text, including how to reject a conflicting pair. Use a single normalized representation for both readers.
- [ ] Align the consultation snapshot, version detail, published detail, feed detail and TypeScript adapters. Check the RAG session-report mapping separately because it currently expects named clinical fields or rendered text.
- [ ] Share safe synthetic fixtures for both legacy shapes, canonical sections, rendered-only content, empty scaffolding, mixed language and malformed content.

## Acceptance checks

- [ ] The same synthetic section reaches doctor review, published detail and patient record detail with identical content and ordering.
- [ ] Empty or malformed sections cannot pass as publishable content. A legitimate legacy record remains readable without modifying its stored hash.
- [ ] Unknown fields and Report 2 data never appear in patient summaries. Eligible report text can be mapped deterministically for indexing.

## Completion evidence

Publish versioned sample payloads and adapter contract tests. Roll out tolerant readers before switching writers. Retain the previous reader path until legacy fixtures pass.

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
