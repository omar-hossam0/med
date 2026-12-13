[Backend task index](README.md)  /  Phase 5 · Clinical evidence and follow-up

# T22 · Verify citations and remove deleted evidence

Allow authorized clinicians to verify the evidence behind an answer and ensure deleted material cannot reappear in future answers.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + Medical RAG |
| Inputs | [T21](21-rag-completion.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B9 F9 F10 |

## Current behavior

`resolveSources` maps report identifiers but treats uploaded `doc:` evidence as having no local record. Local deletion soft-deletes the row and attempts object removal. Python has a vector deletion helper but no authenticated document deletion route, and current audit flags acknowledge the gap.

## Scope and decisions

[T12](12-original-files.md) provides authorized downloads. A retained audit reference does not grant permission to reopen evidence. Deletion and disclosure policies need a decision before enabling real patient indexing.

## Implementation checklist

- [ ] Resolve `doc:<version-id>` through the version and its owning document. Check patient, current access, allowed version and deletion state. For report citations, verify the originating approved version and withdrawal policy. Generate only authorized local links.
- [ ] Validate evidence for clinician questions, summaries and saved threads. If a source is mismatched or no longer eligible, withhold any answer that may already contain its content. Never rely solely on hiding the citation link.
- [ ] Design an authenticated Python deletion contract validating patient and version ownership before using the existing document-scoped deletion helper. Avoid whole-patient deletion. Coordinate manifest and retrieval filters with in-flight ingestion.
- [ ] Hide deleted content locally at once. Track object removal, index exclusion and verified vector deletion independently. Use bounded, idempotent retries with durable failure information. Prevent delayed indexing from reversing deletion.
- [ ] Agree retention for historical audit, existing conversations, cached answers and withdrawn reports. Preserve required provenance with restricted access. Check whether the report ingestion identity needs an exact approved version binding.

## Acceptance checks

- [ ] An authorized clinician opens a citation to the exact synthetic source. Unknown, deleted or other-patient evidence cannot produce a misleading link or leak through answer text.
- [ ] Delete during indexing, repeat deletion and simulate an upstream outage. No new query or summary includes the deleted content. Retrying removal is safe and reports truthful state.
- [ ] Removing one version leaves another patient and unrelated documents intact. Prior conversations honor the agreed retention policy and current authorization.

## Completion evidence

Deliver an evidence-resolution matrix and before/after synthetic retrieval results. Withhold affected retrieval when exclusion cannot be guaranteed. Never claim remote erasure without confirmation.

## Repository starting points

- `Backend/services/medicalRagService.js`
- `Backend/services/documentService.js`
- `Backend/services/ragDocumentIdentity.js`
- `Backend/services/documentJobRunner.js`
- `Backend/integrations/ragClient.js`
- `midecalRag/app/api/routes.py`
- `midecalRag/app/services/vectorstore.py`
- `midecalRag/app/db/manifest.py`
- `Backend/tests/medicalRag.test.js`
- `Backend/tests/documents.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
