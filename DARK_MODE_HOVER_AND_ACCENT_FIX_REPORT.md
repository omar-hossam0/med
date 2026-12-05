# تقرير إصلاح الدارك مود — Medium Sage Green + نص فاتح + Hero الجديد

## 1. القرار النهائي للون

اللون الجديد **Medium Sage Green** مخصص للدارك مود، وليس الأخضر/المينت القديم:

| Token | القيمة |
|---|---|
| `--primary` (Dark) | `#3E7D5C` — Medium Sage/Forest Green |
| `--primary-hover` | `#2F6B4F` — أغمق عند الهوفر |
| `--primary-foreground` | `#F4FFF0` — نص فاتح، **مش أسود** |
| `--primary-dark` (نص/أيقونات) | `#C9E8B8` — Sage فاتح |
| `--primary-light` | `#DDF2CF` |
| `--success` (Dark) | `#9FE3B8` |
| `--accent-success` | `#9FE3B8` |
| `--focus-ring` | `#C9E8B8` |
| `--primary-50/100/200` | `#1B3A2A` / `#234A35` / `#2C5A41` |
| `--teal-grad-bg` | `#14532D → #166534 → #15803D` |

### الفرق عن القديم

- القديم كان `#34D399` / `#5EEAD4` / `#A7F3D0` / `#6EE7B7` — مينت/إميرالد نيون.
- الجديد **Medium Sage** أخضر واضح وهادي، مناسب للخلفية الداكنة.
- لا يوجد أي Hex من الألوان القديمة في كلاسات الدارك مود.

---

## 2. مشكلة النص الأسود على الأزرار

- كان `--primary-foreground` في الدارك مود `#0B2B22` (نص غامق/أسود) فوق أزرار Sage فاتحة.
- تم تغييره إلى **`#F4FFF0`** نص فاتح.
- تم تغيير `--primary` إلى **`#3E7D5C`** غامق بدرجة كافية، فالتباين مع النص الفاتح **4.75:1** (AA).
- الهوفر **`#2F6B4F`** يزيد التباين إلى **6.12:1**.
- كل الأزرار التي كانت `dark:bg-primary` بقت بنص فاتح، وتم فحصها آليًا: **0 زر بنص أسود على خلفية داكنة**.

---

## 3. إصلاح Hero صفحة الدكتور

المشكلة كانت:

- الصورة كانت `object-fill` → تمدد وتشويه.
- الصورة كانت تبدأ من `left-[38%]` → خط رأسي حاد وقطع رأس المريضة.
- ارتفاع الهيرو 266px → قص رأس الدكتور من الأعلى.

الحل:

- الصورة بقت **Full-bleed** على كامل الهيرو.
- `object-cover object-[64%_0%]` بدل `object-fill`.
- Overlay متدرج من اليسار للنص، بدون أي خط قطع.
- Top fade بسيط يدمج حافة الصورة العلوية مع الخلفية.
- ارتفاع الهيرو Desktop بقى **340px** ليتناسب مع نسبة الصورة 749×232.
- Mobile strip كما هو مع `object-cover`.

---

## 4. الباجز اللي اتصلحت

### أ) الهوفر الأبيض

- **35+** كلاس هوفر فاتح كان بدون `dark:hover`، واتضاف له بديل داكن.
- الهوفر الفاتح بقى `dark:hover:bg-surface-hover`.
- الهوفر الوردي/التحذيري بقى Tint داكن مناسب.
- زر **Today** في Receptionist: خلفية `rgb(48,89,76)` + نص Sage.

### ب) الأخضر القديم

- **167 استبدال Hex** في المكونات.
- استبدال كل `dark:text-[#A7F3D0]` و`#5EEAD4` و`#6EE7B7` و`#34D399`.
- تغيير `teal-grad-text` في الـ Landing إلى Sage.
- كروت التقويم في Receptionist بقت خلفيات داكنة ملوّنة بدل الـ Pastel.
- Sparklines والـ Status Badges في Admin/Receptionist بقت Sage.

### ج) Light Mode

- كل التغييرات داخل `[data-theme="dark"]` أو كلاسات `dark:`.
- `--primary-foreground` في Light فضل `#FFFFFF`.
- `--success` في Light فضل `#10B981`.
- Light Mode اتراجع بصريًا وفضل كما هو.

---

## 5. الملفات المعدّلة

**المركزي**

- `src/app/globals.css` — التوكنات، `doctor-hero-overlay`، `doctor-hero-top-fade`، `teal-grad-text`.

**أمثلة من المكونات**

- `src/components/doctor/overview/OverviewSections.tsx` — إعادة بناء الـ Hero.
- `src/components/doctor/waiting-queue/WaitingQueue.tsx`.
- `src/components/doctor/medical-ai/ConversationSidebar.tsx` / `MedicalAIHero.tsx`.
- `src/components/doctor/DoctorSidebar.tsx` / `AdminSidebar.tsx` / `PatientSidebar.tsx`.
- `src/components/receptionist/appointments/AppointmentsModule.tsx`.
- `src/components/receptionist/appointments/ui.tsx` / `BookingWizard.tsx` / `DetailsView.tsx`.
- `src/components/receptionist/patients/ui.tsx` / `RegisterPatientWizard.tsx`.
- `src/components/landing/ContactForm.tsx` / `UserRolesSection.tsx` / `GetStartedLink.tsx`.
- `src/components/auth/LoginPage.tsx` / `SignUpPage.tsx`.
- `src/components/admin/**` و`src/components/patient/**`.

**لم يتم تعديل**

- أي Backend / Database / API.
- أي منطق استشارة أو صلاحيات.
- Layouts أو التنقل.

---

## 6. التحقق

### فحص الألوان والنص

| الصفحات | نص أسود على زر داكن | Hex قديم |
|---|---:|---:|
| Doctor (4 صفحات) | 0 | 0 |
| Receptionist (3 صفحات) | 0 | 0 |
| Patient (6 صفحات) | 0 | 0 |
| Admin (5 صفحات) | 0 | 0 |
| Landing / Login | 0 | 0 |

### التباين (WCAG AA)

| الصفحة | Failures |
|---|---:|
| Doctor Dashboard | 0 |
| Doctor Schedule | 0 |
| Waiting Queue | 0 |
| Medical AI | 0 |
| Receptionist Appointments | 0 |
| Patient Dashboard | 0 |
| Landing | 0 |

### الاستجابة

- 1440 / 1024 / 768 / 390 — لا يوجد Horizontal Overflow.

### الفحوصات البرمجية

| Check | Result |
|---|---|
| `npx next lint` | ✅ No ESLint warnings or errors |
| `npx tsc --noEmit` | 15 خطأ **قديم** في Consultation Workspace — ليست من هذه المهمة |
| `npx next build` | `✓ Compiled successfully` ثم يتوقف على أول خطأ قديم (`onPropose`) |

---

## 7. لقطات

- `docs/dark-fix/hero-dark.png` و`hero-light.png` — الـ Hero الجديد.
- `docs/dark-fix/dark-doctor_dashboard.png` — أزرار Medium Sage بنص فاتح.
- `docs/dark-fix/dark-doctor_medical-ai_patient_pt-omar.png`.
- `docs/dark-fix/dark-doctor_waiting-queue.png`.
- `docs/dark-fix/receptionist-calendar-hover.png`.
- `docs/dark-fix/receptionist-calendar-dark.png`.
- `docs/dark-fix/dark-home-final.png`.
- `docs/dark-fix/light-_doctor_dashboard.png`.

---

## 8. ملاحظات

- شعار Medora والصور داخل الـ Landing Hero لسه فيها أخضر لأنها Branding/صور.
- صفحات Admin الحقيقية لم تُختبر مع Backend شغّال.
- 15 خطأ TypeScript قديم في Consultation Workspace يمنع الـ build النهائي، ولم يتم تعديلها لأنها خارج النطاق.
