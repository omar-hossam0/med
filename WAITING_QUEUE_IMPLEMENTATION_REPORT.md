# تقرير تنفيذ صفحة Waiting Queue — Medora (CareOS)

## 1. فهم المشروع من تقرير التخرج

المشروع في التقرير اسمه **CareOS**، وفي الكود الحالي اسمه **Medora**، وهو منصة رعاية صحية مدعومة بالذكاء الاصطناعي، وليست CRM. التقرير يوضح:

- **المستخدمون:** Patient، Doctor، Staff/Receptionist، Administrator.
- **رحلة المريض:** تسجيل/دخول → حجز موعد → حضور الكشف → استلام التقرير المعتمد → متابعة.
- **رحلة الطبيب:** مراجعة جدول اليوم → فتح ملف المريض → إجراء الاستشارة → تسجيل الصوت بموافقة → Transcript مبدئي → مراجعة وتصحيح واعتماد الطبيب → تشغيل Agent 1 → ثلاث تقارير → اعتماد الطبيب → نشر Report 1 للمريض، وإرسال Report 2 إلى Agent 2 لتحديث الملف، وReport 3 حسب التصميم النهائي → Agent 3 للمتابعة والمواعيد.
- **المبدأ الأساسي:** الذكاء الاصطناعي يساعد في التنظيم وإعداد المستندات، لكن القرار والاعتماد النهائي للطبيب. لا تشخيص ولا توصيات علاجية آلية.
- **حدود مهمة:** التوصية ليست حجزًا، والموعد المقترح ليس مؤكدًا، والاختبار المطلوب ليس نتيجة، والـ RAG للاسترجاع فقط مع ذكر المصادر.

### أين تقع Waiting Queue في هذا الـ workflow؟

`Waiting Queue` هي الحلقة بين **استقبال/تسجيل حضور المريض** و**بدء الاستشارة**:

```text
حجز الموعد
   ↓
Reception: تسجيل الحضور / Check-in
   ↓
Waiting Queue  ←  صفحة الطبيب هذه
   ↓
بدء الاستشارة (Consent → Recording → Transcript → Reports → Updates → Follow-up)
```

لذلك الصفحة لا تنشئ مواعيد ولا تسجل حضورًا؛ هي تعرض من تم تسجيل حضوره أو من ينتظر، وترتبهم حسب وقت الموعد، وتتيح للطبيب بدء الاستشارة. تسجيل الحضور وNo-show مسؤولية الاستقبال، والطبيب لا يغيّرهما من هنا.

---

## 2. ما تم تنفيذه

### 2.1 المسار والتنقل

- مسار جديد: `/doctor/waiting-queue`
- عنصر جديد في Sidebar الطبيب باسم **Waiting Queue** بأيقونة `ListOrdered` وبنفس هوية Medora، بعد Patients.
- لم يتم حذف أو إعادة تسمية أي عنصر موجود (Overview / My Schedule / Patients / Consultation Workspace / Medical AI Assistant).
- تم تحديث KPI **Waiting Patients** في Overview لينتقل إلى صفحة الانتظار بدلًا من Consultation Workspace.

### 2.2 رأس الصفحة والملخص

- عنوان الصفحة ووصف مختصر.
- زر **Refresh** يعيد تحميل جدول اليوم من الـ API.
- أربع بطاقات قابلة للنقر تعمل كفلاتر:
  - Waiting (Waiting + Arrived)
  - In Consultation (In Progress)
  - Completed
  - Expected (Upcoming)

### 2.3 جدول الانتظار

- ترتيب واقعي: **In Progress أولًا**، ثم Waiting/Arrived حسب وقت الموعد، ثم Completed.
- رقم الدور يظهر فقط لمن ينتظر.
- لكل صف: الصورة/الأحرف الأولى، الاسم، النوع والعمر، وقت الموعد، مدة الانتظار، سبب الزيارة، الحالة، وأزرار الإجراءات.
- مدة الانتظار محسوبة من **وقت الموعد المجدول** وليس من وقت Check-in (غير متاح في الـ API)، وتتلوّن: أخضر < 15 دقيقة، أصفر 15–29، أحمر ≥ 30.
- فلاتر: All / Waiting / In Progress / Completed / Expected مع عدّاد لكل واحد.
- بحث بالاسم أو سبب الزيارة.
- زر **Call next** ينادي أول مريض منتظر (تنبيه محلي فقط).
- **Start** يبدأ الاستشارة فعليًا عبر `startConsultation` ثم ينتقل إلى Consultation Workspace.
- **Open** يفتح استشارة جارية.
- **Details** يفتح Drawer التفاصيل.
- على الموبايل يتحول الجدول إلى كروت قابلة للاستخدام بدل التمرير الأفقي.

### 2.4 Now Serving وQueue Flow

- بطاقة **Now Serving** تعرض المريض داخل الاستشارة، الموقع، السبب، وزر فتح الاستشارة.
- سطر **Next** يعرض المريض التالي ووقته مع زر Call.
- بطاقة **Queue Flow** تعرض أعداد: Checked in / In consultation / Completed / Expected later.
- ملاحظة صريحة أن النداء مجرد تنبيه محلي، وأن Check-in وNo-show مسؤولية الاستقبال.

### 2.5 Drawer التفاصيل

- بيانات المريض: الاسم، النوع، العمر، الحالة.
- الموعد: الوقت، مدة الانتظار، السبب، الموقع، المدة.
- Queue stage: Checked in → Waiting → In consultation → Completed مع تمييز المرحلة الحالية.
- الأمراض المسجلة والحساسية عند توفرها.
- أزرار: Patient record، Call patient، Start/Open consultation.
- ملاحظة أن الصفحة لا تغيّر حالات الحضور أو الغياب.

### 2.6 الحالات

- **Loading:** Skeleton للبطاقات والجدول.
- **Error:** رسالة واضحة + Retry، بدون كشف تفاصيل داخلية.
- **Empty:** رسائل مختلفة حسب الفلتر أو البحث.
- **Called:** شارة صغيرة على المريض الذي تم نداؤه.
- **Toast** لكل إجراء.

### 2.7 الوضع الليلي والنهاري

- الصفحة تستخدم نفس نظام الثيم الحالي (`data-theme` + semantic tokens) بدون أي ThemeProvider جديد.
- تم التحقق من الوضعين، وتعديل ألوان الـ badges والانتظار في Light Mode لتحقيق تباين AA.
- تم تحسين ألوان `DoctorStatusBadge` المشتركة (Waiting / In Progress / Completed / Cancelled) لصالح كل صفحات الطبيب.

---

## 3. الملفات التي تم إنشاؤها/تعديلها

**جديد**

- `src/app/doctor/waiting-queue/page.tsx` — صفحة المسار.
- `src/components/doctor/waiting-queue/WaitingQueue.tsx` — الصفحة كاملة: الملخص، الفلاتر، الجدول/الكروت، Now Serving، Drawer، الحالات.
- `docs/waiting-queue/*` — لقطات الوضعين والموبايل والحالات.

**معدّل**

- `src/components/doctor/DoctorSidebar.tsx` — إضافة عنصر Waiting Queue.
- `src/components/doctor/overview/DoctorOverview.tsx` — توجيه KPI Waiting Patients إلى الصفحة الجديدة.
- `src/components/doctor/overview/OverviewSections.tsx` — تحسين تباين ألوان Status Badge في Light Mode.

**لم يتم تعديل**

- أي Backend أو Database أو Migration أو API endpoint.
- أي منطق استشارة أو اعتماد تقارير أو صلاحيات.
- لم تُضف بيانات وهمية إلى الصفحة؛ الصفحة تقرأ من `useDoctorWorkspace` الموجود الذي يعتمد على `GET /api/doctor/dashboard`.

---

## 4. القيود والحدود الحقيقية

- لا يوجد Endpoint مخصص لـ Waiting Queue؛ الصفحة تستخدم جدول اليوم الموجود. هذا مقصود لتجنب اختراع API.
- لا يوفر الـ API وقت Check-in، لذلك مدة الانتظار مشتقة من وقت الموعد المجدول ومكتوب ذلك ضمنيًا في الواجهة.
- لا توجد بيانات Triage / Priority / Queue Number رسمية؛ رقم الدور محسوب من ترتيب وقت الموعد.
- Call next و"Called" حالات واجهة محلية فقط، ولا تغيّر حالة الموعد.
- Check-in وNo-show غير متاحين للطبيب (Staff-only في الـ Backend)، ولذلك لا توجد أزرار لهما.
- لا يوجد تحديث لحظي/WebSocket؛ يوجد Refresh يدوي، والبيانات تُحمّل عند فتح الصفحة.
- لا يتم حفظ ترتيب النداء أو أي حالة محلية في قاعدة البيانات.

---

## 5. التحقق

| الفحص | النتيجة |
|---|---|
| Lint | `npx next lint` — لا أخطاء |
| Type check | لا أخطاء في ملفات Waiting Queue. توجد **15 خطأ قديم** في مكوّنات Consultation Workspace (`ReportsStep`, `ReportReviewPanel`, `GenerationStep`, `TranscriptStep`, `RecordingStep`, `RecordUpdatesStep`, `FollowUpStep`) — ليست من هذه المهمة |
| Build | `✓ Compiled successfully` ثم يتوقف عند أول خطأ قديم في `FollowUpStep` (`onPropose`) |
| Responsive | 1920 / 1440 / 1280 / 1024 / 768 / 390 — لا يوجد Horizontal Overflow |
| Contrast | Dark: 0 failures — Light: 0 failures بعد تعديل ألوان الـ badges وأزرار الإجراءات |
| Interactions | الفلاتر، البحث، Call next، Details Drawer، Refresh، KPI navigation — تم اختبارها |
| Data | تم اختبار الصفحة عبر اعتراض `/api/doctor/dashboard` ببيانات مطابقة لعقد الـ API لأن الـ Backend غير مشغّل محليًا |

> ملاحظة: لم يتم تشغيل Backend/PostgreSQL أثناء التحقق، لذلك لم تُختبر الصفحة ضد قاعدة بيانات حقيقية. عند تشغيل الـ API ستقرأ نفس الحقول (`todayAppointments`, `status`, `time`, `location`, `reason`) بدون تغيير كود.

---

## 6. لقطات

- `docs/waiting-queue/light-queue.png`
- `docs/waiting-queue/dark-queue.png`
- `docs/waiting-queue/light-details.png`
- `docs/waiting-queue/dark-details.png`
- `docs/waiting-queue/light-called.png`
- `docs/waiting-queue/light-loading.png`
- `docs/waiting-queue/light-error.png`
- `docs/waiting-queue/dark-390.png`
- `docs/waiting-queue/dark-768.png`
