[Backend task index](README.md)  /  Phase 5 · Clinical evidence and follow-up

# T23 · Complete reference extraction and cited retrieval

Prove that a reference document can be extracted, quality-reviewed, approved, indexed and retrieved with citations under its own access rules.

| Planning field | Details |
| --- | --- |
| Status | Planned · Verify |
| Proposed responsibility | Backend + AI |
| Inputs | [T07](07-agent-dispatch.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 |

## Current behavior

Reference routes and a lexical retrieval service exist. The internal extraction route registers work for `reference_document_version_id`. Patient upload OCR and patient-specific Medical AI have separate identities and authorization requirements.

## Scope and decisions

Respect reference permissions for administration and clinician access without granting access to private charts. No new embedding provider or database extension is assumed.

## Implementation checklist

- [ ] Trace authorized source registration and version creation. Verify the storage reference resolves to an approved reference source and cannot point to a private patient upload. Define how the worker obtains bytes without exposing storage details.
- [ ] Connect the existing `/api/internal/agents/extraction` workflow to the approved text or OCR processor. Send the completed result to the version extraction route with the matching execution and reference IDs. Preserve the original and failure history.
- [ ] Exercise quality review, rejection and correction before version approval. Keep review identity, time and source information. Prevent a service credential from providing human approval.
- [ ] Index approved, reviewed text into traceable chunks with version and location references. Verify the existing lexical path before proposing vector changes. Keep unapproved versions unavailable to ordinary retrieval.
- [ ] Test `/api/reference/rag/query` and history with synthetic reference text. Require authorized patient scope if the existing query includes record evidence. Separate reference citations from patient-record excerpts.

## Acceptance checks

- [ ] A synthetic digital document and a scan each reach extraction with a valid source execution. An unrelated execution, unreviewed version or rejected source cannot be indexed.
- [ ] An approved passage resolves to the right document version and chunk. A question without adequate evidence returns `insufficient_evidence`.
- [ ] Admin reference operations do not grant clinical access. A clinical question cannot use another patient’s record or another doctor’s conversation.

## Completion evidence

Provide a source-to-citation walkthrough, rejection cases and a list of any remaining upstream processing dependencies. If the worker is unavailable, leave the version in a truthful recoverable state.

## Repository starting points

- `Backend/routes/referenceRoutes.js`
- `Backend/services/referenceService.js`
- `Backend/services/agentService.js`
- `Backend/middleware/serviceAuth.js`
- `database/migrations/012_reference_knowledge.sql`
- `database/migrations/015_rag_conversations.sql`
- `Backend/tests/reference.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
