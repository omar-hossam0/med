# Frontend Completion Guide

This guide tracks Next.js integration against the project decisions and the latest verification.

**Companion files:** `BACKEND_COMPLETION_GUIDE.md` (items `B*`), `PROJECT_COMPLETION_STATUS_2026-12-11.md` (§5.1 live run), `WORKFLOW_CURRENT_AND_TARGET.md` (as-is / to-be).  
**Baseline:** `tsc --noEmit` clean; 44 pages; 32 components already call a real API client. A live API run on 2026-12-12 confirmed the backend behaviours marked **[live]** below.

## Frontend verification · 2026-12-14

| Surface | Current evidence | Remaining check |
| --- | --- | --- |
| Doctor review and publish | The actual Next.js report review panel ran in a headless browser with fixture API responses at 1920, 1440, 1280, 1024, 768, 390 and 360 px in both themes. Publish submitted the selected `version_id` and the released state survived reload. Minimum enabled-button contrast was 4.75:1. | Exercise doctor review and publish through the browser with a live Medora API session. |
| Patient summary content | Ten adapter tests passed for canonical and legacy report formats, scaffold and malformed responses, and compatibility with older server projections. The live API journey received the exact released version and lost the report, visit link and alert after withdrawal. | Walk the actual patient Reports, visit and notification views with live sessions. Withdrawal is currently an API workflow. |
| Recording and AI progress | The backend demonstrated pinned WAV upload, Whisper draft, doctor correction and two Agent 1 drafts. | The existing browser capture and progress screens still require an end-to-end connection and verification against actual upload, transcription and report job states. |
| Booking, reception and documents | The API workflow demonstrated booking and queue handoff. Current code has a real patient document list and upload, document file endpoints, a persistent booking emergency notice and a Level 1 response panel. | Verify these components against the live API in both themes and at the required widths. Exercise external document providers separately. |

The 2026-12-12 observations and F1–F13 are retained as the baseline and checklist. Recheck each item against its current component or API before scheduling implementation.

---

## 0. Decisions that constrain this work

| #  | Decision                                          | Effect on the frontend                                                                              |
| -- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| D1 | Patients do **not** see raw OCR text              | The patient document view shows the file and its status; the text appears only in the doctor's view |
| D2 | Gemini is allowed for patient documents           | Upload shows a consent acknowledgement before sending                                               |
| D3 | Document → medication record                      | **Postponed** — do not build it                                                                     |
| D4 | AI scheduling is in scope                         | The staff and doctor panels already exist; verify them end to end                                   |
| D5 | No anonymous intake form                          | **Do not build one.** The narrative field already exists on the booking form                        |
| D6 | Level-1 triage interrupts the patient immediately | Add the emergency notice and render the `emergency` response                                        |

---

## 1. Current state (verified)

The app is far more integrated than the folder name `src/lib/mock` suggests — that module is mostly **types and formatters**, and `DoctorOverview`, `WaitingQueue` and `FullPatientProfile` import only `type` declarations from it.

**Exactly one module is still demo:** patient medical records → **Documents**.

| File                                                                | Current behaviour                                                |
| ------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `src/components/patient/medical-records/MedicalRecordsModule.tsx:7` | `documents as seedDocuments` — the list is seeded from mock data |
| `src/components/patient/medical-records/UploadDocument.tsx:128`     | `submit()` is a `setTimeout`; nothing is sent                    |
| `UploadDocument.tsx:61,423`                                         | A "simulate failure" demo control                                |
| `FilePreviewModal.tsx:90`                                           | Metadata only — no OCR block                                     |
| `FullPatientProfile.tsx:1020`                                       | Doctor `DocumentsTab` reads mock `record.documents`              |
| `src/lib/api/admin.ts:147`                                          | `request()` forces `Content-Type: application/json` on any body  |

**What the live run changed about this picture:**

- The **backend document path already works**: upload returns `202`, the worker reaches `ocr_succeeded`, and type and date are detected correctly. The demo UI is hiding a working feature, not waiting on one.
- At the time of that run, patient detail exposed `ocrText`. The current contract excludes raw OCR from patient projections and preserves authorized clinician access.
- The file endpoint returned 404 in the baseline. The current patient and doctor document routers contain dedicated file endpoints.
- Report generation stopped upstream in the baseline. The live synthetic run now reaches patient release and withdrawal. The browser check above covers the existing doctor publish control.

### 1.1 Where each item sits in the workflow

| Workflow step (`WORKFLOW_CURRENT_AND_TARGET.md`) | Frontend items |
|---|---|
| Patient books (with emergency notice) | F11 |
| Reception confirms / checks in | already wired — verify only |
| Doctor consults, transcript approved | already wired — verify only |
| Agent 1 drafts, doctor publishes | **blocked by B0** — no frontend work |
| Patient uploads a document | F1, F2, F4, F5, F6, F7 |
| Patient views a document | F3, F8, F10 |
| Doctor views a patient document | F9, F10 |
| AI scheduling panels | already built — verify against D4 |
| Patient sees triage state | F13 (recommended, not required) |

---

## F1 — A multipart request helper *(blocking for everything else)*

**Why:** `request()` at `src/lib/api/admin.ts:147` sets `Content-Type: application/json` whenever a body exists. With `FormData` that destroys the boundary and the server cannot parse the upload.

**Add alongside `request()`, same file, same conventions** (`credentials: "include"`, `x-csrf-token` echo, `ApiError`):

```ts
export async function requestMultipart<T>(path: string, form: FormData, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "POST").toUpperCase();
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  // Deliberately NOT setting Content-Type: the browser must add the boundary.
  if (method !== "GET" && method !== "HEAD") headers.set("x-csrf-token", readCsrfToken());

  const response = await fetch(path, { ...init, method, headers, body: form, credentials: "include" });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.message || "The upload could not be completed.", response.status, data?.code, data?.errors);
  }
  return data as T;
}
```

**Acceptance:** uploading through the helper reaches `POST /api/patient/documents` and returns `202`; the request carries the CSRF header and a browser-generated boundary.

---

## F2 — Document API client + types

**Where:** `src/lib/api/patient.ts` and `src/lib/api/doctor.ts`.

Follow the file's existing rule: *types mirror the backend serializer exactly*. Mirror `serializeDocument` in `Backend/utils/documentSerializers.js`:

```ts
export type DocumentStatus =
  | "uploaded" | "upload_failed" | "ocr_pending" | "ocr_running"
  | "ocr_succeeded" | "ocr_failed" | "rag_pending" | "rag_indexed" | "rag_failed";

export type PatientDocument = {
  id: string;
  patientUserId: string;
  uploadedByUserId: string;
  type: "lab_result" | "prescription" | "radiology" | "medical_report";
  typeLabel: string;
  date: string | null;
  title: string | null;
  status: DocumentStatus;
  version: { id: string; number: number; mimeType: string; sizeBytes: number; pageCount: number | null } | null;
  ocr: {
    engine: string | null; pages: number | null;
    detectedType: string | null; detectedTypeLabel: string | null;
    extractedDate: string | null;
    typeMismatch: boolean; dateMismatch: boolean; hasText: boolean;
    errorCode: string | null; errorMessage: string | null; attempts: number;
  };
  rag: { status: "not_started" | "pending" | "indexed" | "failed" | "not_configured"; errorCode: string | null; errorMessage: string | null };
  createdAt: string;
  updatedAt: string;
  // detail only, and — after B1 — never for patients:
  ocrText?: string;
  ocrLines?: string[];
};
```

Functions:

```ts
patientApi.listDocuments(): Promise<{ documents: PatientDocument[]; pagination: Pagination }>
patientApi.getDocument(id): Promise<{ document: PatientDocument }>
patientApi.uploadDocument(form: FormData): Promise<{ document: PatientDocument }>   // via requestMultipart
patientApi.deleteDocument(id): Promise<{ deleted: boolean; objectDeleted: boolean }>
patientApi.retryDocument(id): Promise<{ retried: "ocr" | "rag"; document: PatientDocument }>
patientApi.documentFileUrl(id): string   // `/api/patient/documents/${id}/file` — relative, like every other call

doctorApi.listPatientDocuments(patientId)
doctorApi.getDocument(id)                // includes ocrText
doctorApi.uploadForPatient(patientId, form)
doctorApi.documentFileUrl(id)
```

**Acceptance:** every function is typed, none invents fields the backend does not return, and no `file_key` or provider name appears in the client.

---

## F3 — Wire the documents list

**Where:** `src/components/patient/medical-records/MedicalRecordsModule.tsx`

1. Delete `documents as seedDocuments` (line 7) and the `useState(seedDocuments)` seed (line 193).
2. Load with `patientApi.listDocuments()` through the existing `useResource` pattern used by the other tabs.
3. Map `PatientDocument` → the view model `DocumentsView` already expects (`name`, `category`, `date`, `size`, `fileType`, `status`), or refactor `DocumentsView` to take `PatientDocument` directly — the second is cleaner if the diff stays contained.
4. **Poll while any document is non-terminal.** `ocr_pending`, `ocr_running`, `rag_pending` are transient. Poll every 5 s, stop when all rows are terminal, stop on unmount, and pause when the tab is hidden.
5. Remove the `documents: 0` assumption in the feed merge if the module builds entries from `MedicalRecordFeed`.

**Acceptance:** the tab shows real documents; a freshly uploaded file moves `ocr_pending → ocr_succeeded` without a manual refresh; no mock import remains for documents.

---

## F4 — Replace the demo upload

**Where:** `src/components/patient/medical-records/UploadDocument.tsx`

1. Delete the `setTimeout` block (line 128) and the `simulateFailure` control (lines 61, 423–437).
2. Remove the "Demo — no server storage" badge (line 181) and the demo copy at lines 194–197 and 452–455.
3. Build `FormData` and call `patientApi.uploadDocument`:

```ts
const form = new FormData();
form.append("file", file);
form.append("user_selected_type", toBackendType(category));   // see F5
if (date) form.append("user_selected_date", date);
if (name.trim()) form.append("title", name.trim());
if (consentGiven) form.append("consent", "gemini_transfer");    // D2, see B7
```

1. Map errors to the existing inline messages: `413` → size, `400 unsupported_file_type` → format, `400 validation_error` → field, `503 storage_unavailable` → retry copy.
2. On success, navigate to the list and let F3's polling show progress. Do **not** fake a success state.

**Acceptance:** a real file appears in the database and reaches `ocr_succeeded`; a 21 MB file shows the size error without a network round trip; a forced failure shows the error state and nothing is stored.

---

## F5 — Category mapping, and "Other"

| UI category    | Backend `user_selected_type` |
| -------------- | ---------------------------- |
| Lab Result     | `lab_result`                 |
| Prescription   | `prescription`               |
| Medical Report | `medical_report`             |
| Imaging        | `radiology`                  |
| **Other**      | **none**                     |

**Recommendation:** remove "Other" from `CATEGORIES` (`UploadDocument.tsx:32`) and from `DocumentsView` filters, and rename the UI label "Imaging" → "Imaging report" so it matches `typeLabel` from the API. If the product owner instead wants a fifth type, that needs backend work (B8) and the UI must not ship before it.

**Acceptance:** every category the UI can produce has a backend equivalent; no request can produce a 400 from this field.

---

## F6 — Align limits with the server

- `MAX_BYTES` at `UploadDocument.tsx:28` is **10 MB**; the server accepts **20 MB**. Raise the client to 20 MB (or lower the server — pick one, do not leave them different).
- The server also accepts `image/webp` and `image/tiff`. Either add them to `ALLOWED_TYPES`/`ALLOWED_EXTENSIONS` or accept that the UI is deliberately stricter — but say which in a comment.
- The 10 MB copy at line 298 and the "Maximum 10 MB" text must match the constant.

---

## F7 — Status badges and labels

`DocumentStatus` on the client has three values (`Patient Uploaded`, `Awaiting Review`, `Clinically Reviewed`); the backend has nine. Map them, do not replace the vocabulary blindly:

| Backend status                                | Badge                   |
| --------------------------------------------- | ----------------------- |
| `uploaded`, `ocr_pending`, `ocr_running`      | Processing              |
| `ocr_succeeded`, `rag_pending`, `rag_indexed` | Ready                   |
| `rag_failed`                                  | Ready (not indexed)     |
| `ocr_failed`                                  | Needs attention + retry |
| `upload_failed`                               | Failed + upload again   |

Add a retry action wired to `patientApi.retryDocument` for `ocr_failed` and `rag_failed`.

**[live]** The verified transitions are `ocr_pending → ocr_succeeded` (roughly 3–10 s for a single-page PDF), with `rag.status = not_configured` on this machine. So in practice a document will sit at **Ready (not indexed)** until B9 is done — the badge must not imply the document is searchable when it is not. Label it "Ready" with a secondary note, not "Indexed".

**Acceptance:** every backend status has a defined badge; no status renders blank; "Ready" never claims the document is indexed.

---


## F8 — OCR block in the document view *(D1)*

**Where:** `src/components/patient/medical-records/FilePreviewModal.tsx:90` — insert after the metadata block, before the demo notice (which is removed in F4).

**Patient view shows status and metadata only:**

- Detected type + `typeMismatch` prompt: *"We read this as a lab result — keep your choice or change it?"*
- Extracted date (with `dateMismatch` when the user supplied a different one)
- Status, and the error message when a stage failed

**Do not render `ocrText` for patients** — decision D1, enforced server-side by B1, so the field will not even be present.

**Acceptance:** the patient modal never contains extracted text; the mismatch prompt appears only when `typeMismatch` is true.

---

## F9 — Doctor Documents tab

**Where:** `src/components/doctor/patients/FullPatientProfile.tsx:1020` (`DocumentsTab`)

Currently reads mock `record.documents`. Replace with `doctorApi.listPatientDocuments(patientId)`.

The doctor's view **does** show the extracted text (D1), with `ocrText` / `ocrLines` from `doctorApi.getDocument(id)`. Present it as evidence, not as a clinical result: a labelled block with the engine name and a note that it is machine-read.

**Acceptance:** a doctor with care access sees the patient's real documents and their text; a doctor without access gets the existing 403 path, not an empty list.

---

## F10 — Preview and download

Today `previewUrl` is a session object URL. Once documents come from the server:

- Preview images with `<img src={patientApi.documentFileUrl(id)} />` (the endpoint from B2), not an object URL.
- PDFs: link or embed the same URL.
- Download: same URL with `download` on an anchor.
- Remove the "Demo preview only. No clinical document was retrieved from a server." notice at `FilePreviewModal.tsx:94`.

**Acceptance:** a stored document previews after a page refresh; no object URL is created for server documents.

---

## F11 — Booking form: emergency notice and level-1 response *(D6)*

**Where:** `src/components/patient/appointments/BookingView.tsx`

1. **Permanent notice above the form** — visible before any interaction, not a dismissible toast:
   > If you have severe chest pain, difficulty breathing, heavy bleeding, or loss of consciousness, call an ambulance (123) now and do not use this form.
2. **Handle the response.** After `onConfirm`, if the payload carries `emergency`, replace the success state with an urgent panel: *"Based on what you described, seek emergency care now."* Keep the appointment — it is still booked.
3. **Fail open in the UI too.** If the request succeeds without `emergency`, show the normal confirmation. Never show an error because triage was unavailable.
4. The existing "Additional Notes" textarea already becomes `patient_notes` (`AppointmentsModule.tsx:221`) — that is the narrative the agent needs (B4). Do not add a second field; just make the hint explicit: *"Describe your symptoms, when they started, and how severe they are."*

**Acceptance:** the notice is present on first paint; a stubbed level-1 response renders the urgent panel; a scheduler outage leaves the booking flow unchanged.

---

## F12 — Counts and consistency

- If the patient dashboard shows a documents count, wire it to `stats.documents` from the medical-record feed (real after B6).
- Remove any remaining `documents: 0` literals in the module (around `MedicalRecordsModule.tsx:360`).

---

## F13 — Optional, decide before starting

- **Deep link to a document.** `DetailType` (`MedicalRecordsModule.tsx:61`) has no `"document"`, so a document modal is not URL-addressable and a refresh closes it. Adding `?document=<id>` is a contained change but touches routing.
- **Patient-facing triage status.** **[live]** Patients currently see no "under review" state — only the bucket (`Upcoming` / `Completed`). The intended workflow in `WORKFLOW_CURRENT_AND_TARGET.md` shows a legible progression ("we're checking your request" → "confirmed" → "completed"). With D6 in force this is worth doing: the patient submits a case, gets an urgent message if level 1, and otherwise needs to understand that a human is deciding. Not required by any decision, but it closes the loop between the triage engine and the person waiting.

---

## 14. Suggested order

| Order | Item                 | Depends on  |
| ----- | -------------------- | ----------- |
| 1     | F1 multipart helper  | —           |
| 2     | F2 client + types    | F1          |
| 3     | F5 category mapping  | B8 decision |
| 4     | F6 limits, F7 badges | —           |
| 5     | F3 list wiring       | F2          |
| 6     | F4 real upload       | F1, F2, F5  |
| 7     | F10 preview/download | B2          |
| 8     | F8 patient OCR block | B1          |
| 9     | F9 doctor tab        | F2          |
| 10    | F11 emergency notice | B5          |
| 11    | F12, F13             | —           |

---

## 15. Definition of done

```bash
cd "C:/Graduation Project/med"
npx tsc --noEmit          # must stay clean
npm run lint              # if configured
npm run build             # optional but recommended before hand-off
```

Manual QA:

- [ ] Upload a PDF → appears as Processing → becomes Ready without a refresh
- [ ] Upload a 21 MB file → size error, no request sent
- [ ] Upload an `.exe` renamed `.pdf` → format error
- [ ] Refresh the page → the document still previews and downloads
- [ ] Patient opens a document → **no extracted text anywhere**
- [ ] Doctor opens the same document → extracted text visible, labelled machine-read
- [ ] Type disagreement shows the "keep or change" prompt
- [ ] Failed OCR shows a retry that works
- [ ] Booking form shows the emergency notice on first paint
- [ ] Stubbed level-1 response shows the urgent panel and keeps the appointment
- [ ] Scheduler down → booking still succeeds
- [ ] No mock import remains for documents: `grep -rn "seedDocuments" src/` returns nothing

**Explicitly out of reach until B0 lands:** the doctor's report review screens and the patient's Reports page will show empty states. That is correct behaviour, not a frontend defect — do not fabricate placeholder reports to make the pages look complete.

---

## 16. Traceability to the workflow document

| `WORKFLOW_CURRENT_AND_TARGET.md` break point | Fixed by |
|---|---|
| 4 — Documents UI is a demo | **F1, F2, F4** (with F3, F5, F6, F7) |
| 5 — No file endpoint | F10 (requires B2) |
| 6 — Patient receives OCR text | F8 (requires B1) |
| 1 — Agent service absent | **no frontend fix** — B0 |
| 2 — Scheduler disabled | panels already built; verify after B3 |
| 3 — RAG not configured | F7 must not claim "indexed" until B9 |
