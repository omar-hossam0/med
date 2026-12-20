# Medora user testing guide for this localhost

Updated 14 December 2026 · Main Medora application, local PostgreSQL `medora_db`, existing user accounts

Run the main Medora code from `C:\Graduation Project\med` and sign in with the accounts already stored in `medora_db`. The local browser URL is [http://localhost:3000/login](http://localhost:3000/login). Use the existing records authorized for your walkthrough. Changes made in this session are saved to the main database.

- [Start the local services in VS Code](#0-run-medora-on-this-localhost-from-vs-code)
- [Confirm your accounts and scope](#1-start-here)
- [Find pages by role](#2-page-directory)
- [Test booking and scheduling](#3-first-visit-and-appointment-handoff)
- [Test OCR and Medical RAG](#4-ocr-and-medical-rag-in-one-visit)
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

The expected output on this machine is `PostgreSQL connection successful. Database: medora_db`. The main `Backend/.env` uses `DB_HOST=127.0.0.1`, `DB_PORT=5432`, and `DB_NAME=medora_db`. Keep its existing database username and password. Check the correct target before using the application to change records. Database creation, migrations, seeding, admin bootstrap, and resets are outside this startup walkthrough.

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

For the local academic demonstration, `Backend/.env` uses `OCR_PATIENT_ENGINE=gemini` and lists only the Test 3 account in `OCR_GEMINI_DEMO_PATIENT_IDS`. Use synthetic documents. Select the file first, then acknowledge the Gemini transfer on the upload form. `GEMINI_API_KEY` belongs in the ignored `Medora-ocr-service/.env` file. Other patient accounts use local Tesseract with Arabic and English. To restore local OCR for all accounts, set `OCR_PATIENT_ENGINE=tesseract`, clear `OCR_GEMINI_DEMO_PATIENT_IDS` and restart the backend.

`Backend/.env` points to `http://127.0.0.1:8001`. Its `OCR_SERVICE_API_KEY` must equal `CAREOS_API_KEY` in `Medora-ocr-service/.env`. If that virtual environment needs rebuilding, use `python -m venv .venv` from the OCR folder and install `requirements.txt` with its interpreter. [OCR setup details](MEDORA_OCR_MANUAL_TESTING_GUIDE.md)

### 0.5 Start Medical RAG on port 8000

In a terminal named **RAG**, start the existing service from its own folder so its relative SQLite path resolves correctly.

```powershell
Set-Location 'C:\Graduation Project\med\midecalRag'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Local RAG is already configured with Qdrant Cloud, OpenRouter, and a Gemini fallback. Use the existing settings in `midecalRag/.env`. The shared `RAG_API_KEY` must match in that file and `Backend/.env`; Express points to `http://127.0.0.1:8000`. Wait for embedding and collection readiness and `Application startup complete`. A first startup can take longer while the embedding models download. If the virtual environment is missing, create `.venv` in this folder and install its `requirements.txt`. [Medical RAG setup details](RAG_DETAILED_GUIDE.md)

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
2. Start with the read-only steps. Select the existing record authorized for your session. In the doctor workspace, open the designated visit from **Consultation Workspace**. The detail route uses the appointment ID.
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
| Doctor | Overview, My Schedule, Availability, Waiting Queue | `/doctor/dashboard`, `/doctor/appointments`, `/doctor/availability`, `/doctor/waiting-queue` |
| Doctor | Consultation Workspace and visit | `/doctor/consultation`, `/doctor/consultation/[appointmentId]` |
| Doctor | Patients, patient chart and Documents tab | `/doctor/patients`, `/doctor/patients/[patientId]`, then **Documents** |
| Doctor | Medical AI Assistant | `/doctor/medical-ai`. The patient chart also has **Ask Medical AI**. |
| Administrator | Overview, Users and Add User | `/admin/dashboard`, `/admin/users`, `/admin/users/new` |
| Administrator | Doctors & Staff, doctor detail, staff detail | `/admin/doctors-staff`, `/admin/doctors-staff/doctors/[id]`, `/admin/doctors-staff/staff/[id]` |
| Administrator | Departments and AI Monitoring | `/admin/departments`, `/admin/ai-monitoring` |

## 3. First visit and appointment handoff

### 3.1 Patient sign-in and profile

1. Sign in at `/login` with the existing patient account. Open **Profile** and confirm the displayed identity matches the assigned account.
2. Open **Home**, **Appointments** and **Medical Records**. Compare the upcoming appointment and known record dates with the expected information for that patient.
3. If a profile edit is in scope, change only the agreed field, save and refresh to check persistence. Sign out and revisit a protected page to confirm that Medora redirects to sign-in.

### 3.2 Patient appointment request

1. To check an existing request, open **Appointments** and compare the doctor, requested time, clinic and status.
2. If submission of a new request is authorized, open **My Doctors**, select the assigned doctor and click **Book Appointment**. Choose the agreed visit type and slot, or the flexible request option if it is in scope. Check the clinic time zone.
3. Select **Continue to Details** and **Continue to Review**. Review the intended request and submit it once with **Confirm Appointment**. Verify the entry in **Appointments** as a request awaiting clinic action.
4. If the slot is unavailable, refresh and note what the app shows. Use a separately designated scenario to test competing requests or duplicates.

### 3.3 Receptionist confirmation and queue

1. Sign in as the existing receptionist and open **Appointments**. Find the authorized request using the date and status filters. Confirm the patient, clinic and doctor before changing the status.
2. In **Appointment Details**, select **Confirm Appointment** if it is part of the planned workflow. For a flexible request, assign or confirm the agreed slot through the scheduling flow. Verify the resulting status from the patient account.
3. At the agreed arrival, use **Check In** and **Confirm Check In**. Enter the assigned room only when applicable. Select **Move to Waiting** if shown and verify that one row appears for the patient in **Waiting Queue**.
4. As the assigned doctor, select the same visit in **Waiting Queue** or **Consultation Workspace** and use **Start Consultation** when authorized. The receptionist should see the same appointment move to in progress.
5. Use cancellation, rescheduling and no-show only on records designated for those outcomes. These actions can change the live schedule and notify the patient.

### 3.4 AI Smart Scheduling

1. As reception, open `/receptionist/appointments` → **Pending Requests → AI Smart Scheduling**. Select the authorized doctor, visit type and date range. **Flexible request** means the patient did not choose a time. Requests with a specific date and time follow the front desk's regular confirmation flow.
2. Confirm that all eligible cases in the batch are within scope before selecting **Generate Schedule**. The scheduler can submit eligible appointment reasons or symptom notes to its configured provider. Keep this receptionist tab open and use a separate browser profile or private window for the doctor account.
3. As the doctor selected by reception, click **My Schedule** in the left sidebar. At the top of `/doctor/appointments`, above the schedule, click the collapsed **AI Scheduling Reviews** panel to expand it. **Pending** shows reviews that still need a decision. Select **All** to include reviews that already have a decision. If the doctor page was already open when reception generated the schedule, refresh it. Review the recommendation and its source information, then record the authorized clinical decision.
4. Return to the original receptionist panel and click the **Refresh** button inside **AI Smart Scheduling** to reload the same run. **Generate Schedule** creates new proposals that need their own approvals, even if the suggested times match the previous run. After the doctor approves the agreed proposal, click its **Confirm** button. Medora rechecks slot availability before booking. Check the resulting slot from the patient account.
   - In the doctor's **My Schedule**, **Upcoming** lists future dated entries. A **Requested** badge means the time still awaits confirmation. Select a day on the calendar to see entries for that date.
5. If no recommendation appears, check the selected doctor, open slots and whether the request is flexible and still pending. Mark generation **Blocked** if the service is unavailable or the batch includes out-of-scope cases.

## 4. OCR and Medical RAG in one visit

### 4.1 Check a document as the patient

1. As the patient, open **Medical Records → Documents** (`/patient/medical-records?tab=documents`). Find the file by title and select **Open** to view the original.
2. To test a new authorized upload, choose **Upload Medical Document**. Select the document type, attach the file and enter its date if known. The form accepts PDF, JPG, PNG and WebP up to **20 MB**. After **Document uploaded** appears, select **View in Medical Records**.
3. Check the live status beside the file in **Documents**. **Processing document** means OCR is queued or running. **Document read** means extraction succeeded. **Preparing document** means indexing is in progress. **Ready** means indexing finished. Use **Retry** on that row if it is offered and you are authorized to retry. The patient can see the file and its status. The extracted text is available to authorized clinicians.
4. If the configured OCR engine requires consent for external transfer, record the patient's decision in the upload form. Mark external processing **Blocked** if the required consent or approved provider is unavailable.

### 4.2 Verify OCR as the assigned doctor

1. As the assigned doctor, open **Patients** (`/doctor/patients`). Click **View** beside the patient, then **Open Full Profile** in the quick profile. Select the **Documents** tab in the full chart.
2. Under **Patient-uploaded documents**, find the same file title. Select **Open** for the original and **Read text** for the OCR result. Compare the text, dates and detected type against the original. **Chart attachments** is a separate section.
3. If **Read text** is unavailable, check the file's status and reload the chart after processing finishes. If processing failed, record the displayed status. The patient can select **Retry** in their Documents list when it is offered and authorized.

### 4.3 Ask Medical AI about authorized evidence

1. Open `/doctor/medical-ai` or choose **Ask Medical AI** in the chart. Confirm the selected patient before submitting anything.
2. Ask the agreed question about the indexed document. The application sends the question through the deployed RAG service and stores it in the patient context, so use only the detail the check requires.
3. Compare the reply to the original file. Inspect the citation and open its linked evidence when available and authorized. Note whether the citation supports the claim.
4. If a question without supporting evidence is approved, expect an insufficient-evidence response. For cross-patient checks, use the specific assigned accounts and records, and verify that the other patient's evidence and conversation stay separate.
5. If OCR text is readable but the answer has no source, check the document's indexing state and the patient selection. An extracted file becomes RAG evidence after indexing.

## 5. Doctor consultation, Agent 1 and patient report

### 5.1 Prepare the visit and confirm Agent 1 is available

1. Use a designated visit and the assigned doctor and patient accounts. For a fresh test, have reception book the appointment, select **Check In**, then **Move to Waiting**. As the doctor, open **Consultation Workspace**, confirm the patient and appointment, and select **Start Consultation**. [Reception handoff](#33-receptionist-confirmation-and-queue)
2. Check that the backend is running and the Agent 1 worker is connected to the approved provider. The local academic walkthrough used the Colab adapter with the repository's synthetic fixtures. For a deployed application, confirm the approved provider and worker for that environment. If generation is unavailable, mark that step **Blocked** and use an existing authorized report to check patient access. [Worker setup](#07-start-the-agent-1-worker-only-after-the-main-provider-is-configured) · [Colab setup](docs/backend-tasks/colab-demo.md)
3. Keep the doctor and patient sessions in separate browser profiles or private windows. Reuse the sessions during the test. Repeated sign-ins triggered the 15-minute login limit in the live walkthrough.

### 5.2 Choose the transcript path and generate drafts

1. Record the patient's actual decisions separately for **audio recording**, **transcription**, and **AI documentation**. If the browser requires the audio checkbox for a positive consent and the patient only agreed to AI documentation, record that decision through the authenticated consultation API. [Consent and recording API](docs/backend-tasks/colab-demo.md#doctor-api-demonstration)
2. For **live Whisper** in the Colab demo, have the assigned doctor or authorized operator register, upload and transcribe the pinned synthetic WAV through the backend. The browser microphone screen can simulate transcription. In **Transcript**, check that Whisper's version starts as a draft. Use the documented fictional correction as a new version for the report test. [Live Whisper steps and exact correction](docs/backend-tasks/colab-demo.md#doctor-api-demonstration)
3. For a **manual transcript**, skip recording and use the **Transcript** editor. In Colab mode, use the exact fictional manual transcript fixture. Confirm that manual drafting and approval work with audio declined, and that Agent 1 requires separate AI documentation consent. [Manual transcript fixture](Backend/fixtures/agent1-manual-demo.txt)
4. Review the intended version, select **Save Version** if you edited it, then select **Approve Transcript**. Open **Reports** and watch the existing run move through **Waiting**, **Running**, and **Ready**. Use **Generate reports** only when there is an approved transcript, current AI documentation consent, and no run already active. If the run fails or reports incomplete output, record the displayed state and check the worker and provider before retrying.
5. Expect two private drafts linked to the approved transcript version. **Report 1** is the patient-friendly summary, **Report 2** is the structured clinical profile, and **Report 3** is reserved. Agent 1 generation leaves the drafts awaiting doctor review.

### 5.3 Review and publish the exact Report 1 version

1. As the patient, open **Medical Records → Reports** before the release and check that the new summary is absent. Keep this session available for the post-release check.
2. As the doctor, open **Reports → Report 1 → Review**. Compare the draft with the approved transcript. Verify names, claims, medications, dates and follow-up wording. In the live Cairo test, Report 1 supplied a calendar date for a follow-up described only as “in two weeks,” and Report 2 showed December 16 for a December 17 consultation. Use the clinic-local visit date when verifying the draft. Keep relative follow-up wording when the transcript gives only an interval.
3. If a draft contains unsupported information, record a rejection. The browser has no structured report editor. Have the authorized reviewer create a corrected Report 1 version through `POST /api/doctor/reports/:id/versions`, using structured sections and the approved transcript version as its source. Reopen **Review** and compare the corrected version with the transcript. [Report revision format](docs/backend-tasks/09-report-contracts.md)
4. Select **Approve Report** for the reviewed version, then verify that it is still absent from the patient account. Reopen the approved Report 1 and select **Publish to Patient**. Confirm the version and recipient before selecting the final publish button. Expect one in-app report notification for the successful release. A repeated publication request should be rejected. [Report release rules](docs/backend-tasks/11-report-release.md)

### 5.4 Verify patient delivery, completion and withdrawal

1. As the patient, open **Medical Records → Reports → View Report**. Verify the released sections and use **Download** to compare the text export. If another release is outside the test scope, use this read-only check on an existing authorized summary.
2. Open the report notification from the patient **Dashboard**. In the live test it opened the correct report and marked the notification read. From **Medical Records**, the notification changed the URL while leaving the list on screen. Use **View Report** there. The **Related Visit** button was missing for the live report even though the API returned its consultation ID. Open the visit separately from **Medical Records → Visits** once it is available there.
3. Check that **Report 2** is absent from the patient's list and that its direct link shows the unavailable-record message. As the doctor, use **Complete Consultation** when appropriate and verify the linked appointment reaches **Completed**. Reopen the patient report after completion to confirm continued access.
4. Exercise withdrawal on a separate authorized test report. The browser has no withdrawal control. Have the assigned doctor or authorized operator use `POST /api/doctor/reports/:id/withdraw`. Confirm that the report disappears from the patient list and the direct endpoint returns HTTP 404. To test consent revocation, revoke AI documentation consent and verify that a subsequent generation request is refused. [Withdrawal and audit behavior](docs/backend-tasks/11-report-release.md#patient-delivery-and-withdrawal)

## 6. Additional role walkthroughs

| Role and exercise | What to verify |
| --- | --- |
| Patient · Dashboard and chart | Compare **Home**, **Appointments** and **Medical Records**. Browse authorized visits, reports, prescriptions, labs, imaging and files. An empty section can be correct. |
| Patient · Notifications and settings | Review an existing in-app notification and its destination if in scope. Try Light and Dark mode. Marking a notification read changes its recorded state. |
| Receptionist · Directory and operations | Inspect a designated patient's profile and compare **Overview**, **Appointments** and **Waiting Queue**. New registration, booking changes and profile edits require the relevant operational approval. |
| Doctor · Availability and chart | Compare **Availability** and **My Schedule** for the assigned clinic. Open an authorized chart. Apply time off, record updates or proposal decisions only if agreed. |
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
| Recording and consent | Browser transcription can be simulated. The consent screen can require the audio checkbox to save a positive decision. Report either issue if it blocks the patient's actual choices. |
| Report 3 and report withdrawal | Report 3 is reserved. Report 1 withdrawal is available through the backend, with no withdrawal control in the inspected doctor browser flow. |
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
