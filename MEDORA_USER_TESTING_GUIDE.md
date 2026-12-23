# Medora user testing guide for this localhost

Updated 23 December 2026 · Main Medora application, local PostgreSQL `medora_db`, existing user accounts

Run the main Medora code from `C:\Graduation Project\med` and sign in with the accounts already stored in `medora_db`. The local browser URL is [http://localhost:3000/login](http://localhost:3000/login). Use the existing records authorized for your walkthrough. Changes made in this session are saved to the main database.

- [Start the local services in VS Code](#0-run-medora-on-this-localhost-from-vs-code)
- [Confirm your accounts and scope](#1-start-here)
- [Find pages by role](#2-page-directory)
- [Test booking and scheduling](#3-first-visit-and-appointment-handoff)
- [Test OCR and Medical RAG](#4-ocr-and-medical-rag-in-one-visit)
- [Test the doctor dashboard and workspace](#50-doctor-dashboard-and-workspace)
- [Test Agent 1 and report release](#5-doctor-consultation-agent-1-and-patient-report)

## 0. Run Medora on this localhost from VS Code

### Start the stack with one command

Open [`start-medora.cjs`](start-medora.cjs) in VS Code and set the `agent1Url` field near the top. Use the full endpoint for an approved main-app report provider, or the current Quick Tunnel origin for Colab's synthetic-only mode. The launcher applies the URL to its child processes before they start. It reads credentials from the existing ignored environment files.

From the repository root in PowerShell, run:

```powershell
node .\start-medora.cjs
```

You can pass a different URL for one run, or check the setup without starting or replacing processes:

```powershell
node .\start-medora.cjs --agent1-url 'https://YOUR-AGENT-1-ENDPOINT'
node .\start-medora.cjs --check
```

The launcher verifies `medora_db`, starts the local PostgreSQL Windows service if needed, and starts or reuses OCR, RAG, the scheduler, and the frontend. If it finds the earlier combined demo backend on port 5000, it replaces that process with the main backend. It stops with a message if a different backend owns the port. It enables scheduler connectivity using the scheduler's private shared key for this run. `SCHEDULER_ALLOW_REAL_PATIENTS` still follows `Backend/.env`.

For a normal Agent 1 provider, keep its private token and provider/model/prompt settings in `Backend/.env`. For Colab, the existing backend restrictions accept only the approved synthetic inputs. With no active provider URL, the launcher starts the rest of Medora and reports that Agent 1 is paused.

When ready, the launcher opens **http://localhost:3000/login**. Keep its terminal open. Press **Ctrl+C** to stop the processes it started. Startup logs are in `.test-artifacts/local-launch`. The manual commands below remain available for diagnosing or running individual services.

### 0.1 Identify the running processes

In VS Code, select **File → Open Folder** and open `C:\Graduation Project\med`. Choose **Terminal → New Terminal → PowerShell**. Use a separate terminal for each process you start and leave it open.

Run this from the repository root to see which ports are already in use.

```powershell
Set-Location 'C:\Graduation Project\med'
Get-NetTCPConnection -State Listen -LocalPort 3000,5000,5432,8000,8001,8002 -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, OwningProcess
```

| Component | Local address | Startup location |
| --- | --- | --- |
| Medora frontend | `http://localhost:3000` | Repository root |
| Express backend | `http://127.0.0.1:5000` | Repository root launcher or `Backend` |
| PostgreSQL | `127.0.0.1:5432` | Existing Windows PostgreSQL service |
| Medical RAG | `http://127.0.0.1:8000` | `midecalRag` |
| OCR | `http://127.0.0.1:8001` | `Medora-ocr-service` |
| AI scheduler | `http://127.0.0.1:8002` | Repository root |
| Agent 1 report worker | Connects to Express and the configured provider | Repository root, separate terminal |

**Check the backend before signing in.** At review time, the website and Python services were responding, but port **5000** still belonged to the earlier combined demo launcher. That process was connected to its own database. If it is still running, stop the demo backend in its owning terminal before starting the normal backend. A successful check of `Backend/.env` tells you where the *next* normal backend process will connect. It does not change a process already listening on port 5000.

### 0.2 Verify the existing PostgreSQL database

Keep the PostgreSQL Windows service running. In the root terminal, run the read-only connection check.

```powershell
npm --prefix Backend run db:test
```

The expected output on this machine is `PostgreSQL connection successful. Database: medora_db`. The main `Backend/.env` uses `DB_HOST=127.0.0.1`, `DB_PORT=5432`, and `DB_NAME=medora_db`. Keep its existing database username and password. Check the correct target before using the application to change records. The Task 06 Medical RAG and OCR review changes require migration 032. It has been applied and verified on this local `medora_db`. On another database, run the canonical migration command after confirming the intended target and obtaining the database owner's authorization. Database creation, seeding, admin bootstrap, and resets are outside this startup walkthrough.

If this terminal was used for disposable database tests, clear those process-specific overrides before starting the main backend. They can take precedence over the environment file.

```powershell
Remove-Item Env:MEDORA_RUN_DB_TESTS, Env:MEDORA_TEST_DB_NAME -ErrorAction SilentlyContinue
npm --prefix Backend run db:test
```

### 0.3 Start the local web app

The dependencies and Python virtual environments are already present on this machine. If the Node dependencies are missing in your checkout, install from the repository root with `npm ci` and `npm --prefix Backend ci`. Use `npm.cmd` if PowerShell blocks the `npm.ps1` wrapper.

If both ports **3000** and **5000** are free, start the main frontend and backend together in a terminal named **Medora**.

```powershell
Set-Location 'C:\Graduation Project\med'
npm run dev
```

If the frontend is already serving the same checkout on port **3000**, start just the normal backend after port **5000** is free.

```powershell
Set-Location 'C:\Graduation Project\med\Backend'
npm run dev
```

If only the normal backend is running, start just the frontend from the root.

```powershell
Set-Location 'C:\Graduation Project\med'
npm run dev:frontend -- --hostname 127.0.0.1 --port 3000
```

Use one frontend and one backend. This machine uses `NODE_ENV=development` for the normal local HTTP launcher, `PORT=5000`, and `APP_URL` and `FRONTEND_ORIGIN` set to `http://localhost:3000`. The normal backend also starts the document worker for OCR and RAG. Wait for its startup message, open [Medora sign-in](http://localhost:3000/login), and sign in again with the main database accounts. If the browser still holds a demo session, use a separate browser profile or sign out before signing back in.

### 0.4 Start OCR on port 8001

In a terminal named **OCR**, start the service if it is not already responding. The virtual environment and Tesseract are installed on this machine. The PATH line makes Tesseract available to this terminal.

```powershell
Set-Location 'C:\Graduation Project\med\Medora-ocr-service'
$env:Path = 'C:\Program Files\Tesseract-OCR;' + $env:Path
tesseract --list-langs
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

For the local academic demonstration, `Backend/.env` uses `OCR_PATIENT_ENGINE=gemini` and an empty `OCR_GEMINI_DEMO_PATIENT_IDS=`. Every existing and newly registered patient account uses Gemini for document OCR. Use synthetic documents. Select the file first, then acknowledge the Gemini transfer on the upload form. `Medora-ocr-service/.env` also uses `OCR_ENGINE=gemini` and contains the Gemini API key. Gemini errors are reported for retry; queued documents without recorded transfer consent require a new upload with consent. Previously extracted documents retain their original engine and results. To restore local OCR for all accounts, set `OCR_PATIENT_ENGINE=tesseract`, clear `OCR_GEMINI_DEMO_PATIENT_IDS`, set `OCR_ENGINE=tesseract` in the OCR service, and restart both services.

`Backend/.env` points to `http://127.0.0.1:8001`. Its `OCR_SERVICE_API_KEY` must equal `CAREOS_API_KEY` in `Medora-ocr-service/.env`. If that virtual environment needs rebuilding, use `python -m venv .venv` from the OCR folder and install `requirements.txt` with its interpreter. [OCR setup details](MEDORA_OCR_MANUAL_TESTING_GUIDE.md)

### 0.5 Start Medical RAG on port 8000

In a terminal named **RAG**, start the existing service from its own folder so its relative SQLite path resolves correctly.

```powershell
Set-Location 'C:\Graduation Project\med\midecalRag'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Local RAG uses Qdrant and Gemini (`LLM_PROVIDER=gemini`) as the primary provider for query expansion, history rewrite, report-based answers and summaries. OpenRouter is the configured fallback. The provider order applies uniformly to authorized patient accounts. For the academic walkthrough use fictional inputs. Use the existing settings in `midecalRag/.env`. The shared `RAG_API_KEY` must match in that file and `Backend/.env`; Express points to `http://127.0.0.1:8000`. Wait for embedding and collection readiness and `Application startup complete`. A first startup can take longer while the embedding models download. If the virtual environment is missing, create `.venv` in this folder and install its `requirements.txt`. [Medical RAG setup details](RAG_DETAILED_GUIDE.md)

### 0.6 Start AI Smart Scheduling on port 8002

In a terminal named **Scheduler**, start from the root so Python can import `scheduler_api.py`. The scheduler reads the private root file `.env.scheduler`.

```powershell
Set-Location 'C:\Graduation Project\med'
.\.venv-scheduler\Scripts\python.exe -m uvicorn scheduler_api:app --host 127.0.0.1 --port 8002
```

Before generating a schedule from the main database, reconcile the existing backend settings with the authorized scheduler setup:

1. Keep `SCHEDULER_BASE_URL=http://127.0.0.1:8002` in `Backend/.env`.
2. Set the same private `SCHEDULER_API_KEY` in `Backend/.env` and `.env.scheduler`. At review time the saved values differed. Use the approved shared key for this local service and keep the separate `GROQ_API_KEY` in `.env.scheduler`.
3. Both `SCHEDULER_ENABLED` and `SCHEDULER_ALLOW_REAL_PATIENTS` were `false` in the saved backend file at review time. For an authorized live scheduling walkthrough on this database, set both to `true`. These settings permit appointment reasons or symptom notes to reach the configured model through AI scheduling or booking triage.
4. Restart Python and Express after changing the shared key. Restart Express after changing the flags. Open **Appointments → Pending Requests → AI Smart Scheduling** as reception and check the request scope before generating.

The health endpoint confirms the process is listening. A live run also requires valid service authentication and a working Groq credential. If the scheduler environment needs rebuilding, create `.venv-scheduler` in the root and install `scheduler_requirements.txt` with that interpreter. [Scheduler setup details](SCHEDULER_AGENT_GUIDE.md#14-running-the-standalone-api)

### 0.7 Start the Agent 1 worker only after the main provider is configured

The normal local backend does not start a report worker itself. At review time the main `Backend/.env` did not specify a normal report provider URL or enable report dispatch. Leave Agent 1 marked **Blocked** until the approved main-app provider is configured.

For the normal worker, use the approved `REPORT_PROVIDER_URL`, its `REPORT_PROVIDER_TOKEN`, the `REPORT_PROVIDER`, `REPORT_MODEL`, `REPORT_MODEL_VERSION`, and `REPORT_PROMPT_VERSION` values, and a separate shared `AGENT_SERVICE_TOKEN` for Express. Set `AGENT_API_URL=http://127.0.0.1:5000/api/internal/agents/reports` and enable `AGENT_DISPATCH_ENABLED=true` in the configuration loaded by the backend and worker. Keep `MEDORA_COLAB_DEMO` off for these accounts. Restart Express if you changed its settings, then run this in a separate **Report worker** terminal.

```powershell
Set-Location 'C:\Graduation Project\med'
npm --prefix Backend run worker:reports
```

The worker may remain quiet until a doctor approves an eligible transcript. Verify both drafts through the authorized case in section 5. The Quick Tunnel adapter accepts only approved synthetic fixtures in development/test and is a separate path from the main-app provider.

### 0.8 Check and stop the session

In a spare PowerShell terminal, check the services you expect to use.

```powershell
(Invoke-WebRequest http://localhost:3000/login -TimeoutSec 15).StatusCode
Invoke-RestMethod http://127.0.0.1:5000/
Invoke-RestMethod http://127.0.0.1:8000/health
Invoke-RestMethod http://127.0.0.1:8001/health
Invoke-RestMethod http://127.0.0.1:8002/health
```

A health response confirms the service is listening. Confirm the database and accounts from sections 0.1–0.3, and verify extraction, indexing, scheduling or report generation from the appropriate user screen.

| Symptom | First check |
| --- | --- |
| Port 5000 is occupied or the expected account cannot sign in | Identify the process already listening. Confirm the normal backend is running against `medora_db` before trying the main account again. |
| OCR works but Medical AI finds no evidence | Check that the document is indexed, both Python services are available, and the normal backend has started its document worker. |
| Scheduling is disabled or returns a service error | Check both flags, the shared key in both files, and whether Python and Express were restarted with those settings. |
| Agent 1 shows no drafts | Check the normal provider configuration, the worker terminal, consent and the doctor-approved transcript version. |

When you finish, sign out of each browser profile. In VS Code, press **Ctrl+C** for the report worker, web processes and Python services you started for your session. Keep existing services available if another local workflow uses them. The main database retains application changes.

## 1. Start here

1. Open [Medora sign-in](http://localhost:3000/login) after confirming the normal backend is connected to `medora_db`. Use separate browser profiles for your existing patient, receptionist, doctor and admin accounts if you need simultaneous sessions.
2. Start with the read-only steps. Select the existing record authorized for your session. In the doctor workspace, open the designated visit from **Consultations**. The detail route uses the appointment ID.
3. Treat booking, queue actions, uploads, Medical AI questions, transcript approval, report publication and staff administration as writes to the main database. Use the actions agreed for the session. Some actions also send notifications or submit text to a configured provider.
4. Record consent decisions the patient actually gave. If an assigned record, required consent, or service is unavailable, mark that scenario **Blocked**. Use only the accounts and records assigned for cross-account tests.

| Journey | Input for the walkthrough |
| --- | --- |
| Booking and queue | A designated request or authorized new request, the assigned doctor, and the clinic and time window in scope. |
| OCR | An existing document or a file approved for upload, plus the text or metadata the clinician should verify. |
| RAG | An authorized indexed document, an agreed question it answers, and its source passage for comparison. |
| Agent 1 and release | A designated visit, actual consent, the transcript version eligible for approval, and the report version and recipient if publication is in scope. |

## 2. Page directory

Open these paths relative to `http://localhost:3000`. Values in brackets are selected from the relevant list. Use the sidebar or an item’s action to open a detail page.

| Role | Page or entry point | Path |
| --- | --- | --- |
| Visitor | Home and Arabic landing page | `/`, `/ar` |
| Visitor | Sign in, sign up, verify email | `/login`, `/signup`, `/verify-email` |
| Invited user | Activation or administrator-issued password reset link | `/activate` via the supplied link |
| Signed-in user | Role workspace entry point | `/workspace` |
| Patient | Home, appointments, doctor directory | `/patient/dashboard`, `/patient/appointments`, `/patient/my-doctors` |
| Patient | Medical Records and its tabs | `/patient/medical-records`, `?tab=visits`, `?tab=documents`, `?tab=upload`, `?tab=reports`, `?tab=prescriptions`, `?tab=lab-results`, `?tab=imaging` |
| Patient | Prescription or lab entry | `/patient/prescriptions`, `/patient/prescriptions/[id]`, `/patient/lab-results`, `/patient/lab-results/[id]` |
| Patient | Profile and settings | `/patient/profile`, `/patient/settings` |
| Receptionist | Overview, appointment list and appointment detail | `/receptionist/overview`, `/receptionist/appointments`, `/receptionist/appointments/[id]` |
| Receptionist | Patient directory and profile maintenance | `/receptionist/patients`, `/receptionist/patients/[id]`, `/receptionist/patients/[id]/edit` |
| Receptionist | Waiting Queue, profile, settings | `/receptionist/waiting-queue`, `/receptionist/profile`, `/receptionist/settings` |
| Doctor | Workspace → Overview, Appointments, Waiting Queue; Management → My Availability | `/doctor/dashboard`, `/doctor/appointments`, `/doctor/availability`, `/doctor/waiting-queue` |
| Doctor | Clinical → Consultations and visit | `/doctor/consultation`, `/doctor/consultation/[appointmentId]` |
| Doctor | Clinical → My Patients, patient chart and document filter | `/doctor/patients`, `/doctor/patients/[patientId]`, then **Medical Records → Documents** |
| Doctor | Clinical → Medical AI | `/doctor/medical-ai`. The patient chart also has **Ask Medical AI**. |
| Administrator | Overview, Users and Add User | `/admin/dashboard`, `/admin/users`, `/admin/users/new` |
| Administrator | Doctors & Staff, doctor detail, staff detail | `/admin/doctors-staff`, `/admin/doctors-staff/doctors/[id]`, `/admin/doctors-staff/staff/[id]` |
| Administrator | Departments and AI Monitoring | `/admin/departments`, `/admin/ai-monitoring` |

## 3. First visit and appointment handoff

### 3.1 Patient sign-in and profile

1. Sign in at `/login` with the existing patient account. Open **Profile** and confirm the displayed identity matches the assigned account.
2. Open **Home**, **Appointments** and **Medical Records**. Compare the upcoming appointment and known record dates with the expected information for that patient.
3. If a profile edit is in scope, change only the agreed field, save and refresh to check persistence. Sign out and revisit a protected page to confirm that Medora redirects to sign-in.

### 3.2 Patient appointment request

After submitting, open **My Appointments** (`/patient/appointments`) and select **View Details**. The **Scheduling progress** section shows the saved request stage and last meaningful update. For a flexible request the date and time stay unset until the clinic actually confirms the appointment. A requested fixed slot is labeled as requested, and **Add to Calendar** becomes available after confirmation. If an interrupted submission is retried within the same booking page, the same request ID is reused. Start a new booking deliberately only when requesting a separate visit.

The flexible request advances from **Request received** to **Awaiting doctor review**, **Awaiting clinic confirmation**, then **Appointment confirmed**. A rejected, expired or unusable recommendation shows **Another time is being arranged**. A cancelled or rescheduled original request retains its history, with a link to the replacement where available. The visible appointment list refreshes automatically every 30 seconds or when the browser regains focus.

1. To check an existing request, open **Appointments** and compare the doctor, requested time, clinic and status.
2. If submission of a new request is authorized, open **My Doctors**, select the assigned doctor and click **Book Appointment**. Choose the agreed visit type and slot, or the flexible request option if it is in scope. Check the clinic time zone.
3. Select **Continue to Details** and **Continue to Review**. Review the intended request and submit it once with **Confirm Appointment**. Verify the entry in **Appointments** as a request awaiting clinic action.
4. If the slot is unavailable, refresh and note what the app shows. Use a separately designated scenario to test competing requests or duplicates.

### 3.3 Receptionist confirmation and queue

Open **Overview** (`/receptionist/overview`) first. **Requires Attention** links to requests with a selected time, flexible requests, approved/rejected/pending AI proposals, pending patient activation and follow-ups ready to book. The appointment request totals and AI proposal totals describe different stages and can overlap. Select a count to open its filtered work list. Use **Confirmed today · ready for arrival** to find today's confirmed visits. The dashboard refreshes while visible every 30 seconds, on window focus, and after an appointment change. If a refresh fails, the warning and last successful update time identify the saved snapshot.

1. Sign in as the existing receptionist and open **Appointments**. Find the authorized request using the date and status filters. Confirm the patient, clinic and doctor before changing the status.
2. In **Appointment Details**, select **Confirm Appointment** if it is part of the planned workflow. For a flexible request, assign or confirm the agreed slot through the scheduling flow. Verify the resulting status from the patient account.
3. At the agreed arrival, use **Check In** and **Confirm Check In**. Enter the assigned room only when applicable. Select **Move to Waiting** if shown and verify that one row appears for the patient in **Waiting Queue**. The waiting duration is measured from the server's recorded waiting timestamp and updates with the list.
4. As the assigned doctor, select the same visit in **Waiting Queue** or **Consultations** and use **Start Consultation** when authorized. The receptionist should see the same appointment move to in progress.
5. Use cancellation, rescheduling and no-show only on records designated for those outcomes. These actions can change the live schedule and notify the patient.

For a new patient, open **Patients → Register Patient**. Complete the demographic and contact details, review them and submit. On the registration result, select **Book appointment** to continue with the newly created patient already selected. If using **Book Appointment → Register Patient**, select **Continue to booking**. If booking fails due to a taken slot, choose another from the refreshed list. The patient registration remains saved. To resume existing work, search by patient name, doctor name or appointment reference. Search/filter and calendar choices are retained during navigation inside the signed-in reception workspace.

### 3.4 AI Smart Scheduling

1. As reception, open `/receptionist/appointments` → **Pending Requests → AI Smart Scheduling**. Select the authorized doctor, visit type and date range. **Flexible request** means the patient did not choose a time. Requests with a specific date and time follow the front desk's regular confirmation flow.
2. Confirm that all eligible cases in the batch are within scope before selecting **Generate Schedule**. The scheduler can submit eligible appointment reasons or symptom notes to its configured provider. The run is saved before the provider call. You can close the modal, navigate away, or use another authorized receptionist account. Open **AI Scheduling Requests** from the Appointments page, or go directly to `/receptionist/appointments?tab=ai-scheduling`. Use **Saved scheduling runs** to reopen the exact run, including pending or failed work. Use the proposal status filter for **Awaiting doctor review**, **Ready to confirm**, **Needs attention**, **Confirmed**, and **History**.
3. As the assigned doctor, click **Appointments** in the sidebar or open the scheduling review notification. At the top of `/doctor/appointments`, expand **AI Scheduling Reviews**. **Pending** contains currently reviewable recommendations. Select **All** for previous decisions. The list refreshes while visible and on window focus. Review the recommendation and case, then approve or reject the authorized proposal. A doctor decision alone does not book the visit.
4. As reception, open **AI Scheduling Requests → Ready to confirm** from any authorized session, or open the decision notification sent to the original requesting receptionist. Select **Confirm** beside the approved proposal, check the patient, doctor, exact time and clinic timezone in the confirmation dialog, and select **Confirm appointment**. Medora checks the current request version and slot availability. The proposal moves to **Confirmed** and the patient receives the appointment confirmation. No new generation is required after navigation, reload or sign-out.
   - For a rejected, expired or invalidated proposal, open **Needs attention** and select **Generate replacement** when offered. The replacement requires a new doctor's review. A slot conflict may invalidate the proposal. Valid active proposals are reused, and a pending generation is discoverable in the saved runs list. An interrupted run becomes recoverable after its bounded deadline.
   - When a flexible request has no usable proposal, open its appointment details and select **Schedule manually** to pick an available slot. Regular confirmation remains available after a slot has been selected.
   - In the doctor's **Appointments**, **Upcoming** lists future dated entries. A **Requested** badge means the time still awaits confirmation. Select a day on the calendar to see entries for that date.
5. If no new recommendation appears, check **AI Scheduling Requests** for existing work before generating again. Check the selected doctor, available slots and whether there is a new flexible request. If the service is unavailable, the saved queue and manual scheduling remain available. Mark external generation **Blocked** if the provider is unavailable or the batch includes out-of-scope cases.

### 3.5 Patient follow-up tracking

1. On the patient **Dashboard**, find **Follow-up Plan**. A doctor's recommendation and interval are shown separately from available proposed times. A notification about new follow-up slots opens the relevant recommendation.
2. Select the agreed proposed time. The card should show **Selected time** and **Awaiting clinic confirmation**. A selected time does not yet appear as a confirmed appointment.
3. As reception, open **Appointments → Follow-ups → Ready to Book**, inspect the selected proposal and confirm its exact time. If availability has changed, recover through the clinic scheduling workflow.
4. Return to the patient dashboard. The follow-up shows **Booked · View appointment** when the server confirms the booking. Open it and verify the appointment reference and local clinic time.

## 4. OCR and Medical RAG in one visit

### 4.1 Check a document as the patient

1. As the patient, open **Medical Records → Documents** (`/patient/medical-records?tab=documents`). Find the file by title and select **Open** to view the original.
2. To test a new authorized upload, choose **Upload Medical Document**. Select the document type, attach the file and enter its date if known. The form accepts PDF, JPG, PNG and WebP up to **20 MB**. After **Document uploaded** appears, select **View in Medical Records**.
3. The accepted upload opens the exact document in **Documents**. **Waiting to be read** and **Reading document** describe the OCR stage. **Text extracted** is followed by **Preparing for Medical AI**, and **Ready for Medical AI** confirms indexing. The separate doctor-review field describes whether the clinician has reviewed or corrected the extraction. Use **Refresh status** or the offered **Retry** to recover a failed stage. The document itself stays stored. The patient may inspect the original and the available machine-read text, while clinician corrections and review history are restricted to authorized doctors. Ready and action-required notifications link to the exact document.
4. Gemini is the default reader for every patient account in this local academic configuration. Record the patient's external-processing decision in the upload form. Mark external processing **Blocked** if the required consent or approved provider is unavailable.

### 4.2 Verify OCR as the assigned doctor

1. As the assigned doctor, open **Clinical → My Patients** (`/doctor/patients`). Click **View** beside the patient, then **Open Full Profile** in the quick profile. Select **Medical Records → Documents** in the full chart.
2. Under **Patient-uploaded documents**, find the same file title. Select **Review / Correct** to open the comparison panel containing the authorized original and machine-read text, ordered lines, OCR engine and detected information. **Open original** is available as a separate action when needed. **Chart attachments** is a separate section.
3. If extraction is correct, select **Confirm reviewed** after comparing the original. If correction is needed, select **Correct text**, enter the corrected text and reason, optionally confirm type/date, then select **Save as new correction**. Use **Review history** to inspect each revision and its reviewer. The machine extraction and original file are preserved. If another doctor saves first, the stale edit is rejected; refresh and compare the new revision before retrying.
4. The correction is queued for indexing as a new exact review revision. The document shows **Correction awaiting indexing** until the RAG service confirms that revision; Medical AI is temporarily unavailable for that patient during this time. The original and correction history remain accessible. If the index fails, use the doctor's **Retry processing** action when offered. After confirmation, ask a question about the corrected text and verify that outdated evidence is withheld.
5. If **Review / Correct** is unavailable, select **Refresh document status**. If reading or indexing fails, use the offered retry on the same document rather than uploading a duplicate.

### 4.3 Ask Medical AI about authorized evidence

1. Open `/doctor/medical-ai` or choose **Ask Medical AI** in the chart. Confirm the selected patient in the context bar before submitting anything. **Back to patient record** returns to the chart when entering from it. Review evidence readiness, and select a suggested question to fill the composer for editing before sending.
2. In **Evidence source**, select the individual indexed document or indexed consultation report, or leave all indexed sources selected. Optionally restrict **Category**, **From date** and **To date**. Ask the agreed question. Check that evidence stays within the selected scope. Use **Reset filters** for an unrestricted question.
3. Compare the reply with the original file or confirmed correction. Click the numbered citation and inspect the corresponding evidence row. Open the authorized source and confirm that the excerpt supports the claim. A question about a fact absent from the selected source should report insufficient evidence for that fact.
4. If a question without supporting evidence is approved, expect an insufficient-evidence response. For cross-patient checks, use the specific assigned accounts and records, and verify that the other patient's evidence and conversation stay separate. When switching between authorized patients, confirm that unsent question text also clears.
5. If a request fails or its response is interrupted, click **Retry** on the same question. The application uses its saved request identifier and filters and recovers the original answer if it completed. Reopen the conversation from history after refresh. A completed answer should appear once; a pending request may require waiting briefly before retrying. Keep the displayed request ID for troubleshooting.
6. If OCR text is readable but the answer has no source, check the document's indexing state and the patient selection. An extracted file becomes RAG evidence after indexing. If a document correction awaits indexing, use the original and reviewed correction directly; the temporary patient-scoped Medical AI block prevents outdated new answers.

## 5. Doctor consultation, Agent 1 and patient report

### 5.0 Doctor dashboard and workspace

Omar's Doctor Dashboard update introduces a clinical work overview, grouped sidebar navigation and direct links to outstanding decisions. The current application also includes the subsequent scheduling, consultation and OCR improvements. [Doctor Dashboard UX enhancement report](docs/MEDORA_DOCTOR_DASHBOARD_UX_ENHANCEMENT_REPORT.md)

1. Sign in as the assigned doctor and open **Workspace → Overview** (`/doctor/dashboard`). Verify the real profile specialty and today's counters. **Active consultation** appears for ongoing visits, with the patient, visit reason, current stage and **Next** action. Select **Resume Consultation** to reopen the existing visit at its saved stage.
2. Check **Next patient**. A checked-in patient takes priority over a future appointment. **View Patient** opens the chart; **Start Consultation** is available only for an arrived or waiting patient. For a scheduled patient who has yet to arrive, have reception perform check-in first.
3. Open the dashboard counters and **Requires attention** items. Check that **Waiting Patients** opens Waiting Queue, **Pending Reports** opens Consultations → Pending Review, **Follow-ups** opens Appointments → Follow-ups and **Today's Appointments** opens Appointments → Today. Outstanding transcript approvals, patient summary publication, record updates, follow-up decisions and AI scheduling reviews appear when applicable. An absent zero-count task is expected. The dashboard refreshes while visible; a failed refresh should retain the last successful data and offer recovery.
4. In **Workspace → Appointments** (`/doctor/appointments`), try **Today**, **Upcoming**, **In Progress**, **Completed**, **Cancelled** and **Follow-ups**. Apply a search or date filter, open an authorized chart, then return to the list. The working filter and selected date should be restored during the signed-in session. Reception owns check-in, cancellation and rescheduling. AI scheduling decisions are made in **AI Scheduling Reviews** here.
5. Open **Workspace → Waiting Queue** (`/doctor/waiting-queue`). After reception checks in the designated patient and moves the visit to waiting, the doctor should see the patient after the next refresh (normally within 30 seconds while visible). Verify the waiting time uses the actual arrival/waiting timestamp. **Open patient record** opens the chart. **Called** is a local screen state; starting the visit updates the shared appointment to In Progress.
6. Open **Clinical → My Patients** (`/doctor/patients`). Search for the assigned patient, open the full chart, and browse **Overview**, **Medical History**, **Medical Records**, **Previous Visits** and **Follow-ups**. Verify the same patient identity follows the chart, and use the chart's Start/Resume or **Ask Medical AI** action when available. Return to My Patients and check that the search and filters are restored. Use the record categories or **Medical Records → Documents** to inspect uploaded evidence.
7. Test the doctor topbar's authorized-patient search and notification bell. Search for the designated patient, open their record, then return. Review an in-scope notification and check that its destination matches the work item and its unread state changes when opened.
8. Open **Management → My Availability** (`/doctor/availability`). Inspect the assigned doctor's weekly hours. On an authorized test change, edit a time window and attempt to close or reload without saving. Expect a discard confirmation. Cancel the navigation to retain the edited form. Save only an authorized availability adjustment; a rejected save should leave the form available with the actual error.

For recovery checks, an empty dashboard or waiting queue is valid when the assigned doctor has no applicable work. Create a designated appointment through reception if the session allows it. The cited UX report records successful browser and backend checks using synthetic fixtures, with live AI and Docker runtime verification deferred in that report. Use the following sections to exercise the current local AI services directly.

### 5.1 Prepare the visit and confirm Agent 1 is available

1. Use a designated visit and the assigned doctor and patient accounts. For a fresh test, have reception book the appointment, select **Check In**, then **Move to Waiting**. As the doctor, open **Overview → Next patient** or **Clinical → Consultations**, confirm the patient and appointment, and select **Start Consultation**. For an existing in-progress visit, use **Resume Consultation** from the dashboard. [Reception handoff](#33-receptionist-confirmation-and-queue)
2. Check that the backend is running and the Agent 1 worker is connected to the approved provider. The local academic walkthrough used the Colab adapter with the repository's synthetic fixtures. For a deployed application, confirm the approved provider and worker for that environment. If generation is unavailable, mark that step **Blocked** and use an existing authorized report to check patient access. [Worker setup](#07-start-the-agent-1-worker-only-after-the-main-provider-is-configured) · [Colab setup](docs/backend-tasks/colab-demo.md)
3. The consultation stepper groups the server-gated steps into **Consultation & Recording**, **Transcript Review**, **Reports & Medical Records**, and **Finish Consultation**. Expand or enter the appropriate phase to find its steps. Keep the doctor and patient sessions in separate browser profiles or private windows. Reuse the sessions during the test. Repeated sign-ins triggered the 15-minute login limit in the live walkthrough.

### 5.2 Choose the transcript path and generate drafts

1. Record the patient's actual decisions separately for **audio recording**, **transcription**, and **AI documentation**. For a manual transcript, leave audio and transcription unchecked, select AI documentation if agreed, then click **Record Consent**. Each scope is recorded independently. [Consent and recording API](docs/backend-tasks/colab-demo.md#doctor-api-demonstration)
2. For **live Whisper** in the Colab demo, open the **Recording** step, select **Use approved fixture**, then **Transcribe uploaded audio**. Alternatively choose the exact repository WAV and select **Upload selected fixture**. The file is kept in private memory for up to 15 minutes; discard it explicitly if abandoning the upload. In **Transcript**, check that Whisper's version starts as a draft. Select **Use approved fictional correction**, then **Save Version**. The short fixture phrase alone can produce incomplete report output. The approved correction provides the fictional visit details and relative follow-up interval. [Live Whisper steps and exact correction](docs/backend-tasks/colab-demo.md#doctor-api-demonstration)
3. For a **manual transcript**, skip recording and use the **Transcript** editor. In Colab mode, select **Use approved fictional transcript** to fill the exact approved manual fixture. Confirm that manual drafting and approval work with audio declined, and that Agent 1 requires separate AI documentation consent. [Manual transcript fixture](Backend/fixtures/agent1-manual-demo.txt)
4. Review the intended version, select **Save Version** if you edited it, then select **Approve Transcript**. Open **Reports** and watch the existing run move through **Waiting**, **Running**, and **Ready**. Use **Generate reports** only when there is an approved transcript, current AI documentation consent, and no run already active. If the run fails or reports incomplete output, record the displayed state and check the worker and provider before retrying.
5. To check recovery, enter an unsaved fictional transcript edit, navigate to another phase or the chart, and confirm that the draft is retained in the same signed-in consultation session. Cancel the browser reload/leave warning when prompted; saved versions survive reload. For pending audio, cancel the leave or Record again confirmation to keep the temporary audio. Failed saves should keep the editable content and display the server reason. On a failed generation, check that retry becomes available when eligible.
6. Expect two private drafts linked to the approved transcript version. **Report 1** is the patient-friendly summary, **Report 2** is the structured clinical profile, and **Report 3** is reserved. Agent 1 generation leaves the drafts awaiting doctor review.

### 5.3 Review and publish the exact Report 1 version

1. As the patient, open **Medical Records → Reports** before the release and check that the new summary is absent. Keep this session available for the post-release check.
2. As the doctor, open **Reports → Report 1 → Review**. Compare the draft with the approved transcript. Verify names, claims, medications, dates and follow-up wording. In the live Cairo test, Report 1 supplied a calendar date for a follow-up described only as “in two weeks,” and Report 2 showed December 16 for a December 17 consultation. Use the clinic-local visit date when verifying the draft. Keep relative follow-up wording when the transcript gives only an interval.
3. If a report review or publication fails, verify that the dialog remains open with the server error and permits an eligible retry. If a draft contains unsupported information, record a rejection. Open **Edit as new version**, correct the headings and bodies, then select **Save new version**. Review the saved version alongside its exact approved transcript. The version selector preserves and exposes older versions. Report 2 supports the agreed clinical fields in its own editor. [Report revision format](docs/backend-tasks/09-report-contracts.md)
4. Select **Approve Report** for the reviewed version, then verify that it is still absent from the patient account. Reopen the approved Report 1 and select **Publish to Patient**. Confirm the version and recipient before selecting the final publish button. Expect one in-app report notification for the successful release. A repeated publication request should be rejected. [Report release rules](docs/backend-tasks/11-report-release.md)

### 5.4 Verify patient delivery, completion and withdrawal

1. As the patient, open **Medical Records → Reports → View Report**. Verify the released sections and use **Download** to compare the text export. If another release is outside the test scope, use this read-only check on an existing authorized summary.
2. Open the report notification from the patient **Dashboard** or the notification bell while already on **Medical Records**. Both lead to the linked authorized report and mark the notification read. **Related Visit** opens the completed consultation when it is available to that patient. If the report has been withdrawn, the link shows an unavailable-record message. The **Download** action retrieves the currently released version from the server before creating the text file.
3. Check that **Report 2** is absent from the patient's list and that its direct link shows the unavailable-record message. As the doctor, use **Complete Consultation** when appropriate and verify the linked appointment reaches **Completed**. Reopen the patient report after completion to confirm continued access.
4. Exercise withdrawal on a separate authorized test report. Open the published Report 1, select **Withdraw release**, enter a reason, select **Confirm withdrawal**, and accept the confirmation. Confirm that the report disappears from the patient list and the direct endpoint returns HTTP 404. To test consent revocation, revoke AI documentation consent and verify that a subsequent generation request is refused. [Withdrawal and audit behavior](docs/backend-tasks/11-report-release.md#patient-delivery-and-withdrawal)

## 6. Additional role walkthroughs

| Role and exercise | What to verify |
| --- | --- |
| Patient · Dashboard and chart | Compare **Home**, **Appointments** and **Medical Records**. Browse authorized visits, reports, prescriptions, labs, imaging and files. An empty section can be correct. |
| Patient · Notifications and settings | Review an existing in-app notification and its destination if in scope. Try Light and Dark mode. Marking a notification read changes its recorded state. |
| Receptionist · Directory and operations | Inspect a designated patient's profile and compare **Overview**, **Appointments** and **Waiting Queue**. New registration, booking changes and profile edits require the relevant operational approval. |
| Doctor · Availability and chart | Compare **My Availability** and **Appointments** for the assigned clinic. Open an authorized chart. Apply time off, record updates or proposal decisions only if agreed. |
| Doctor and receptionist · Follow-up | Inspect an existing recommendation. Identify the recommended timing, suggested slot and confirmed appointment as distinct states. |
| Administrator · Users and workforce | Use the designated existing admin to inspect **Users**, **Doctors & Staff** and role and status filters. Account creation, licence changes, resets, invitations and suspensions are separate administrative actions. |
| Administrator · Departments and AI monitoring | Review the existing directory and AI status information. Check that private chart or transcript content is absent from monitoring. Department edits affect shared data. |

## 7. Access, usability and recovery

| Try | Expected behavior |
| --- | --- |
| Open a protected page after sign-out | Medora asks you to sign in before displaying protected data. |
| Open a role-restricted page with a different assigned account | The second role cannot operate the protected tools. Limit record-level denial checks to the scenario arranged by the operator. |
| Reload a page or return to it from the sidebar | Saved state is consistent. Check the current record before repeating an action that could write or send a notification. |
| Try an empty filter | The screen shows an empty state. |
| Try both themes and a narrow viewport | Text and controls remain readable, focus is visible, and the primary action is still reachable. |
| Encounter a provider failure | Record the displayed error, check the record's state, and ask the operator to verify the configured service before repeating a write or provider call. |

## 8. Missing or conditional features

| Area | What to record |
| --- | --- |
| Production Agent 1 | Confirm provider and worker readiness for the deployed application. Earlier live demonstrations used temporary Colab with exact fictional inputs. Evidence from those runs does not verify this production deployment. |
| Recording and consent | The browser supports actual Whisper transcription of the approved fictional WAV and separate consent choices. Arbitrary microphone recording and transfer remain outside the agreed Colab demonstration scope. |
| Report 3 and report withdrawal | Report 3 is reserved. The doctor can withdraw an authorized released Report 1 through its review panel; verify the patient-facing unavailable state. |
| AI scheduling | Generation requires the deployed feature flags and provider credentials. Obtain the authorized request scope before creating a batch. |
| OCR, RAG and evidence removal | A cited answer requires indexing and a configured provider. Document deletion and RAG withdrawal require a separately approved production exercise. |
| Agent 2 and Agent 3 | Review existing authorized record proposals and follow-up recommendations where available. Fully automated handoffs remain unverified in a complete production workflow. |
| Email and self-service recovery | External verification and activation depend on deployed delivery. Public patient password reset currently displays a future-feature notice. |
| Placeholder navigation and lab orders | Patient Messages and Billing, doctor Profile and Settings, and admin Analytics, Audit Logs and System Settings may be placeholders. A known lab-order provenance issue affects creation. Checking an existing authorized result exercises its view. |

## 9. Record what you experienced

Record **Passed**, **Failed**, **Blocked**, or **Skipped** for each scenario. Mark a case **Blocked** when an account, consent, service or approved record is missing. Mark a case **Failed** when an enabled action behaves differently from the expected result.

| Field | What to write |
| --- | --- |
| Role and page | Role and route, such as Doctor · `/doctor/medical-ai`. |
| Scenario and expected outcome | The action agreed for the session and what should happen. |
| Actual outcome and status | What the browser displayed, the test time and whether the action changed production state. |
| Evidence | A cropped screenshot or redacted error message. Keep credentials, patient identifiers and chart contents out of shared evidence. |
| Follow-up | Who received the report, and which record reference was shared through the approved channel if it was needed. |

See [the workflow map](WORKFLOW_CURRENT_AND_TARGET.md), [project verification history](PROJECT_COMPLETION_STATUS_2026-12-11.md), and [the scheduler guide](SCHEDULER_AGENT_GUIDE.md) for implementation context. The [engineering test guide](MEDORA_FULL_SYSTEM_TESTING_GUIDE.md) uses disposable databases. Keep its scripts and fixtures separate from the production walkthrough.
