# CareOS Medical OCR Service

خدمة قراءة المستندات الطبية (**OCR Service**) المطابقة بالكامل لعقد التكامل مع نظام الذاكرة الطبية (**CareOS Medical RAG**)، مع واجهة أمامية بسيطة لتجربة الموديل ومبدأ **Human-in-the-Loop** مباشرة من المتصفح.

## المزايا المطابقة لعقد CareOS

- **مخرجات `OcrOutput` مطابقة بالاسم والنوع بالظبط:**
  - `raw_text` (`string` إجباري): من 1 إلى `100,000` حرف، ويرفض النص الفارغ بـ `400 empty_text` والنص الأكبر من الحد بـ `413 text_too_large`.
  - `lines` (`list[str]`): مصفوفة السطور بالترتيب للحفاظ على شكل الجداول والروشتات.
  - `detected_doc_type` (`string | null`): تصنيف تلقائي (عربي وإنجليزي) إلى `lab_result` أو `prescription` أو `radiology` أو `medical_report` أو `null`.
  - `extracted_date` (`string | null`): استخراج التاريخ من داخل المستند (يدعم الأرقام العربية/الفارسية، صيغة ISO `YYYY-MM-DD`، والصيغة المصرية `dd/mm/yyyy` و`dd-mm-yyyy`) مع تجاهل تاريخ الميلاد قدر الإمكان.
- **دعم كامل للصور وملفات PDF:**
  - ملفات PDF الرقمية تُقرأ مباشرة بـ `pdfplumber` بسرعة عالية وبترتيب السطور.
  - الصور وملفات PDF الممسوحة ضوئياً تُعالج بـ OpenCV (تحسين التباين وتقليل الضوضاء والتكبير) ثم تُقرأ بـ **Tesseract OCR** محلياً أو **Gemini Vision** (اختياري بدقة عالية جداً للروشتات العربية وخط اليد).
- **محاكي ومُختبِر مدمج لعقد `POST /rag/ingest`:** يتحقق من `X-API-Key` (`401 unauthorized`)، `patient_id`، `document_id`، `user_selected_type`، `user_selected_date` (`YYYY-MM-DD`)، تجاهل الحقول الزائدة (`extra="ignore"`)، ويرد بـ `202 Accepted` مع `{"document_id": "...", "status": "processing"}`.

## التشغيل السريع (محلياً)

### 1. تثبيت Tesseract OCR (للمحرك المحلي)
- **Ubuntu / Debian:**
  ```bash
  sudo apt-get update && sudo apt-get install -y tesseract-ocr tesseract-ocr-ara tesseract-ocr-eng
  ```
- **macOS (Homebrew):**
  ```bash
  brew install tesseract tesseract-lang
  ```
- **Windows:** ثبّت Tesseract من UB-Mannheim مع اختيار حزمة اللغة العربية (`ara`) أثناء التثبيت.

### 2. تثبيت مكتبات Python وتشغيل الخادم
```bash
python -m venv .venv
source .venv/bin/activate   # على Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
python run.py
```

### 3. فتح الواجهة الأمامية
افتح المتصفح على:
- **واجهة التجربة:** `http://localhost:8000`
- **توثيق Swagger للـ API:** `http://localhost:8000/docs`

### 4. (اختياري) تفعيل Gemini Vision لدقة عالية مع خط اليد والروشتات العربية
أضف مفتاح API في ملف `.env` (يُقرأ تلقائياً عند التشغيل):
```env
OCR_ENGINE=auto
GEMINI_API_KEY=your_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

## دليل الربط للـ Backend (`POST /ocr/extract`)

يرسل الـ Backend الملف المرفوع كـ `multipart/form-data` إلى `POST /ocr/extract`:

```bash
curl -X POST http://localhost:8000/ocr/extract \
  -H "X-API-Key: your_careos_key" \
  -F "file=@prescription.jpg" \
  -F "engine=auto"
```

- **استجابة النجاح (`200 OK`):** كائن `OcrOutput` مطابق للعقد (`raw_text`, `lines`, `detected_doc_type`, `extracted_date`) منظّف من العناوين وأرقام الحجز والضوضاء الإدارية، مع هيدرز اختيارية: `X-OCR-Engine` و`X-OCR-Pages`.
- **استجابات الخطأ (JSON موحّد `{"error": "...", "detail": "..."}`):**
  - `400 empty_text`: لم يُستخرج أي نص مقروء.
  - `400 invalid_request`: ملف غير مدعوم / تالف / محرك غير صالح.
  - `401 unauthorized`: مفتاح `X-API-Key` غير صحيح أو مفقود (عند تفعيل `CAREOS_API_KEY`).
  - `413 text_too_large`: حجم الملف أو طول النص يتجاوز الحد المسموح (`100,000` حرف).

## تشغيل الاختبارات
```bash
python -m pytest -v
```

## التشغيل عبر Docker
```bash
docker build -t careos-ocr-service .
docker run -p 8000:8000 --env-file .env careos-ocr-service
```
