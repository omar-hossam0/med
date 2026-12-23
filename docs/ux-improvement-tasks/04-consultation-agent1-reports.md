# UX Task 04 — Consultation, Agent 1 and report management

| Planning field | Details |
| --- | --- |
| Status | Implemented; verification results below |
| Priority | High |
| Owners | Doctor frontend + clinical backend + Agent 1 integration owner |
| Depends on | [Task 01](01-persistent-ai-scheduling.md) review status, [Task 02](02-receptionist-workspace.md) arrival handoff, [Task 03](03-patient-appointment-tracking.md) patient delivery links |
| Used by | [Task 07](07-end-to-end-verification.md) |

## 1. Objective and baseline

Enable the assigned doctor to start or resume an authorized visit, record consent, create and approve the intended transcript version, generate actual drafts, correct them, review and release the patient summary, and complete the consultation entirely through Medora. Maintain Omar's four presentation phases (Consultation & Recording, Transcript Review, Reports & Medical Records, Finish Consultation), existing unsaved-work warnings, explicit server gates and version history.

Backend already has consent management, a private synthetic audio upload and transcription endpoint, approved transcript versions, durable report execution and status in the consultation workflow response, report version creation, review, publication and withdrawal. Current browser recording primarily registers metadata, while the live Colab path supports only the pinned synthetic WAV/manual transcript fixtures. `ReportsStep.tsx` uses local `requested` state and still describes three generated reports. Its progress should use server `reportGeneration` data. Report editing and withdrawal have existing APIs but are absent from the normal browser flow observed in prior live testing. Omar fixed failure notices and retry of initial generation, and protected unsaved transcript text in memory. His report documents Back/Forward audio-loss limitations.

## 2. Desired doctor journey

1. Dashboard alert or checked-in patient opens the exact visit. The server workflow indicates the current phase. A confirmed booking alone cannot start an unauthorized or premature visit.
2. Capture separate audio recording, transcription and AI documentation decisions. Manual notes/transcript remain available with audio declined. Show the actual audio/transcription capability and consent requirements.
3. For the approved audio path, record/select or use the approved synthetic fixture, upload, transcribe and track draft processing. A failed upload/save preserves permissible in-memory audio until retry/discard/expiry. Otherwise use manual transcript editing.
4. Save a new transcript version, review its exact text and approve it. Report generation starts only for the authorized approved source with active AI consent.
5. Show waiting, running, ready, incomplete, failed and disabled according to persisted execution. Doctor can navigate away and resume. Two report drafts appear together when the provider returns valid output.
6. Review each draft against its source. Correct via a new version, explicitly approve/reject, then publish the exact approved Report 1 if appropriate. Report 2 is clinician-facing and supports existing record-update proposal flow. Report 3 is reserved.
7. Review/apply authorized record proposals, record follow-up decision, then complete the encounter under existing gates. Patient can retrieve the released version and its related visit. Later withdrawal is an authorized, audited action.

## 3. Backend work

### 3.1 Patient identity, consent and transcription

- Reuse consultation start/resume and workflow route (`GET /api/doctor/consultations/:id/workflow`); confirm the browser appointment ID resolves to the correct consultation and actor. Retain access service, care relationship, permissions and session/CSRF checks. Revalidate active consent and scope before each upload, transcription claim/callback and report generation.
- Existing routes `POST .../consents`, `POST .../consents/:consentId/revoke`, `POST .../recordings`, `PUT .../recordings/:recordingId/audio`, `POST .../recordings/:recordingId/transcribe` and workflow snapshots provide the start points. Expose safe capability, accepted input format/size, status, retry eligibility and expiry from actual configuration. Reuse `transcriptionService`, `syntheticAudio`, `colabDemo`; preserve current synthetic-only adapter restrictions and retention. Do not route arbitrary microphone audio or manual transcript to the temporary tunnel without separate owner approval and a supported private transfer/retention design.
- Ensure idempotent upload/transcription requests, recoverable expiry and errors, and source association. Refuse missing/revoked consent, wrong actor/visit, stale source or unsupported media. Failed transcription does not create an approved version. Actual task scope for generic recordings depends on approved service and input policy; UI must show honest capability and manual alternative when unavailable.

### 3.2 Generation status and recovery

- Existing workflow includes `reportGeneration` and `gates.canGenerateReports`. Inspect actual `reportDispatch.js`, report-worker and agent service state mapping and expose safe per-source status, execution ID, attempts, timestamps, transient/final error, ready report IDs and retry conditions as needed. Map queued/running/failed/incomplete/ready from persisted execution, with explicit disabled/consent states. Avoid a second dispatch mechanism.
- Reuse approved transcript source, `POST /api/doctor/transcript-versions/:id/regenerate` and existing approval dispatch behavior. Ensure duplicate retries reuse current work where appropriate; enforce claim token and source consent checks. Keep the pair of Report 1 and 2 atomic for a generation attempt; partial/invalid provider output is incomplete and previous valid versions remain. Preserve any existing published version when regenerating.
- Handle crash/restart, lost 202 response, provider timeout and version changes. On a new source version, associate new drafts with that source and respect existing review/publication policy. Ensure only the exact eligible execution can submit results. Keep Report 3 deferred pending [its product specification](../backend-tasks/26-report-3-decision.md).

### 3.3 Draft correction, precise approval and publication

- Use `GET /api/doctor/reports/:id/versions/:versionId`, `POST .../reports/:id/versions`, `POST .../report-versions/:id/review`, `POST .../reports/:id/publish` and `POST .../reports/:id/withdraw`; inspect exact current request validation before wiring. Reuse Report 1 v2 ordered `{ heading, body }` canonical representation and legacy reader adapters. Ensure edited structured content and rendered text agree, and report references the exact approved transcript version. Use existing clinicalReviewService/reportContent validation and transaction-safe version creation.
- Report 2 editing should expose only agreed structured fields and validation, preserving the existing Agent 2 contract boundary. If its version/review flow cannot represent a safe correction today, document this and request contract agreement before extending. Retain existing immutable history and approval audit. No patient release for Report 2 or Report 3.
- Maintain separate approve, publish and withdraw permissions and explicit version IDs. Publishing approved A while new draft B exists must continue serving A until an authorized release transition. Reject invalid/ambiguous version references, concurrent duplicate publication and unauthorized withdrawal. Reuse patient report/feed, notification and publication history; ensure withdrawal removes patient access without deleting clinical history.
- For report generation dates, use consultation clinic-local date and preserve transcript-relative intervals when an exact calendar date was not supplied; fixture claims such as invented follow-up dates must be flaggable and editable. AI-derived output always needs doctor review, never automatic clinical facts or prescriptions.

### 3.4 Work prioritization and completion

Derive dashboard attention counts using existing authorized appointment/consultation and report/proposal queries. Add Task 01 pending scheduling reviews and clinical workflow tasks with stable links to exact patient/appointment/version. Do not count unavailable Report 3. Reuse existing record proposal review/apply and follow-up APIs, consult completion and linked appointment transition. Verify interrupted start/completion and return states. If new approval or completion semantics are needed, obtain the owner's decision and update contracts before implementation.

## 4. Frontend work

- Extend `DoctorOverview.tsx`, `PriorityPanels.tsx` and consultation workspace tabs with durable pending actions and exact links (including AI scheduling review, transcript, report and record proposal). Preserve Omar's active consultation panel, current stage and direct Resume links.
- `ConsentStep.tsx`, `RecordingStep.tsx`, `TranscriptStep.tsx`: expose independent decisions, current capability and consent explanations. Attach audio upload/transcribe controls to real endpoints for approved input only. Display upload/transcribing/draft/failure states from server and preserve safe local input on transient failure. Add a deliberate manual path; in the synthetic Colab demonstration explain fixture-only eligibility and provide a clear approved fixture action. A local media blob must never become an invented transcript. Keep warning on in-app discard and full unload; consider navigation design that retains in-memory recording safely inside the consultation. Document browser Back/Forward limitation if it cannot be solved without new persistence policy.
- In `src/lib/consultation/{model,server}.ts`, `src/lib/api/doctor.ts`, workflow provider and `ReportsStep.tsx`, carry `reportGeneration` status from API into display, use visible bounded polling while waiting/running, reload on returning and gate Generate/Retry on persisted state. Show the reason for disabled buttons and keep prior valid reports available while a new run is queued. Replace misleading three-report labels and count only two supported report types. Mark Report 3 reserved without pending approval counts.
- `ReportReviewPanel.tsx`: show source version, transcript comparison, report version history and explicit Edit (new version), Reject, Approve, Publish and Withdraw as allowed. Use structured form on Report 1 and agreed Report 2 fields. Keep edited draft in memory under existing unsaved-work guard, show field validation/server messages and retain failed submissions. Confirm exact publication version and recipient. Withdraw action confirms consequence and refreshes report and patient delivery state. Never allow modifying an approved version in place.
- Keep `RecordUpdatesStep.tsx`, `FollowUpStep.tsx` and `CompletedStep.tsx` server-gated. Clearly distinguish no proposals from pending proposals; follow-up suggestion from confirmed slot; display completion blockers with direct links to resolve them. Ensure start, complete and publish are protected against duplicate clicks and stale server state.

## 5. Implementation sequence

1. Review latest code and live guide, inventory workflow fields, capabilities, gates and endpoint contracts. Resolve the audio and Report 2 decisions below.
2. Wire server state and UI capability/consent/recording/manual flow; test synthetic upload, actual Whisper when approved, no consent and offline paths.
3. Implement execution-state adapter and polling, two-report progress and retry. Test worker restart, partial output, provider failure and approved transcript version links.
4. Build versioned editor and release/withdraw controls, verify structured content and exact version behavior. Integrate dashboard pending work and completion/related visit handoff.
5. Test full user journey through the browser with doctor/patient accounts, then update Section 5 of `MEDORA_USER_TESTING_GUIDE.md` and the backend task handoffs with real UI instructions.

## 6. Acceptance criteria

| ID | Test | Expected outcome |
| --- | --- | --- |
| C01 | Reception checks in and doctor starts/resumes; reload each phase | One encounter, correct authorized patient and server stage |
| C02 | Decline audio, grant AI documentation, use allowed manual transcript | Manual draft and approval supported; no audio/transcription request |
| C03 | Approved synthetic audio upload and live Whisper | Real private upload, draft text with provenance, no generation before approval |
| C04 | Missing/revoked consent, unsupported audio, wrong patient or stale callback | Rejected safely, no unauthorized bytes/provider requests/approval |
| C05 | Edit transcript, navigate, lose save response and retry | Draft retained where supported; exact saved version identified, no silent loss or duplicates |
| C06 | Generate, leave, worker restarts, return | Persisted correct status; two drafts when successful; incomplete output saves neither new draft |
| C07 | Provider unavailable or 429/timeout, retry | Understandable state and permitted recovery; no duplicate source execution or fabricated reports |
| C08 | Edit report, approve A, create newer B, publish/withdraw via UI | New version preserved; exact A visible only after release; no duplicate alert; withdrawal removes patient access |
| C09 | Report 2, Report 3 or another patient attempts direct access | Only authorized clinician review; Report 3 excluded from completion count; no patient disclosure |
| C10 | Record proposal, follow-up and completion | Existing provenance and gates enforced, linked appointment completes, released summary remains accessible |
| C11 | Refresh, errors, keyboard/mobile/light/dark | No false states, retained safe drafts and usable controls in both themes |

Run focused `reportDispatch.test.js`, `reportDispatchDb.test.js`, `transcriptionDb.test.js`, `syntheticAudio.test.js`, `reportContent.test.js`, `colabDemo.test.js`, `reportReleaseDb.test.js`, `doctorWorkspace.test.js`, `clinical.test.js`, `scripts/report-adapters.test.cjs` and Omar's existing doctor Playwright tests. `npm --prefix Backend run test:report-release` and offline tests supplement isolated DB suites. Add only targeted regression tests for new editor/worker state/recovery. Four earlier provider-dependent clinical failures must be retested or reported blocked. Use approved synthetic payloads and separate authorized test DB. [Task 07](07-end-to-end-verification.md) specifies the joint live/provider verification.

## 7. Owner decisions and starting files

- Confirm supported audio/transcript input for initial presentation (recommend retaining the approved synthetic fixture path until the service owner approves arbitrary input, storage and consent policy). Confirm how to preserve unsaved audio across Back/Forward without unauthorized persistence. Report 3 purpose, audience and storage are unresolved. Confirm any proposed extension of Report 2 fields with the Agent 2 owner. No implicit approval to change these policies or wire real patient input to the temporary tunnel.
- `Backend/services/{consultationService,consultationWorkflowService,transcriptionService,syntheticAudio,colabDemo,reportDispatch,agentService,clinicalReviewService,publishedReportService,doctorDashboardService}.js`, `Backend/routes/doctorRoutes.js`, `Backend/scripts/report-worker.js`, `Backend/utils/reportContent.js`, `STT_and_Agent1/`.
- `src/components/doctor/consultation/*`, `src/components/doctor/UnsavedWorkGuard.tsx`, `src/components/doctor/overview/{PriorityPanels,DoctorOverview}.tsx`, `src/lib/consultation/{model,server}.ts`, `src/lib/api/doctor.ts`, `scripts/report-adapters.test.cjs`.
- [Recording/transcription](../backend-tasks/08-recording-transcription.md), [Report contracts](../backend-tasks/09-report-contracts.md), [Agent 1](../backend-tasks/10-agent-1.md), [Report release](../backend-tasks/11-report-release.md), [Colab adapter](../backend-tasks/colab-demo.md).

## 8. Implementation and verification record — 2026-12-23

### Approved scope

- The temporary Colab transport remains restricted to the pinned fictional WAV, its two approved transcript texts, and the separate approved fictional manual transcript. Arbitrary audio and transcripts require a separately agreed extension. Report 3 remains reserved. The Report 2 editor retains the four agreed clinical fields and the existing contract.
- The audio draft is held in browser memory for at most 15 minutes. The existing navigation warning protects unsaved audio while its step is open; browser Back/Forward can still bypass that warning. In-session navigation retains the selected file until expiry or intentional discard. Refresh or tab closure loses the in-memory buffer. No localStorage or durable audio storage was introduced.
- Synthetic verification uses `medora_test_ux02`, retained by request. No schema migration or production data changes were required.

### Main implementation

- Independent consent choices, resumable consultation state, pinned fixture upload and real transcription, exact manual and speech-correction shortcuts, transcript versions and explicit review.
- Persisted generation state, bounded refresh while queued/running, stable generation intent, atomic two-draft result, and visible errors. The browser supports correction, approval, exact-version release and withdrawal using existing clinical APIs.
- Report 2 retains its four-field contract. The Colab adapter preserves the actual visit date for the structured profile; doctor review of relative follow-up wording is required. Dashboard attention counts use authorized persisted encounters, with exact consultation links and Task 01 scheduling reviews.
- Updated [user testing guide](../../MEDORA_USER_TESTING_GUIDE.md#5-doctor-consultation-agent-1-and-patient-report) and [Colab handoff](../backend-tasks/colab-demo.md). The launcher is set to the currently supplied tunnel. Tunnel readiness is session-specific.

### Executed verification

| Check | Result |
| --- | --- |
| TypeScript compilation (`npx tsc --noEmit`) | Passed |
| Offline backend suite | 239 passed |
| Report adapters | 10 passed |
| First focused isolated clinical, doctor, release, dispatch and transcription run | 53 passed, 2 live checks skipped |
| Doctor workspace suite after dashboard aggregate change | 16 passed |
| Live Agent 1 and Whisper tests with the newly supplied tunnel | 2 passed (manual report generation, private fixture upload and Whisper draft) |
| Real browser audio workflow | Passed, including staff check-in, doctor start, consent, upload, Whisper draft, approved fictional correction, real report generation, Report 1 correction, approval of version A, newer draft B, publication of exact A, separate patient UI showing A, withdrawal and patient unavailable screen, Report 2 edit/approval and linked appointment completion |
| Real browser manual workflow (new tunnel) | Passed with audio and transcription declined, AI documentation granted, exact fictional manual transcript saved and approved, zero recording rows, real Agent 1 result, exact-version publication/withdrawal, Report 2 correction/approval and completion |
| Manual workflow layout | 56 measurements across manual transcript, reports, review and editor at seven widths in both themes; 0 horizontal overflow. Evidence under `.test-artifacts/ux-consultation-manual-browser/`. |
| Main audio-workflow control contrast | 10 rendered control measurements in the two themes, minimum ratio 4.75:1 (AA threshold 4.5:1). See `.test-artifacts/ux-consultation-browser/contrast.json`. |
| Audio workflow layout | 70 measurements across recording, transcript, reports, review and editor at seven widths in both themes; 0 horizontal overflow. Screenshots and measurements are under `.test-artifacts/ux-consultation-browser/`. |
| Launcher preflight | Passed, database name verified read-only; expected OCR/RAG/scheduler/frontend ports reported. No application services started by preflight. |

The first broad rerun against the retained database encountered eight dispatch assertions because previous synthetic executions remained queued in the shared test database. Both targeted live tests passed separately. The test database and its immutable report history were retained. The original doctor Playwright suite requires its own preseeded `e2e.*@medora.test` accounts, which are absent from the authorized database. It was not run. The focused real-browser script [`scripts/verify-consultation-workspace.cjs`](../../scripts/verify-consultation-workspace.cjs) uses new synthetic actors and the existing isolated database guard. The screenshots and computed contrast checks establish the main controls and responsive layout. An exhaustive WCAG audit of every possible state and the full legacy suite remain unverified.
