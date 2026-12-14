[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T10 · Generate report drafts from an approved transcript

Generate reviewable drafts from a specific approved transcript. Show which versions succeeded and which still need work.

| Planning field | Details |
| --- | --- |
| Status | Reports 1 and 2 implemented · Report 3 reserved |
| Proposed responsibility | Backend + AI |
| Inputs | [T07](07-agent-dispatch.md), [T09](09-report-contracts.md) |
| Used by | [T11](11-report-release.md), [T24](24-agent-2.md), [T25](25-agent-3.md) |
| Guide coverage | B0 |

## Current behavior

A doctor approval queues work for the exact eligible transcript version. The worker claims that attempt through the authenticated internal API and resolves its two outputs before handing them back. A callback needs the current private receipt. Medora verifies the source approval, care access, AI documentation consent and lease again before it writes either version.

## Scope and decisions

Report 1 stores the [T09](09-report-contracts.md) `v2` summary sections. Report 2 stores the existing `v1` profile and requires meaningful content in at least one of its four named fields. Nulls and omissions are preserved, and text for display and indexing comes from those fields. Report 2 evidence references and conflict decisions remain with the Agent 2 owner. Report 3 keeps its reserved identity and has no generated version.

Colab accepts the existing Whisper fixture and one exact [fictional manual transcript](../../Backend/fixtures/agent1-manual-demo.txt). The manual fixture must come from a manual transcript with no recording and use plain text in English. Both kinds require doctor approval and active AI documentation consent. A near match stays outside the demo even if approved. The external request contains only the allowed transcript text. The callback receipt, consultation and patient identifiers, and service credentials stay inside Medora.

Both valid drafts are written in one transaction. A missing or invalid report produces an incomplete outcome and commits neither new version. Malformed envelopes and unexpected report types fail. The worker keeps the existing maximum of three attempts for recoverable errors such as a provider timeout. Incomplete output is terminal for that intent. An authorized doctor can request a fresh generation once the previous attempt has ended.

## Implementation checklist

- [x] Trigger the [T07](07-agent-dispatch.md) path after approval. Bind the exact transcript version, consultation and patient and recheck eligibility.
- [x] Send a versioned job and validate both drafts against [T09](09-report-contracts.md). Preserve source links and identify missing and malformed content.
- [x] Retain the Report 3 identity pending [T26](26-report-3-decision.md). Report generation succeeds only for the two supported drafts.
- [x] Persist versions with their source, execution and hash. Append new versions on explicit regeneration and refuse duplicate callback delivery.
- [x] Expose waiting, running, incomplete, failed and ready in the workflow API and keep the existing retry controls.
- [ ] Doctor screen integration is deferred by the approved backend and API handoff scope.

## Acceptance checks

- [x] An unapproved version yields `409 transcript_not_approved`. The server binds each claim to its source consultation and refuses mismatched consultation or version IDs.
- [x] A valid result creates one linked version per supported type. Missing content is visibly incomplete and creates no empty draft.
- [x] Concurrent duplicate callbacks create versions once. Approved older versions and publications survive deliberate regeneration. The AI cannot set a review decision.

## Completion evidence

Run the isolated report dispatch suite for consent, claim, replay, regeneration and incomplete outcomes. For the live manual-fixture acceptance check, supply a running Colab tunnel via `REMOTE_STT_URL`, enable `MEDORA_RUN_COLAB_LIVE_TEST=1`, and use the normal disposable database flags. Run from `Backend`.

```powershell
node --test --test-name-pattern "live Colab" tests/reportDispatchDb.test.js
```

The live check generated two drafts from the approved manual fixture and rejected the same callback with 409 on replay. A second live generation appended two unapproved versions while retaining the earlier published version. Simulated missing and invalid Report 2 responses produced the incomplete state with no new draft rows. Verification passed with 238 offline backend tests, 10 existing frontend adapter tests, and 54 disposable PostgreSQL tests across report dispatch, transcription, clinical review and the doctor workspace. The temporary cluster was removed.

## API handoff

Use `GET /api/doctor/consultations/:id/workflow`. `reportGeneration.status` remains the execution status for existing consumers. The new presentation field `state` distinguishes `idle`, `waiting`, `running`, `incomplete`, `failed`, `ready` and `cancelled`. `disabled` indicates paused dispatch independently of the last outcome. `executionId` and `sourceVersionId` identify the shown attempt. `outputs` gives a `state` and nullable `versionId` for each supported report, and `report3` is `reserved`. Check the saved report versions separately if an older draft or publication is still available after an unsuccessful run.

| State | What to show |
| --- | --- |
| `waiting` or `running` | The worker is queued or processing. The snapshot supplies attempt and retry information. |
| `incomplete` | At least one expected report was missing or invalid. The other report may be marked `not_saved`. |
| `failed` or `cancelled` | Use the sanitized `errorCode`. Older versions remain available. |
| `ready` | Both linked draft IDs are available. Doctor review remains a separate action. |

Use `gates.canGenerateReports` and `reportGeneration.approvedSourceVersionId` for the explicit generation action. Send `POST /api/doctor/transcript-versions/:id/regenerate` with `{ "generation_id": "<uuid>" }`. Reuse an intent UUID only when retrying that same request. Another intent while work is active returns 409 `generation_in_progress`. A version without approval returns 409 `transcript_not_approved`. Missing active consent or an outdated approval returns 409 `source_ineligible`. Demo sources outside the exact fixture rules return 409 `demo_source_ineligible`.

## Repository starting points

- `Backend/services/agentService.js`
- `Backend/services/clinicalReviewService.js`
- `Backend/services/consultationWorkflowService.js`
- `Backend/routes/internalAgentRoutes.js`
- `database/migrations/009_agent_reports.sql`
- `Backend/tests/clinical.test.js`
- `src/components/doctor/consultation/ReportsStep.tsx`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
