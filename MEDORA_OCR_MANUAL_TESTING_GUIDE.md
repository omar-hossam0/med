# MEDORA — OCR & Unified Medical Records: Manual Testing Guide

Everything below runs on Windows PowerShell from the repository root (`D:\med`) unless stated.

**Ports**

| Service | Port | Started by |
| --- | --- | --- |
| Next.js | 3000 | `npm run dev` (root) |
| Express | 5000 | `npm run dev` (root) — it starts **both** |
| Medical RAG | 8000 | manual |
| OCR service | 8001 | manual |
| AI Scheduler | 8002 | manual (not needed for this guide) |

`npm run dev` at the root runs `scripts/dev.js`, which launches Express **and** Next together.
Do not start them a second time in separate terminals — you will get port collisions.

---

## 0. One-time setup

```powershell
# Backend dependencies (multer is required by the upload route)
npm --prefix Backend install

# OCR service environment
Copy-Item Medora-ocr-service\.env.example Medora-ocr-service\.env
#   then set CAREOS_API_KEY to a generated secret:
#   python -c "import secrets; print(secrets.token_urlsafe(32))"

# Backend OCR configuration — the key must MATCH the line above
#   Backend\.env
#   OCR_SERVICE_URL=http://127.0.0.1:8001
#   OCR_SERVICE_API_KEY=<same value as CAREOS_API_KEY>
#   OCR_PATIENT_ENGINE=tesseract
```

Apply migrations (adds `patient_documents` / `patient_document_versions`):

```powershell
npm --prefix Backend run db:migrate
npm --prefix Backend run db:validate      # expect [OK], 55 tables
```

---

## 1. Start the OCR service

```powershell
cd Medora-ocr-service
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

First time only:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## 2. Check Tesseract (image / scanned-PDF path)

```powershell
tesseract --version
tesseract --list-langs      # must include: ara  and  eng
```

If `tesseract` is not found, the **digital-PDF path still works** and the service says so itself:
`GET /health` returns `"tesseract_degraded": true` and lists the missing languages. Do not report
Arabic OCR as verified in that state.

## 3. Verify OCR health and auth

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health | ConvertTo-Json

# must be 401
try { Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8001/ocr/extract } catch { $_.Exception.Response.StatusCode.value__ }
```

## 4. Send a synthetic file to the OCR API

```powershell
$key = (Select-String -Path Medora-ocr-service\.env -Pattern '^CAREOS_API_KEY=(.+)$').Matches.Groups[1].Value
$pdf = "C:\path\to\synthetic-lab.pdf"     # any PDF with selectable text
curl.exe -s -X POST http://127.0.0.1:8001/ocr/extract `
  -H "X-API-Key: $key" `
  -F "file=@$pdf;type=application/pdf" | ConvertFrom-Json | Format-List
```

Expect `raw_text`, `lines` (ordered), `detected_doc_type`, `extracted_date` (ISO `YYYY-MM-DD`).
The response headers carry `X-OCR-Engine` and `X-OCR-Pages`.

## 5. Start the Medical RAG service (optional but needed for the RAG leg)

```powershell
cd midecalRag
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Wait for `model_guard_ok` and `Application startup complete`.

## 6. Start Medora

```powershell
cd D:\med
npm run dev
```

Wait for both `http://localhost:3000` and the Express banner on 5000.

## 7. Open the unified workspace

Sign in as a patient → sidebar now shows **one** entry, *Medical Records*. *Prescriptions* and
*Lab Results* are gone from the sidebar.

## 8–12. Upload a document

1. In Medical Records, click **Upload Medical Document**.
2. **Type first** — the file area is disabled until you pick one of:
   Lab Result · Prescription · Radiology Report · Medical Report.
3. Pick a type, then choose a PDF/JPG/PNG (≤ 10 MB).
4. Leave **Document date** blank (it must be blank by default) or set a real date; a future date is
   rejected.
5. Click **Upload Document** → the button shows *Uploading…* and is disabled.
6. Expect the confirmation panel: *"Document uploaded … queued for reading"* with a
   **Processing document** badge. It must **not** say the document is ready.

## 13. Verify database persistence

```powershell
cd Backend
node -e "const p=require('./config/db');p.query(`SELECT d.id,d.user_selected_type,d.user_selected_date,d.status,v.file_size_bytes,v.ocr_engine,(v.ocr_raw_text IS NOT NULL) AS has_text FROM patient_documents d LEFT JOIN patient_document_versions v ON v.id=d.current_version_id ORDER BY d.created_at DESC LIMIT 5`).then(r=>{console.table(r.rows);return p.end()})"
```

## 14. Check the original file

Files live under `Backend\storage\` (provider `local`). The path is server-generated from
(patient, document, version); it is **not** under `public\`.

The original file is served by an authenticated endpoint, and each row has an **Open** action that
uses it:

```
GET /api/patient/documents/<id>/file
GET /api/doctor/documents/<id>/file                         (care access enforced, read audited)
GET /api/doctor/documents/<id>/file?version=<versionId>     (the exact cited version)
```

Verify by clicking **Open**: a PDF or image renders in a new tab. Check the headers:

```powershell
curl.exe -sI -b "medora_session=<token>" http://localhost:5000/api/patient/documents/<id>/file
# Content-Type: application/pdf
# Content-Disposition: inline; filename="....pdf"
# Cache-Control: private, no-store
# X-Content-Type-Options: nosniff
```

A missing object returns **404 `document_file_not_found`**; a checksum mismatch returns
**409 `document_file_corrupt`**. Neither ever returns a fabricated file.

## 15. Open the relevant section

Go to the Documents tab (or Prescriptions / Lab Results tabs). The uploaded document appears with its
real state: *Processing document* → *Document read* → *Preparing document* → *Ready* (or
*Unable to read document* / *Processing incomplete*).

## 16. Review as a doctor

The doctor patient chart is backed by the real chart API, so the document section is live. Open
**Doctor → Patients → <patient> → Documents**:

- **Patient-uploaded documents** lists what the patient uploaded, with its real state and an
  **Open** action per document.
- **Chart attachments** shows documents attached to the clinical record.

A doctor who is not on the patient's care team gets an authorization message, not an empty list.
Uploaded documents are explicitly labelled as *not approved clinical facts*.

## 17. Verify RAG ingestion

After OCR succeeds the worker calls `POST /rag/ingest` and the document moves to `rag_pending`.

The worker then asks the RAG service what actually happened:

```
GET /rag/documents/<doc:document-id>/status?patient_id=<patient>
```

Every poll, documents in `rag_pending` are reconciled:

| RAG answers | Medora becomes |
| --- | --- |
| `processing` | stays `rag_pending` |
| `indexed` (and newer than our request) | **`rag_indexed`** — the UI shows *Ready* |
| `failed` | `rag_failed` with the upstream error code |
| `not_found` | stays pending, then `rag_failed` after the timeout grace |
| unreachable | stays pending; the timeout fallback applies |

A status older than the ingest request is ignored: it belongs to a previous attempt and must not
mark a newer version as indexed.

## 18. Ask a question in Medical AI

Open `/doctor/medical-ai`, select the patient, and ask about a value that exists only in the uploaded
document (e.g. *"what is the latest documented creatinine?"*). Note: while the document sits in
`rag_pending` the RAG index may not contain it yet; an honest "insufficient evidence" answer is a
correct outcome, not a failure of this integration.

## 19. Open the authorised citation

Sources render as an evidence list. A citation whose id is `doc:<document-id>` (the stable logical
document) resolves through `patient_documents`; citations stored before the identity correction used
`doc:<version-id>` and still resolve through `patient_document_versions`:

- same patient, not deleted, index current → **"Open the uploaded document"**, pinned to the
  version that was indexed (`?version=<id>`);
- same patient but the document was re-uploaded and is not `rag_indexed` → `version_ambiguous`, no
  link: the index may still hold the previous version, so opening the current file would silently
  show a different document;
- another patient → `patient_mismatch`, no link;
- deleted by the patient → `revoked`, no link, with an explanation;
- unknown id → `not_found`, no link.

Session-report citations keep their existing behaviour.

## 20. Invalid uploads

| Try | Expected |
| --- | --- |
| Upload with no type selected | File area disabled; submit blocked with a message |
| `.exe` / `.docx` | "Unsupported format…" |
| > 10 MB | "…maximum allowed size is 10 MB" |
| Future document date | "The document date cannot be in the future." |
| Double-click Upload | Second submit is ignored while in flight |

## 21. OCR downtime

Stop the OCR service, then upload. Expected: the upload is **accepted** (file stored, row written),
then the document becomes **Unable to read document** with a retry action. No fabricated OCR text.
Restart OCR and press **Retry**.

## 22. RAG downtime

Stop the RAG service and upload. Expected: OCR still succeeds (*Document read*), then
*Processing incomplete* (`rag_failed`) with a retry action. The original file and extracted text are
preserved.

## 23. Duplicate submission

Click Upload twice quickly: only one document row should appear for that attempt.

## 24. Patient isolation

Sign in as patient B and open Medical Records → B must not see A's documents. Requesting A's document
id directly (`GET /api/patient/documents/<A-id>`) returns **404**.

## 25. Existing prescription and lab-result functionality

`/patient/prescriptions` and `/patient/lab-results` now redirect:

```powershell
curl.exe -s -o NUL -w "%{http_code} %{redirect_url}`n" http://localhost:3000/patient/prescriptions
# 307/308 -> /patient/medical-records?tab=prescriptions
```

Detail pages `/patient/prescriptions/<id>` and `/patient/lab-results/<id>` still render as before.
Inside Medical Records, the Prescriptions and Lab Results tabs must show the same data, charts and
detail views as the old pages.

## 26. Disable OCR safely

Remove `OCR_SERVICE_URL` from `Backend\.env` and restart the backend.

Expected: **Medora starts normally** (this was a bug — the API used to fail to boot). Appointments,
the patient portal and every unrelated route keep working. Uploading returns a clear
*"Document processing is not configured on this server."* message, and nothing is fabricated.

---

## Useful one-off checks

```powershell
# Backend suites
npm --prefix Backend run test:offline
npm --prefix Backend run test:storage
MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test npm --prefix Backend run test:documents

# OCR service suite
cd Medora-ocr-service; .\.venv\Scripts\python.exe -m pytest -q

# Live end-to-end (needs OCR + RAG running, writes only to medora_test)
cd D:\med
$env:MEDORA_RUN_DB_TESTS="1"; $env:MEDORA_TEST_DB_NAME="medora_test"
node Backend/scripts/verify-ocr-integration.js

# Frontend
npx tsc --noEmit
npx next lint --dir src
# A running `next dev` holds .next; build to a separate directory instead:
$env:NEXT_DIST_DIR=".next-build"; npx next build
```
