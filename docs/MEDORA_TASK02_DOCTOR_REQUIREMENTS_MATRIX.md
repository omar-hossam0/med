# MEDORA — TASK 02: Doctor Requirements Matrix

Status vocabulary: **IMPLEMENTED**, **ALREADY IMPLEMENTED AND VERIFIED**, **BLOCKED**, **NOT APPLICABLE**, **NOT COMPLETED**.
Evidence refers to `e2e/doctor/task02-doctor.spec.ts` (doctor Playwright), the existing patient suite, and screenshots in `docs/ux-evidence/task02/{before,after}`.

| Requirement | Page / workflow | Original behavior | Implemented behavior | Files affected | Verification evidence | Status |
|---|---|---|---|---|---|---|
| Clinical-priority dashboard | Dashboard | Greeting + hero + counters; no active consultation or next patient | Active consultation and next patient panels above the hero | `overview/DoctorOverview.tsx`, `overview/PriorityPanels.tsx` | DASH test | IMPLEMENTED |
| Actionable summary cards | Dashboard | `Waiting Patients` opened the patient directory | Opens the waiting queue; reports/follow-ups open their real queues | `DoctorOverview.tsx` | DASH test | IMPLEMENTED |
| Requires-attention section | Dashboard | Generic pending-task counts | Real counters + workflow-derived outstanding decisions | `PriorityPanels.tsx` | DASH test | IMPLEMENTED |
| Resume existing consultation | Dashboard / queues | Only via a tab and a forced Consent step | Direct Resume; runner resumes at the server's current step | `DoctorOverview.tsx`, `DoctorConsultationWorkspace.tsx`, `ConsultationRun.tsx` | DASH, CON tests | IMPLEMENTED |
| Grouped sidebar IA | Global | Flat list with dead Profile/Settings/Support entries | Workspace / Clinical / Management groups, real destinations only | `DoctorSidebar.tsx` | NAV test | IMPLEMENTED |
| Nested active state | Global | Active only on exact route | `aria-current` on `/doctor/consultation/[id]` and `/doctor/patients/[id]` | `DoctorSidebar.tsx` | NAV test | IMPLEMENTED |
| Contextual navigation | Patient / AI / Consultation | Browser history only | Breadcrumbs, patient header links, AI back link | `FullPatientProfile.tsx`, `ConsultationShell.tsx`, `MedicalAIWorkspace.tsx` | NAV, PAT, AI tests | IMPLEMENTED |
| Real notifications | Topbar | Static bell with a fake red dot | Real unread count/list/read state via existing endpoint | `DoctorTopbar.tsx` | Source-inspected; API exercised indirectly | IMPLEMENTED |
| Patient quick search | Topbar | Decorative search input | Debounced authorized-patient search and jump | `DoctorTopbar.tsx` | Source-inspected | IMPLEMENTED |
| Appointment views | Appointments | Today / Upcoming / Completed / Cancelled / Follow-ups | Added In Progress; all views preserved | `DoctorSchedule.tsx`, `lib/doctor/navigation.ts` | APT test | IMPLEMENTED |
| Contextual appointment actions | Appointments | Fake check-in/cancel/reschedule local state; empty detail sheet | Start / Resume / View Patient only; reception ownership explained | `AppointmentDetailsDialog.tsx`, `ScheduleTable.tsx` | APT test | IMPLEMENTED |
| Search / no-results recovery | Appointments, Patients | Existing | Verified, with reset | `DoctorSchedule.tsx`, `DoctorPatients.tsx` | APT, PAT tests | ALREADY IMPLEMENTED AND VERIFIED |
| Waiting queue sync | Waiting Queue | Manual refresh | Bounded visible polling, no overlap, preserves data on failure | `WaitingQueue.tsx`, `useVisibleInterval.ts` | JOURNEY test (receptionist check-in) | IMPLEMENTED |
| Honest waiting duration | Waiting Queue | Inferred from slot time | From recorded check-in timestamp | `doctorDashboardService.js`, `ApiTodayAppointment`, `WaitingQueue.tsx` | Source-inspected + JOURNEY | IMPLEMENTED |
| Authorized patient directory | My Patients | Real API; "MRN" label; empty/error conflated | Patient ID label; distinct error/empty states and links | `DoctorPatients.tsx`, `PatientsTable.tsx` | PAT test | IMPLEMENTED |
| Unified patient workspace | Patient chart | Eight tabs; false demo footer; missing labs | Five sections + legacy aliases; real labs/history; provenance footer | `FullPatientProfile.tsx`, `adapters.ts`, `api/doctor.ts` | PAT test | IMPLEMENTED |
| Patient context propagation | Patient → AI / Consultation | `?patient=` existed; invalid patient looked like no selection | Preserved back link and explicit invalid-context notice | `MedicalAIWorkspace.tsx` | AI, NAV tests | IMPLEMENTED |
| Switching patient isolation | Patient workspace | Local state could persist | Patient-keyed reset and server revalidation | `FullPatientProfile.tsx` | PAT test | IMPLEMENTED |
| Medical records & OCR presentation | Patient workspace | Basic labels; no retry action | Human processing states, version/provenance, OCR text clearly marked, retry action | `FullPatientProfile.tsx`, `api/doctor.ts` | PAT test; no uploaded-document fixture | IMPLEMENTED (live OCR not exercised) |
| Evidence readiness | Medical AI | Not shown | Ready/processing/failed/total from authorized document list | `MedicalAIWorkspace.tsx`, `MedicalAIChat.tsx` | AI test | IMPLEMENTED |
| Suggested questions | Medical AI | Sent immediately | Fill the editable composer | `MedicalAIChat.tsx` | AI test | IMPLEMENTED |
| Unavailable RAG state | Medical AI | Existing error mapping | Verified; explicit error + Retry | `MedicalAIWorkspace.tsx` | AI test (live service unavailable) | ALREADY IMPLEMENTED AND VERIFIED |
| Citation provenance | Medical AI | Existing | Preserved unchanged | `EvidencePanel.tsx` (unchanged) | Source-inspected | ALREADY IMPLEMENTED AND VERIFIED |
| Four-phase consultation | Consultation | Six ungrouped steps | Four phases over unchanged server steps | `consultation/model.ts`, `ConsultationShell.tsx` | CON test | IMPLEMENTED |
| Recording consent | Consultation | Explicit consent; fake "transcribing" when declined | Explicit consent; honest declined/STT states; no preselection | `RecordingStep.tsx` | JOURNEY test | IMPLEMENTED |
| Unsaved-recording warning | Consultation | Not present | `beforeunload` guard for active/stopped unsaved audio | `RecordingStep.tsx` | Source-inspected | IMPLEMENTED |
| Transcript versions / approval | Consultation | Version history not displayed; note claimed no STT unconditionally | Version list; conditional STT note; explicit approval | `TranscriptStep.tsx`, `server.ts` | CON test | IMPLEMENTED |
| Report review / publication | Consultation | "Report 1/2/3" labels; no queued state | User-facing names; queued state; approve/publish still separate | `ReportsStep.tsx`, `ReportReviewPanel.tsx`, `server.ts` | REP, JOURNEY tests | IMPLEMENTED |
| Medical record proposals | Consultation | "demo record" copy; no empty state | Correct copy and empty state; two-step review/apply preserved | `RecordUpdatesStep.tsx` | Source-inspected; no proposal fixture | IMPLEMENTED |
| Consultation completion | Consultation | Auto-redirect; no duplicate guard; false "review pending" for empty work | Confirmation + destinations; in-flight guard; empty gates treated as satisfied | `CompletedStep.tsx`, `ConsultationRun.tsx` | JOURNEY test | IMPLEMENTED |
| Follow-up distinction | Consultation | Existing | Recommendation vs booked appointment messaging preserved | `FollowUpStep.tsx` | Source-inspected | ALREADY IMPLEMENTED AND VERIFIED |
| Availability | Availability | Weekly grid + validation | Added dirty-state guard; states preserved | `availability/page.tsx` | AVL test | IMPLEMENTED |
| Loading / empty / error / success states | All doctor pages | Mixed; some indefinite loaders | Explicit skeletons, errors + Retry, honest empty states | multiple | All doctor tests | IMPLEMENTED |
| Duplicate-action prevention | Workspace / consultation | Some local guards | In-flight guards for dashboard actions, consultation start, completion, generation, polling | `DoctorWorkspace.tsx`, `CompletedStep.tsx`, `ReportsStep.tsx` | JOURNEY test | IMPLEMENTED |
| Responsive 390/768/1024/1280/1440 | All doctor pages | 117 px overflow at 390 on consultation | 0 px on all measured pages | `AudioWaveform.tsx`, step grids, overview grid | UX test | IMPLEMENTED |
| Light / dark themes | All doctor pages | Existing | Verified dark theme with no overflow | theme variables only | UX test | ALREADY IMPLEMENTED AND VERIFIED |
| Keyboard / dialog accessibility | Global | Mostly existing | Escape, focus containment, combobox semantics | `AccountMenu.tsx`, `DoctorTopbar.tsx`, overlays | UX test | IMPLEMENTED |
| Patient UX regression | Patient portal | Task 01 baseline | Unchanged | `playwright.config.ts` (doctor specs excluded) | 24/24 patient tests | ALREADY IMPLEMENTED AND VERIFIED |
| API contracts preserved | Backend | Baseline | No contract change except additive dashboard fields | `doctorDashboardService.js` | Backend offline 238/238 | IMPLEMENTED |
| Live OCR / RAG / STT / report provider | AI services | External services not running | Not changed; honest unavailable states | — | BLOCKED | BLOCKED |
| Docker verification | Deployment | Docker daemon unavailable | Not executed | — | `docker info` fails | BLOCKED |
