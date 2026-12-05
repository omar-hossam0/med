# تقرير: صفحات Profile و Settings للريسبشن + إصلاحات الفرونت

## 1. ما تم إصلاحه في الفرونت

### أ) صورة الهيرو في Receptionist Overview

كانت الصورة تبدأ من منتصف الكارت بخط قطع رأسي حاد، ورأس الريسبشنست مقطوع من أعلى.

- تمت إضافة **Mask تدريجي** على حافة الصورة (`reception-hero-photo`) فتدوب في الخلفية المينت بدون خط.
- تم ضبط `object-position` إلى `72% 10%` ليظهر الوجه كاملًا.
- تم اختبار الوضعين (Dark/Light) والموبايل.

### ب) الهيرو في Doctor Dashboard

- كان `object-fill` يمدد الصورة ويشوهها، والصورة تبدأ من `left-[38%]` بخط قطع.
- أصبحت **Full-bleed** مع Overlay من اليسار وTop fade، وارتفاع 340px على الديسكتوب.

### ج) النصوص والأزرار

- كل أزرار الدارك مود بقت **Medium Sage Green** بنص فاتح `#F4FFF0`، مفيش نص أسود.
- تم فحص 20 صفحة: **0 زر بنص أسود على خلفية داكنة**.
- تم تحسين تباين النصوص الثانوية في Light Mode داخل كروت Profile/Settings (من `#8A99A8` إلى `#5B6B7C`).
- أزرار Today/Hover الفاتحة ليها بديل داكن `dark:hover` في كل الصفحات.

### د) ملاحظات الجدول

- عناوين إحصائيات الريسبشن على الموبايل كانت تُقطع (`Today's Appoin...`)؛ بقت تلتف على سطرين.

---

## 2. صفحة Profile للريسبشن

**المسار:** `/receptionist/profile`

- بتقرأ من **`GET /api/staff/me`** الحقيقي (مش بيانات وهمية).
- بتعرض:
  - الاسم، الوظيفة، القسم، الموقع، وحالة الحساب.
  - Personal Information: الإيميل، الهاتف، Employment ID، Job title، Department، Work shift، Primary location.
  - Account Summary: Role، Status، Member since.
  - Access & Responsibilities: صلاحيات الريسبشن + تنبيه أن السجلات السريرية غير متاحة.
- الحالة: Loading skeleton، Error + Retry، وEmpty values بتظهر "Not recorded".
- لا يوجد زر Edit لأن الـ Backend لا يوفر `PATCH /api/staff/me`؛ مكتوب أن البيانات تُدار بواسطة الأدمن.

---

## 3. صفحة Settings للريسبشن

**المسار:** `/receptionist/settings`

- **Appearance:** Light/Dark theme حقيقي عبر ThemeProvider.
- **Front Desk Defaults:** اختيار Default view (List / Calendar) ويُحفظ في `localStorage` تحت `medora_reception_view`، وصفحة Appointments بتقرأه فعليًا عند الفتح.
- **Notifications:** معروضة Disabled مع توضيح أن الإرسال غير متاح في هذا الإصدار (بدون ادعاء حفظ).
- **Account & Session:** بيانات الحساب الحالية + Sign out حقيقي عبر `logout()`.
- نفس لغة تصميم Patient Settings: SettingsCard / SettingsRow / PreferenceSwitch / ThemePreviewCard.

---

## 4. الربط

- Sidebar: Profile وSettings بقوا روابط حقيقية بدل Coming Soon.
- Topbar AccountMenu: Profile وSettings بقوا يوجهوا للصفحات الجديدة.
- ReceptionistSidebar comment اتحدث.

---

## 5. الملفات

**جديد**

- `src/lib/api/staff.ts`
- `src/components/receptionist/profile/ReceptionistProfile.tsx`
- `src/components/receptionist/settings/ReceptionistSettings.tsx`
- `src/app/receptionist/profile/page.tsx`
- `src/app/receptionist/settings/page.tsx`

**معدّل**

- `src/components/receptionist/ReceptionistSidebar.tsx`
- `src/components/receptionist/ReceptionistTopbar.tsx`
- `src/components/receptionist/appointments/AppointmentsModule.tsx` — قراءة Default view.
- `src/components/receptionist/overview/OverviewSections.tsx` — Hero mask + stat labels.
- `src/components/doctor/overview/OverviewSections.tsx` — Hero full-bleed.
- `src/app/globals.css` — `reception-hero-photo`, `doctor-hero-overlay`, `doctor-hero-top-fade`.
- `src/components/patient/settings/SettingsCards.tsx` — تحسين تباين النصوص في Light.

**لم يتم تعديل**

- أي Backend أو Database أو Migration.
- أي منطق صلاحيات أو استشارات.

---

## 6. التحقق

| الفحص | النتيجة |
|---|---|
| `/receptionist/profile` dark | 0 Contrast failures |
| `/receptionist/profile` light | 0 Contrast failures |
| `/receptionist/settings` dark | 0 Contrast failures |
| `/receptionist/settings` light | 0 Contrast failures |
| أزرار بنص أسود على داكن | 0 |
| Overflow 1440 / 1024 / 768 / 390 | 0 |
| Default view persistence | List → Calendar اتحفظ وAppointments فتحت Calendar |
| Account menu → Profile | يفتح `/receptionist/profile` |
| `npx next lint` | ✅ No ESLint warnings or errors |
| `npx tsc --noEmit` | 15 خطأ قديم في Consultation Workspace — ليست من هذه المهمة |

---

## 7. لقطات

- `docs/reception-audit/profile-dark.png`
- `docs/reception-audit/profile-light.png`
- `docs/reception-audit/settings-dark.png`
- `docs/reception-audit/settings-light.png`
- `docs/reception-audit/profile-mobile.png`
- `docs/reception-audit/settings-mobile.png`
- `docs/reception-audit/overview-dark.png`
- `docs/reception-audit/overview-light.png`
- `docs/reception-audit/overview-mobile.png`
