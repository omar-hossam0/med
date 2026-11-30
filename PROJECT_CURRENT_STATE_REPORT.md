# تقرير الحالة الفعلية لمشروع Medora

**تاريخ المراجعة:** 30 نوفمبر 2026  
**النطاق:** مراجعة ملفات المشروع الحالية، مع تركيز تفصيلي على الـBackend وقاعدة البيانات وواجهات الـAPI.  
**مهم:** هذا التقرير يصف ما وجدته في ملفات الكود والاختبارات والتوثيق. لم أتصل بقاعدة بيانات مطوّر، لذلك لا أؤكد أي migrations مطبقة فعليًا على قاعدة بيانات بعينها.

## الخلاصة التنفيذية

- المشروع ليس واجهة فقط: يوجد Backend فعلي بـExpress وPostgreSQL، مع خدمات أعمال واختبارات، إضافة إلى خدمة RAG مستقلة بـFastAPI وQdrant.
- Backend Medora يحتوي على مصادقة وأدوار وصلاحيات، إدارة حسابات، جداول تشغيلية، مواعيد، استشارات وسجلات سريرية، موافقات الطبيب، تقارير ومتابعات، إشعارات وتدقيق.
- ملفات الترحيل الموجودة حاليًا هي `001` إلى `015`. لكن اختبارات توثيق المخطط وملف DBML وبعض الملخصات لا تعكس كلها آخر migration؛ التفاصيل في قسم «فروق وملاحظات».
- خدمات الـAI الداخلية في Backend تسجل التنفيذ وتتحقق من مدخلاته وموافقاته، لكنها لا تستدعي بنفسها مزود LLM أو خدمة RAG. يمكن للـworker إرسال ناتج النموذج إلى نقاط داخلية محمية.
- خدمة RAG المستقلة تنفذ ingestion واسترجاعًا هجينًا وإجابات بمصادر وملخصًا للطبيب. تكاملها المباشر مع Backend Medora غير ظاهر في الكود الذي تمت مراجعته.
- بعض شاشات الإدارة والطبيب تستخدم API حقيقيًا، بينما ما زالت أجزاء من صفحات المريض، المساعد الطبي وسير عمل الاستشارة تعتمد على بيانات mock. لا توجد واجهة staff متكاملة ظاهرة.
- اختبارات Backend غير المعتمدة على قاعدة بيانات نجحت أثناء هذه المراجعة: **52 اختبارًا، بلا فشل**. لم أشغّل الاختبارات التي تتصل بقاعدة بيانات أو تكتب فيها.

## 1. مكونات المشروع وتقنياته

| الجزء | الموجود حاليًا |
|---|---|
| الواجهة | Next.js 14 App Router، React 18، TypeScript، Tailwind CSS. تطبيق الواجهة في `src/`. |
| API Medora | Node.js/CommonJS وExpress 5 في `Backend/`، مع PostgreSQL عبر `pg`. |
| قاعدة البيانات | PostgreSQL، الاسم المتوقع محليًا `medora_db` ومخطط `public`. |
| RAG الطبي | Python وFastAPI في `midecalRag/`، مع Qdrant وFastEmbed وSQLite لبيان ingestion، ومزودي LLM خارجيين حسب الإعداد. |
| تشغيل الواجهة والـAPI | `npm run dev` يشغّل Next وBackend معًا؛ الواجهة على 3000 والـAPI على 5000. |
| إصدارات الحزم المثبتة في manifests | Next 14.2.15، React 18.3.1، Express 5.3.0، `pg` 8.23.1. هذه إصدارات manifests وليست تحققًا من كل بيئة تشغيل. |

## 2. Backend Medora: البنية

المدخل هو [Backend/server.js](Backend/server.js). يركّب Express الـmiddleware والـrouters ثم معالج الأخطاء. التقسيم الفعلي:

- `routes/`: تعريف المسارات والحراسة الأولية.
- `controllers/`: handlers لطبقة HTTP.
- `services/`: منطق الأعمال واستعلامات SQL والمعاملات.
- `middleware/`: المصادقة وCSRF وتحديد المعدل ومصادقة الخدمات ومعالجة الأخطاء.
- `utils/`: التحقق من المدخلات، serializers، أخطاء HTTP، مساعدات قاعدة البيانات والتحكم.
- `scripts/`: migration، baseline، bootstrap للـAdmin، إدارة بيانات تجريبية والتحقق من DBML.
- `tests/`: اختبارات وحدات وRBAC، واختبارات endpoints وقاعدة البيانات.

اتصال PostgreSQL يمر عبر pool في [Backend/config/db.js](Backend/config/db.js). الإعدادات تقرأ `.env`؛ لا توجد في التقرير أي قيم سرية. يوجد إعداد اختبار DB منفصل مشروط بمتغيرات opt-in، لكن لم تُشغّل اختبارات DB هنا.

### الخدمات الموجودة

تشمل الخدمات الفعلية:

- المصادقة والجلسات، المستخدمين، الدعوات، دليل الأطباء والموظفين والبيانات المرجعية.
- لوحات Admin ومراقبة AI وإدارة الأقسام والخدمات.
- المواعيد والتوافر والإجازات والعلاقات العلاجية.
- ملفات المريض، السجل الطبي، وبيانات الطبيب والموظف.
- الاستشارات والموافقات والتسجيلات الوصفية والنصوص الطبية وإصداراتها.
- مراجعة واعتماد التقارير، مقترحات تحديث السجل، المتابعات ومقترحات مواعيدها.
- الإشعارات والتدقيق والتحقق من صلاحية الوصول إلى السجلات.
- المكتبة المرجعية وعمليات RAG داخل Backend.
- تسجيل workflows للـagents الداخلية.

## 3. المصادقة والحماية والصلاحيات

- تسجيل المريض متاح علنًا. التحقق من الاسم والبريد وكلمة المرور يتم في الخادم، كلمة المرور تُهش باستخدام Argon2id، ويُسند دور المريض من الخادم. إنشاء الحساب والدور وملف المريض يتم داخل transaction.
- الأدوار البشرية الموجودة: `patient`, `admin`, `doctor`, `receptionist`؛ بعض مسارات الموظفين تقبل أيضًا الاسم `staff`. الـAI agents خدمات وليست أدوار مستخدمين.
- الدخول ينشئ جلسة opaque؛ صلاحيتها في الكود 7 أيام، ومخزن قاعدة البيانات يحتفظ ببصمة token. يمكن للمصادقة قراءة cookie أو Bearer token. توجد endpoints لمعرفة الجلسة الحالية والخروج.
- قيد قاعدة البيانات الخاص بحساب Admin الواحد موجود ضمن migration 002.
- تسجيل الدخول وتفعيل الحساب، العمليات الإدارية، القراءات/التعديلات السريرية، RAG، وتشغيل agents عليها rate limit بحدود مختلفة.
- عمليات التعديل المعتمدة على cookie تستخدم CSRF token مقروءًا للواجهة وموقّعًا ومربوطًا بجلسة المستخدم؛ ترفض سياسة CSRF طلبات `Sec-Fetch-Site: cross-site`.
- CORS يسمح بأصل الواجهة المحدد، ويقبل loopback في التطوير فقط؛ لا يسمح بأصول أخرى في production.
- مسارات المرضى والأطباء والموظفين والإدارة محمية بدور، وبعضها يتطلب permission إضافية. خدمات السجل تعيد فحص ملكية السجل/العلاقة العلاجية بدل الاعتماد على بيانات المستخدم المرسلة من العميل.
- `x-service-token` منفصل عن جلسة المستخدم لمسارات agents؛ مقارنة token تتم بوقت ثابت، والمسارات مغلقة بـ503 إذا لم يُضبط السر.
- التدقيق يسجل عمليات مهمة وهوية الفاعل/الخدمة؛ توجد سجلات أمنية لرفض الوصول، وقراءات سجل المريض تُقيّد بعلاقة علاجية نشطة أو سياق مسموح.
- معالج الأخطاء المركزي لا يعيد stack trace أو تفاصيل قاعدة البيانات للعميل، ويرجع رموزًا ثابتة للأخطاء المتعمدة.

**ملاحظة تشغيلية:** هذه خصائص الكود والإعدادات؛ لا تثبت وحدها إعداد الخادم الفعلي أو ضبط أسرار البيئة أو سياسة الاحتفاظ في بيئة الإنتاج.

## 4. واجهات Backend الموجودة

هناك **130 تعريف route** موزعة على routers، إضافة إلى health check والجذر ومساري التحقق المحميين في `server.js`. القائمة أدناه مبنية على تعريفات routers الحالية.

### المصادقة `/api/auth`

- `POST /register`, `POST /login`, `POST /activate`
- `GET /me`, `POST /logout`

### الإدارة الأساسية `/api/admin`

- المستخدمون: `GET /users`, `GET /users/:id`, `POST /users`, `PATCH /users/:id`, `PATCH /users/:id/status`, `POST /users/:id/invitations`
- دليل الأطباء والموظفين: `GET /doctors-staff`, `GET /doctors-staff/:id`, `PATCH /doctors-staff/:id`, `POST /doctors-staff/:id/verification`
- بيانات مرجعية للإدارة: `GET /reference-data`
- توجد صلاحيات منفصلة للعرض والإنشاء والتعديل والتعطيل والدعوات.

### توسعات الإدارة `/api/admin`

- لوحة العمليات: `GET /dashboard`
- مراقبة AI: `GET /ai/reports`, `/ai/summary`, `/ai/daily-series`, `/ai/doctors/ranking`, `/ai/health`, `/ai/activities`, `/ai/reports/:id/events`
- الأقسام والخدمات: `GET /departments`, `POST /departments`, `PATCH /departments/:id`, `PUT /departments/:id/doctors`, `PUT /departments/:id/services`
- هذه لوحة تشغيلية وليست بوابة لقراءة السجلات الطبية. عمليات التغيير محمية بـCSRF ومحددة المعدل.

### المريض `/api/patient`

- الملف الشخصي، الدليل واللوحة: `GET/PATCH /profile`, `GET /doctors`, `GET /doctors/:id`, `GET /departments`, `GET /dashboard`
- التوافر والمواعيد: `GET /availability/slots`, `GET /appointments`, `GET /appointments/:id`, `GET /appointments/:id/timeline`, `POST /appointments`, `POST /appointments/:id/reschedule`, `POST /appointments/:id/cancel`
- السجل: `GET /medical-records`, `GET /medical-records/:type/:id`, `GET /lab-results`, `GET /lab-results/:id`, `GET /prescriptions`, `GET /prescriptions/:id`, `GET /medications`
- التقارير والنصوص: `GET /reports`, `GET /reports/:id`, `GET /transcripts/:id`
- المتابعة: `GET /follow-ups`, `POST /appointment-proposals/:id/select`
- استجابة المواعيد لا تعرض `internal_notes`. طلب المريض ينشئ حالة طلب، وليس حجزًا مؤكدًا مباشرة.

### الطبيب `/api/doctor`

- مساحة العمل: `GET /dashboard`, `GET/PATCH /me`, `GET/POST /availability`, `PATCH /availability/:id`, `POST /time-off`, `DELETE /time-off/:id`
- المواعيد: `GET /appointments`, `POST /appointments/:id/start`, `POST /appointments/:id/complete`
- الاستشارات: `GET /consultations`, `GET /consultations/:id`, `POST /consultations/:id/start`, `POST /consultations/:id/complete`
- الموافقات والتسجيل الوصفي: `POST /consultations/:id/consents`, `POST /consultations/:id/consents/:consentId/revoke`, `POST /consultations/:id/recordings`, `PATCH /consultations/:id/recordings/:recordingId`
- النصوص الطبية: `GET /consultations/:id/transcripts`, `GET /transcripts/:id`, `POST /transcripts`, `POST /transcripts/:id/versions`, `POST /transcript-versions/:id/review`
- التقارير: `GET /consultations/:id/reports`, `GET /reports/:id`, `GET /reports/:id/versions/:versionId`, `POST /reports/:id/versions`, `POST /report-versions/:id/review`, `POST /reports/:id/publish`, `POST /reports/:id/withdraw`
- المريض والسجل: `GET /patients`, `GET /patients/:id/proposals`, `GET /patients/:id/record`, `POST /patients/:id/record-entries`, `GET /proposals/:id`, `POST /proposals/:id/review`, `POST /proposals/:id/apply`
- المتابعة: `GET /patients/:id/follow-ups`, `POST /follow-ups/:id/accept`, `POST /follow-ups/:id/decline`, `POST /follow-ups/:id/proposals`
- اعتماد النصوص والتقارير يتطلب permissions مخصصة. بيانات الطبيب مقيدة بمرضاه/مواعيده المسموح بها.

### الموظف `/api/staff`

- `GET /me`, `/dashboard`, `/patients/:id`, `/appointments`, `/appointments/:id`
- `PATCH /appointments/:id/schedule`, `PATCH /appointments/:id/notes`
- `POST /appointments/:id/confirm`, `/check-in`, `/start`, `/complete`, `/no-show`
- `POST /appointment-proposals/:id/book`
- أغلب المسارات تتطلب دور موظف وصلاحية `appointments.manage`. بدء/إنهاء الموعد يقبل الطبيب أيضًا.

### الإشعارات `/api/notifications`

- `GET /`, `GET /unread-count`, `PATCH /:id/read`
- الوصول مقيد بصاحب الإشعار.

### المرجع وRAG داخل Backend `/api/reference`

- مكتبة المستندات: `GET /documents`, `GET /documents/:id`, `POST /documents`, `POST /versions`
- الاستخراج والمراجعة والفهرسة: `POST /versions/:id/extraction`, `/quality-review`, `/approve`, `/index`; و`GET /versions/:id/chunks`
- الأسئلة: `POST /rag/query`, `GET /rag/queries/:id`, `GET /rag/conversations`, `GET /rag/conversations/:id`
- إدارة المصدر للـAdmin، مراجعة/اعتماد للمستخدمين المخولين، واستخراج/فهرسة برمز خدمة.
- تنفيذ RAG هنا بحث معجمي (`ILIKE` ومطابقة كلمات) على chunks المعتمدة، مع اقتباسات حرفية؛ لا يوجد provider embeddings/vector أو LLM متصل بهذا المسار في Backend.
- يمكن للطبيب إرسال `patient_id` للسؤال؛ عندها يعاد التحقق من صلاحية الوصول، وقد تُضاف أدلة منظمة من الحالات النشطة والأدوية والحساسيات ونتائج التحاليل فقط (لا transcript ولا نصوص التقارير). كل مصدر يظهر كـcitation، وتُحفظ المحادثة ويُسجل الوصول السريري في audit. من دون دليل يرجع `insufficient_evidence`؛ والرد يوضح أنه مقتطفات مسترجعة لا نتيجة سريرية مولدة.

### الخدمات الداخلية `/api/internal/agents`

- `POST /transcription`, `/reports`, `/profile-organization`, `/follow-up-scheduling`, `/extraction`
- رمز خدمة فقط، مع `idempotency_key`، وrate limit. ليست endpoints للمتصفح أو للمستخدم النهائي.

كذلك يوجد `GET /` كـhealth بسيط، و`GET /api/admin/check` و`GET /api/patient/check` كمساري تحقق RBAC.

## 5. سير العمل السريري المنفذ في Backend

1. **الجدولة:** للطبيب فترات توافر وإجازات. مولد الفترات يستثني الإجازات والمواعيد ومقترحات الحجز الفعالة. تضارب الفترات أو version قديم يرجع conflict بدل نجاح شكلي.
2. **طلب الموعد:** يمكن للمريض إنشاء طلب. يؤكد الموظف الموعد؛ وتتحول الحالات التشغيلية عبر مسارات منفصلة. إعادة الجدولة تحفظ الموعد السابق كسجل `rescheduled` وتُنشئ سجلًا جديدًا مرتبطًا به، بدل الكتابة فوق التاريخ.
3. **الاستشارة:** ينشئ Backend consultation عند تأكيد الموظف/حجز proposal. يسجل الموافقة على التسجيل وسحبها، وبيانات recording metadata. لا توجد خدمة تخزين ملفات صوتية في هذا الـBackend.
4. **Transcript:** الإصدارات append-only، لكل إصدار مصدر وبصمة ومراجع وقرار طبيب. التصحيح ينتج إصدارًا جديدًا. فقط إصدار معتمد يمكن إدخاله لمرحلة Agent 1.
5. **التقارير:** يمكن إنشاء ثلاث مسودات. لا تمنح مخرجات AI موافقة طبية. الطبيب يراجع إصدارًا بعينه ويعتمده؛ نشر المريض مقتصر على Report 1 المعتمد. Report 3 لا يملك مسار نشر للمريض.
6. **تحديث السجل:** Agent 2 يقترح تغييرات على حالات/أدوية/حساسيات/تاريخ مرضي/طلبات وفحوصات. الطبيب يراجع المقترح ويطبقه؛ يوجد توثيق للمصدر والبصمات والتعارضات، ولا يُفترض أن سجل الملف الديموغرافي هو السجل الطبي كله.
7. **المتابعة:** توصية المتابعة ومقترحات الفترات خطوات منفصلة عن الحجز المؤكد. المريض يختار المقترح، والموظف يحجزه.
8. **بوابة المريض:** تعرض بيانات مسموحًا بها وتقارير منشورة فقط. بعض الإحصاءات والأنواع غير المدعومة ترجع كقوائم فارغة صريحة، لا بيانات مخترعة.

## 6. قاعدة البيانات وملفات migrations

يوجد 15 ملف migration في `database/migrations/`:

| migration | موضوعها |
|---|---|
| 001 | الهوية، الأدوار والصلاحيات والجلسات |
| 002 | فرض وجود Admin واحد كحد أقصى |
| 003 | ملفات المرضى والأطباء والتخصصات |
| 004 | مواقع العيادات والأقسام وملفات الموظفين |
| 005 | دورة الحساب والدعوات والإشعارات والتدقيق |
| 006 | توحيد التدقيق وإنشاء read views |
| 007 | التوافر والمواعيد والعلاقات العلاجية |
| 008 | الاستشارات والموافقات والتسجيلات والنصوص |
| 009 | التقارير وإصداراتها ومقترحات تحديث السجل |
| 010 | المتابعات ومقترحات المواعيد |
| 011 | الأمراض والأدوية والحساسيات والتاريخ والطلبات والنتائج |
| 012 | مستندات المرجع وإصداراتها وchunks وRAG citations/queries |
| 013 | إصلاح توافق سجل التدقيق append-only مع حذف الحسابات مع إبقاء سجل الأحداث |
| 014 | حقول وإدارة الأقسام وخدماتها وربط الطبيب بالقسم |
| 015 | محادثات RAG المرتبطة بمريض، مصادر citations، وتوسعة `answer_status` |

`001` إلى `015` هي الملفات الموجودة على القرص؛ لا يعني ذلك أنها مطبقة على كل قاعدة محلية. الـrunner يكتشف الملفات، يقارن checksums، يستخدم advisory lock، وينفذ كل migration مع سجلها داخل transaction. أداة baseline تسجل إصدارات محددة فقط بعد فحص بصمة Phase 1 ولا تنفذ SQL.

اختبار المخطط الحالي يحدد مخزونًا متوقعًا من **43 جدولًا** وviewين (`v_appointment_status_timeline`, `v_security_events`). الجداول مجمعة وظيفيًا:

- هوية وصلاحيات: `users`, `roles`, `user_roles`, `permissions`, `role_permissions`, `sessions`.
- ملفات وعمل إداري: `patient_profiles`, `doctor_profiles`, `specialties`, `clinic_locations`, `departments`, `department_services`, `staff_profiles`, `user_invitations`.
- عمليات وتدقيق: `notifications`, `audit_logs`, `schema_migrations`.
- جدولة: `doctor_availability`, `doctor_time_off`, `appointments`, `care_relationships`, `follow_ups`, `appointment_proposals`.
- رعاية سريرية: `consultations`, `consultation_consents`, `consultation_recordings`, `transcripts`, `transcript_versions`, `agent_executions`, `medical_reports`, `report_versions`, `record_update_proposals`.
- سجل طبي: `medical_conditions`, `patient_medications`, `patient_allergies`, `medical_history_entries`, `test_orders`, `test_results`.
- المعرفة المرجعية: `reference_documents`, `reference_document_versions`, `reference_chunks`, `rag_queries`, `rag_citations`.

قيود وفحوصات مهمة في migrations تشمل قيد Admin الواحد، انتقالات الحالات، عدم تعديل الإصدارات المعتمدة، مراجعة الطبيب قبل نشر التقرير أو استخدام transcript/report في workflow لاحق، حفظ provenance، وتسجيل تغييرات الحالة. الاختبار `schema-v2.test.js` يتوقع وجود بعض هذه triggers وviews؛ لم يُنفذ هنا لأنه يتصل بقاعدة بيانات ويجري عمليات اختبار.

## 7. وضع خدمة RAG المستقلة `midecalRag/`

هذه خدمة منفصلة عن Express، وتستخدم FastAPI على المنفذ 8000 حسب إعداد التشغيل. مستنداتها تسجل اكتمال Phases 0–9 واعتمادها بتاريخ 25 نوفمبر 2026؛ Phase 10 (pilot والتحسين المستمر) لم يبدأ حسب ذلك السجل.

### ما تنفذه

- `GET /health` مفتوح لفحص الجاهزية.
- `POST /rag/ingest`: يتحقق من payload النصي المستخرج من OCR أو session report، يحل نوع المستند وتاريخه، يسجل حالة manifest، ثم يضع المعالجة في الخلفية ويرجع 202.
- `POST /rag/ask`: بحث لمريض محدد، استرجاع هجين dense + BM25 عبر Qdrant ودمج النتائج، ثم توليد جواب ومصادر والتحقق من الاستشهادات.
- `POST /rag/patient-summary`: brief للطبيب بأقسام ومصادر، عربي/إنجليزي حسب الإعداد والطلب.
- `/ui` صفحة اختبار static يدوية. الصفحة نفسها غير محمية، لكن طلبات API تتطلب مفتاحًا؛ موثقة كأداة تطوير ولا ينبغي تعريضها للعامة.
- API المحمية تتطلب `X-API-Key`؛ توجد rate limiting وrequest IDs وCORS مغلق افتراضيًا وسجل JSONL مصمم لتجنب كتابة نص السؤال أو الجواب. بيانات manifest تستخدم SQLite، والـvectors في Qdrant.
- FastEmbed ينفذ embeddings محليًا؛ الإعدادات تحدد dense متعدد اللغات وBM25 sparse. النصوص الطويلة تُجزأ ويُزال التكرار ويُمرر سياق محدود للنموذج.
- إعدادات الكود تشير إلى OpenRouter كـprimary وGemini كـfallback في مسارات التوليد/توسيع الاستعلام. يجب توفير المفاتيح والإعدادات اللازمة لتشغيل الخدمة.

### القيود المفتوحة الموثقة

- يوجد قرار خصوصية مفتوح: النص السريري يصل إلى LLM خارجي، وآلية إزالة التعريف لا تزيل أسماء الأشخاص.
- `RELEVANCE_FLOOR` يساوي 0، لأن الضبط المسجل لم يجد حدًا يحافظ على الاستدعاء دون إخفاء أدلة مهمة.
- صحة الامتناع عند غياب المعلومة (`not_found_correctness`) مسجلة 40%؛ بعض الأدلة غير ذات الصلة قد تصل للنموذج، والاعتماد يبقى على تعليمات prompt.
- مراجعة الطبيب لمجموعة التقييم الذهبية، وتجارب ablation، rate limiting متعدد العمليات، وrunbooks التشغيلية بقيت مهام مفتوحة في progress.
- نتائج التقييم الموثقة على 35 حالة synthetic: recall@5 وcitation accuracy وgrounding وsummary success مسجلة 100%، isolation leaks صفر، latency p50 قرابة 264ms وp95 قرابة 1058ms. هذه أرقام موثقة في progress وليست نتائج أعدت تشغيلها في هذه المراجعة.

### حد التكامل بين RAG وBackend

يوجد مسار RAG داخل `/api/reference` في Express، كما يوجد microservice مستقل في `midecalRag/`. البحث في كود Backend لم يُظهر client HTTP يستدعي خدمة FastAPI مباشرة. كذلك `agentService.js` يسجل التنفيذ ويقبل النصوص/المخرجات التي يرسلها worker؛ لا يشغّل نموذجًا. لذلك لا أعتبر وجود الخدمتين دليلًا على اكتمال تكاملهما معًا.

## 8. ما هو متصل بالواجهة وما زال mock

### واجهات متصلة بالـAPI بحسب الملفات الحالية

- المصادقة وAdmin users وبعض صفحات doctors/staff ودليل الإدارة تستخدم `src/lib/api/admin.ts`.
- Admin dashboard وdepartments وAI monitoring لديها providers تتعامل مع API حقيقي وفق الكود والتوثيق.
- واجهة الطبيب لديها API client في `src/lib/api/doctor.ts`، واستخدامات فعلية في لوحة الطبيب، قائمة المواعيد، دليل المرضى وبعض تفاصيل ملف المريض. لا يعني ذلك أن كل workflow الطبيب موصول؛ مكونات العرض والاستشارة والمتابعة لا تزال تستورد بيانات/أنواع mock في أجزاء منها.

### أجزاء ما زالت غير موصولة بالكامل

- صفحات المريض: dashboard، المواعيد والحجز، الأطباء، السجل الطبي، نتائج التحاليل والوصفات تعتمد على mock في أجزاء من الواجهة رغم وجود endpoints خلفية لهذه الوظائف.
- واجهة Medical AI ما زالت تستخدم `src/lib/medical-ai/mock-data.ts` في اختيار المريض/المحادثات/العرض؛ لا يظهر عميل Frontend موصولًا مباشرة بخدمة RAG المستقلة.
- يوجد placeholder لمساحة `/workspace`، لكن لا توجد واجهة موظف متكاملة رغم وجود staff API.
- بعض مكونات الطبيب تستخدم بيانات mock في عرض تفاصيل المواعيد والاستشارات والمتابعة، حتى مع وجود API حقيقي لبعض اللوحات والقراءات.

## 9. أشياء غير مكتملة أو غير موجودة فعليًا

هذه ليست ادعاءات عن خطط مستقبلية؛ هي الأشياء التي لا يثبتها التنفيذ الحالي أو التي يذكرها كود/توثيق المشروع صراحة:

- لا يوجد مزود LLM متصل مباشرة بخدمات agent في Backend Medora؛ المدخلات قد تأتي من worker خارجي.
- لا يوجد تخزين صوت/رفع ملفات recording داخل Backend؛ الموجود تسجيل metadata ومراجع تخزين.
- لا يوجد نشر للمريض لـReport 3، ووجهته/غرضه لم يُحسما.
- لا يوجد patient document upload أو storage provider في Backend.
- لا توجد جداول/واجهات تشغيلية لـvitals أو patient messages أو imaging. بعض هذه الحقول ترجع `[]` كـempty صريح.
- الوصفات مشتقة في بعض القراءات من `patient_medications`؛ لا توجد منظومة refill أو أوقات إعطاء دواء تثبتها الواجهة/الـschema الحالية.
- لا يوجد vector provider/pgvector داخل Backend؛ RAG الذي يستخدم Qdrant هو خدمة Python مستقلة.
- التقييم السريري، إذن الخصوصية للـLLM الخارجي، والاختبار على نظام حي/قاعدة مطبقة ليست مثبتة بهذا التقرير.

## 10. الاختبارات وما تم التحقق منه في هذه المراجعة

- شُغّل `npm --prefix Backend run test:offline`: **52 passed، 0 failed**، بما فيها RBAC، رفض الوصول غير المصرح، CSRF، validators، serializers، slot generation، service auth ومخزون routes.
- لم تُشغّل اختبارات Backend المعتمدة على PostgreSQL، أو `test:schema`؛ هذه تتطلب قاعدة اختبار صريحة وقد تكتب بيانات اختبار.
- لم تُشغّل اختبارات Python الخاصة بخدمة RAG في هذه المراجعة. أرقام 238 اختبارًا ونتائج التقييم أعلاه من `midecalRag/PROGRESS.md` كما هي مسجلة، وليست تشغيلًا جديدًا.
- لم يُجرَ build للواجهة أو اختبار بصري للـthemes؛ لم يكن نطاق الطلب تعديل واجهة.
- حالة Git عند بدء المراجعة أظهرت تغييرات مسبقة في `src/app/globals.css` و`src/components/auth/LoginPage.tsx` و`src/components/auth/SignUpPage.tsx`. لم أعدل هذه الملفات.

## 11. فروق مهمة بين الكود والتوثيق

1. توجد migration `015_rag_conversations.sql` حاليًا، لكن `Backend/tests/schema-v2.test.js` ما زال يتوقع **14 migration** وإصدارات حتى `014`. بالتالي اختبار المخطط يبدو غير محدث بالنسبة إلى `015`؛ لم أشغله على قاعدة فعلية.
2. `database/medora.dbml` لا يعكس إضافات migration 015 الظاهرة في SQL: أعمدة patient/conversation، مصدر citations، وإمكانية `chunk_id` الفارغ، كما أنه ما زال يعرض `answer_status varchar(20)` بينما migration 015 يوسّعه إلى 32. يلزم توحيد ERD قبل اعتباره مرجعًا حاليًا كاملًا.
3. `README.md` و`BACKEND_IMPLEMENTATION_OVERVIEW.md` يعرضان قائمة migrations تتوقف عند `013`؛ أما المجلد فيحتوي `014` و`015`.
4. توثيق API handoff وقرارات API أحدث من بعض هذه الملفات، لكنه ليس بديلًا عن تحديث migration inventory واختبار schema وDBML.
5. migration file موجود لا يعني أنه مطبق في قاعدة بيانات المستخدم. يلزم قراءة `schema_migrations` من قاعدة الاختبار/التطوير المحددة للتحقق، وهذا لم يتم.

## 12. مصادر المراجعة

- [AGENTS.md](AGENTS.md) تعليمات المشروع وسياسات التصميم.
- [Backend/server.js](Backend/server.js), [Backend/package.json](Backend/package.json), [Backend/config/db.js](Backend/config/db.js).
- [BACKEND_IMPLEMENTATION_OVERVIEW.md](BACKEND_IMPLEMENTATION_OVERVIEW.md), [BACKEND_ENDPOINT_IMPLEMENTATION_GUIDE.md](BACKEND_ENDPOINT_IMPLEMENTATION_GUIDE.md).
- [docs/API_DECISIONS.md](docs/API_DECISIONS.md), [docs/FRONTEND_API_HANDOFF.md](docs/FRONTEND_API_HANDOFF.md).
- [database/migrations/](database/migrations/), [database/medora.dbml](database/medora.dbml), [Backend/tests/schema-v2.test.js](Backend/tests/schema-v2.test.js).
- [Backend/routes/](Backend/routes/), [Backend/services/](Backend/services/), [Backend/tests/](Backend/tests/).
- [midecalRag/README.md](midecalRag/README.md), [midecalRag/PROGRESS.md](midecalRag/PROGRESS.md), [midecalRag/app/api/routes.py](midecalRag/app/api/routes.py).
