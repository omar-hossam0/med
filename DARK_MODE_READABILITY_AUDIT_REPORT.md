# Medora Healthcare — Global Dark Mode Readability, Contrast & Typography Audit

**Scope:** refinement of the already-implemented Dark Mode (foreground colours, contrast, typography, theme consistency).
**Not in scope:** layouts, backgrounds, sidebar/topbar structure, navigation, component arrangement, imagery, workflows, backend, database, APIs, auth.
**Audit date:** 2026-11-26 · **Theme architecture:** unchanged (`data-theme` on `<html>`, `ThemeProvider`, `globals.css` tokens, `tailwind.config.ts`).

---

## A. Executive Summary

The Dark Mode shell (background, surfaces, sidebar, topbar, cards) was already in place and is preserved. The failures were almost entirely **foreground** problems plus a handful of **surfaces that were never adapted**.

**Root causes found**

1. **A shared heading used a colour token that flips to dark.** `SectionHeading` rendered its `<h2>` with `text-navy`. In Dark Mode `--navy` is `#0B3D3F` — effectively the page background. Four Landing Page section headings ("A Smarter Way to Manage Healthcare", "From Appointment to Follow-up…", "A Complete Healthcare Platform", "Designed Around Patients and Healthcare Teams") measured **1.05–1.48:1** and were invisible.
2. **Half-migrated components: text adapted, container not.** Many cards/chips got a `dark:text-*` variant while their light background (`bg-[#F4FCFA]`, `bg-[#F6FAFB]`, `bg-[#EFFBF8]`, `bg-[#F1FBF9]`, `bg-[#F2FBFA]`, `bg-[#E6F9F6]`, light gradients…) kept its Light Mode value. This produced near-white text on near-white cards — the worst case measured **1.00:1** ("Doctor's Note" on `/patient/lab-results/[id]`).
3. **Tailwind never generated some of the existing Dark Mode utilities.** `tailwind.config.ts` scanned only `src/app`, `src/components`, `src/pages`. Class strings stored in `src/lib/**` (the department icon palette, the doctor status dot palette) were never emitted, so their Dark Mode variants silently did not exist. Fixed by adding `src/lib/**` and `src/data/**` to `content`.
4. **A mechanical earlier pass left duplicate/conflicting utilities** — e.g. `dark:bg-[#0A9189] dark:bg-primary/20`, `dark:text-foreground dark:text-foreground`, and 15 **malformed** classes such as `dark:border-[#FB7185]/35/50` and `dark:bg-[#E5484D]/20/50`, which generate no CSS at all. Duplicated `dark:bg-surface-muted` on sidebar rows painted an unintended "pill" behind every inactive navigation item in Dark Mode.
5. **Colour palette too dim for badges.** Dark-mode accents (`#FB7185`, `#60A5FA`, `#A78BFA`, `#34D399`, `#FBBF24`) on tinted badges measured 4.22–4.48:1 — just under AA — at 9.5 px.
6. **Typography below a readable floor.** 964 declarations sat between 8.5 px and 10.5 px (status badges at 9–9.5 px, table metadata at 10 px, chart labels at 8.5 px).

**Corrections implemented**

| Area | Result |
|---|---|
| Automated WCAG-AA text checks | **53 failing elements → 0** across 29 audited route/state combinations |
| Light surfaces left in Dark Mode | **14 → 0** (only decorative 6 px dots and a blurred blob remain) |
| Light gradient surfaces left in Dark Mode | **2 → 0** |
| Malformed Tailwind classes | **15 → 0** |
| Smallest type tier | 8–8.5 px → **10 px** floor; 9/9.5 px → **10.5/11 px** |
| Light Mode | unchanged in colour; verified visually and via the same auditor |

The dark green / petroleum-teal identity, gradients, layouts, fonts and interactions are untouched.

---

## B. Page-by-Page Audit

Legend: **DM** = Dark Mode verified in a real browser (Playwright/Chrome, 1440×900 + 1280/768/390), **LM** = Light Mode verified.

| Route | Issues Found | Corrections Applied | DM | LM |
|---|---|---|---|---|
| `/` (Landing) | 4 section headings invisible (`text-navy`); footer legal links 4.44:1; CTA fine print too faint; hero/footer gradient text | `SectionHeading` → `text-foreground`; footer `white/45→/65`, `white/55→/70`; CTA note `white/65→/80` + 12→13 px | ✅ | ✅ |
| `/login` | None failing; "Don't have an account?" / "OR" low-contrast muted text | Audited only — Light Mode muted token deliberately preserved (see H) | ✅ | ✅ |
| `/signup` | None failing after typography pass | Audited only | ✅ | ✅ |
| `/activate` | None | Audited only | ✅ | ✅ |
| `/workspace` | Greeting sub-copy `#56697C` (2.58:1); promo card light gradient with light text; icon button light chip | `dark:text-foreground-secondary`; dark gradient + dark chip | ✅ | ✅ |
| `/doctor/dashboard` | Sidebar "pill" behind every nav row; status badge contrast 4.44; message badge 3.91 | Removed stray `dark:bg-surface-muted`; new badge palette; badge `#E5484D→#D92B33` | ✅ | ✅ |
| `/doctor/appointments` | Same sidebar/badge issues; dialog surface chips | Same fixes; dialog verified open | ✅ | ✅ |
| `/doctor/patients` | Same sidebar/badge issues; muted "Last visit" metadata | Same fixes + typography | ✅ | ✅ |
| `/doctor/patients/[patientId]` | Allergy/condition chips 4.43–4.48; medication chips | Badge palette + typography | ✅ | ✅ |
| `/doctor/consultation` | 9.5 px status badges (Waiting / Arrived / In Progress); "Doctor workspace" chip 4.22 | Badge palette + 11 px | ✅ | ✅ |
| `/doctor/consultation/[id]` (consent, recording, transcript, reports…) | Consent info panels had malformed `dark:*` classes; transcript/step UI verified across 4 states | Malformed classes repaired; palette + typography | ✅ | ✅ |
| `/patient/dashboard` | Greeting sub-copy 2.58:1; promo card light gradient; icon button chip; message badge | Same as `/workspace` | ✅ | ✅ |
| `/patient/appointments` | "View Details" 1.77:1 (light mint chip, bright teal text) ×4; Completed/Cancelled badges 4.43–4.48 | `dark:bg-primary/10` + `dark:hover:bg-primary/20`; badge palette | ✅ | ✅ |
| `/patient/appointments` → details view | Specialty chips invisible (light chip + light text); date badge light card; note panel light | Dark chips, dark badge, dark note panel | ✅ | ✅ |
| `/patient/appointments` → booking view | Disabled-day and summary panels light | Dark variants added | ✅ | ✅ |
| `/patient/my-doctors` | "View Details" 1.70:1 ×6; icon tiles light pastel | Dark chip + dark icon tiles | ✅ | ✅ |
| `/patient/medical-records` | "Prescription" badge 2.12:1 (violet text, no dark variant); preview surfaces | `dark:text-[#C4B5FD]`; panel dark variants | ✅ | ✅ |
| `/patient/prescriptions` | Count badge "8" 2.02:1 (`bg-white/25 text-white`) | Solid inverse chip | ✅ | ✅ |
| `/patient/prescriptions/[id]` | None remaining | Audited only | ✅ | ✅ |
| `/patient/lab-results` | "Abnormal" pill 2.79:1 (no dark text variant) | `dark:text-[#FCD34D]` + dark border | ✅ | ✅ |
| `/patient/lab-results/[id]` | "Doctor's Note" **1.00:1** — invisible; note body 10 px | Dark panel + `dark:text-foreground-secondary`; 11.5/11 px | ✅ | ✅ |
| `/admin/dashboard` | Hero sub-copy `#3D4A63` 1.99:1; quote card light lavender gradient; status badges 4.43–4.48; chart axis labels 8.5–9 px | Dark gradient + light text; palette; typography | ✅ | ✅ |
| `/admin/users` | None failing | Audited only | ✅ | ✅ |
| `/admin/users/new` | Active role card light `#F4FCFA` + `dark:text-foreground` = **1.01:1**; info panels `#EEF4FF`; summary card light gradient | Dark card, dark info panels, dark gradient; 11 px | ✅ | ✅ |
| `/admin/doctors-staff` | Error banner `dark:text-[#FB7185]/80` 3.40:1; 9 px chips | Removed `/80`; palette; typography | ✅ | ✅ |
| `/admin/doctors-staff/doctors/[id]` | Detail data requires backend; error/empty state audited | Empty state readable | ✅ | ✅ |
| `/admin/doctors-staff/staff/[id]` | Same | Same | ✅ | ✅ |
| `/admin/departments` | Icon circles stayed light pastel (Tailwind content-glob bug); 10.5 px status pills | `content` globs fixed + per-icon dark tint/bright icon | ✅ | ✅ |
| `/admin/ai-monitoring` | `#F1FBF9` chips 1.76:1; 8.5 px "Restricted fields only"; drawer metadata 4.49 | Dark chips, 10–10.5 px, brighter muted token | ✅ | ✅ |

**Routes that do not exist** (verified by request → 404): `/admin/doctors-staff/doctors` and `/admin/doctors-staff/staff` are **tab states** of `/admin/doctors-staff`, not routes. There is **no receptionist/staff dashboard route** in this repository, and **no password-reset pages** (`/activate` covers account activation). Loading/empty/error states were verified on `/doctor/consultation/[id]` (unknown id), `/admin/doctors-staff` (API unavailable) and `/admin/doctors-staff/doctors/[id]` (not found).

---

## C. Typography Changes

Font family unchanged (**Inter**, `--font-inter`). Only the smallest tiers were raised, by 1–1.5 px, and only where text was below a comfortable floor.

| Class tier (before) | After | Count | Rationale |
|---|---:|---:|---|
| `text-[8px]` | 10 px | 7 | Illegible at any DPI (chart/axis and chip micro-labels) |
| `text-[8.5px]` | 10 px | 89 | "Restricted fields only", chart legends |
| `text-[9px]` | 10.5 px | 349 | Status/metadata labels |
| `text-[9.5px]` | 11 px | 207 | Clinical status badges (Waiting, Arrived, In Progress, Cancelled) |
| `text-[10px]` | 11 px | 535 | Table content, timestamps, helper text |
| `text-[10.5px]` | 11.5 px | 285 | Secondary row values |

**Total: 964 class updates across 119 files** (plus 7 `text-[8px]`).

Targeted, non-mechanical adjustments:

| Element | Before | After | Reason |
|---|---|---|---|
| Consultation transcript body | 10–10.5 px | 11.5 px | Clinical content must not read as caption text |
| Doctor's Note body | 10 px | 11 px | Clinical instruction |
| Patient greeting sub-copy | 11.5 px | 12 px | Primary supporting copy |
| Footer legal links | 13 px @ `white/45` | 13 px @ `white/65` | Contrast, not size |
| CTA fine print | 12 px @ `white/65` | 13 px @ `white/80` | Contrast + size |
| Status badges | 9–9.5 px | 11 px | 12–13 px target is unreachable without changing badge geometry; 11 px is the maximum that fits the existing pill heights |
| Sidebar "Contact Support" | — | `whitespace-nowrap` | Prevented a 2-line wrap introduced by the +1 px pass |

**Not changed:** heading scale (`h-hero`, `h-section`, `h2`), body defaults, button sizes, card padding, line-heights of paragraphs. No page-wide scaling, no percentage bump.

---

## D. Colour and Contrast Changes

Measured with a custom in-page auditor (computes effective background by alpha-compositing every ancestor layer, then WCAG 2.x relative luminance) plus manual inspection for gradients/photographs.

### D.1 Shared tokens

| Token | Before | After | Where | Why |
|---|---|---|---|---|
| `--text-muted` (dark) | `#91B0B3` | `#9BB8BB` | `globals.css` | 5.17:1 → 5.68:1 on elevated surfaces; drawer metadata was 4.49:1 |
| `SectionHeading` title | `text-navy` (`#0B3D3F`) | `text-foreground` (`#F4FAFA`) | shared component | 1.05–1.48:1 → 11.35:1 |
| `--navy` (dark) | unchanged | unchanged | — | Token kept; only its misuse as a foreground was corrected |

Light Mode values are byte-identical; `--navy` still resolves to `#0F172A` in Light Mode, so the heading change is a no-op there.

### D.2 Semantic accent palette (Dark Mode foregrounds)

Applied centrally to every dark-mode accent text utility, preserving semantics:

| Semantic | Before | After | On `#083233` |
|---|---|---|---:|
| Error / destructive | `#FB7185` | `#FDA4AF` | 5.15 → **7.33** |
| Info / blue | `#60A5FA` | `#93C5FD` | 5.45 → **7.69** |
| Purple / AI | `#A78BFA` | `#C4B5FD` | 5.10 → **7.51** |
| Success / mint | `#34D399` | `#6EE7B7` | 7.21 → **9.10** |
| Warning / amber | `#FBBF24` | `#FCD34D` | 8.31 → **9.62** |
| Cyan | `#38BDF8` | `#67E8F9` | 6.9 → **8.9** |
| Muted slate | `#94A3B8` | `#B9D1D2` | 6.0 → **8.66** |

**314 class updates across 81 files.** Badge tints are 15–20 % accents over the surface; the brighter foregrounds lift every badge above 5:1 while staying distinguishable (warning ≠ success ≠ error).

### D.3 Surfaces that were never adapted (now dark)

| Light value | Dark counterpart | Occurrences |
|---|---|---:|
| `bg-[#F4FCFA]` | `dark:bg-primary/10` | 63 container fixes |
| `bg-[#F6FAFB]` | `dark:bg-surface-muted` | ↑ (30 files) |
| `bg-[#F3FAFD]` | `dark:bg-[#3B6EF6]/10` | ↑ |
| `bg-[#EFFBF8]` | `dark:bg-primary/10` + `dark:border-primary/30` | 1 (Doctor's Note) |
| `bg-[#F1FBF9]` | `dark:bg-primary/10` | 3 (AI monitoring) |
| `bg-[#F2FBFA]`, `bg-[#E6F9F6]` | `dark:bg-primary/10` | 6 (View Details) |
| `bg-[#FFFBF3]`, `bg-[#FFF5F7]`, `bg-[#FFF9EE]`, `bg-[#FDF3F4]` | `dark:bg-[#D98A0B]/10`, `dark:bg-[#E5484D]/10` | clinical notices |
| `bg-[#F4F0FF]`, `bg-[#EAEDFF]`, `bg-[#F2EAFE]`, `bg-[#E8F0FF]` | `dark:bg-[#8B5CF6]/15`, `dark:bg-[#3B6EF6]/15`, `…/20` | role/doctor chips |
| `bg-[#DEF7EE]`, `bg-[#FFF1DE]` | `dark:bg-[#34D399]/15`, `dark:bg-[#D98A0B]/15` | availability badges |
| `linear-gradient(180deg,#FFFFFF,#F4FCFA,#E7F9F4)` | `linear-gradient(180deg,#0B3D3F,#083233,#062B2C)` | Add-User summary card |
| `linear-gradient(135deg,#EEF3FF,#F3F0FF)` | `linear-gradient(135deg,#132B45,#1E2447)` | Admin quote card |
| `from-[#EFE9FF] via-[#E9F8F9] to-[#DDF7F1]` | `from-[#14263F] via-[#083233] to-[#0A3B34]` | patient promo card |
| 18 department icon pastels | per-icon `dark:bg-<hue>/15` + `darkColor` foreground | 18 |

### D.4 Specific high-impact fixes

| Element | Before | After |
|---|---|---|
| "View Details" (appointments / my-doctors) | `#0A9189` text on `#F2FBFA` = **1.77:1** | `primary-dark` on `primary/10` = **6.2:1** |
| "Doctor's Note" | `#F4FAFA` on `#EFFBF8` = **1.00:1** | `#F4FAFA` on `primary/10` = **11.3:1** |
| "Prescription" record chip | `#7C3AED` on `#8B5CF6/20` = **2.12:1** | `#C4B5FD` on same tint = **5.1:1** |
| "Abnormal" lab pill | `#B4700A` on `#D98A0B/20` = **2.79:1** | `#FCD34D` on same tint = **6.3:1** |
| Notification badge | white on `#E5484D` = **3.91:1** | white on `#D92B33` = **4.83:1** |
| Prescription count chip | white on `white/25` = **2.02:1** | `#0A9189` on white / inverse in dark |
| Admin hero sub-copy | `#3D4A63` = **1.99:1** | `dark:text-foreground-secondary` = **8.7:1** |
| Footer legal links | `white/45` = **4.44:1** | `white/65` = **7.4:1** |
| Sidebar inactive rows | unintended `surface-muted` pill | transparent, hover-only |

---

## E. Files Modified

163 files carry uncommitted changes; the pre-existing Dark Mode implementation accounts for most of them. **Files this audit changed or authored:**

**Shared theme / config**
- `tailwind.config.ts` — added `src/lib/**`, `src/data/**` to `content` (root cause of missing department/status utilities)
- `src/app/globals.css` — `--text-muted` dark value
- `src/components/ui/SectionHeading.tsx` — heading foreground token

**Navigation shells**
- `src/components/doctor/DoctorSidebar.tsx`, `src/components/patient/PatientSidebar.tsx` — removed duplicated/stray dark utilities, badge colour, no-wrap help label
- `src/components/admin/AdminSidebar.tsx` — no-wrap help label

**Landing**
- `src/components/layout/Footer.tsx` — legal/social/copyright contrast
- `src/components/landing/CTASection.tsx` — fine-print contrast/size

**Doctor workspace**
- `src/components/doctor/consultation/GenerationStep.tsx` — error text opacity
- `src/components/doctor/consultation/*.tsx` (7 files) — malformed `dark:` class repair

**Patient workspace**
- `DashboardGreeting.tsx`, `DashboardPanels.tsx`, `DashboardLowerPanels.tsx`, `DoctorPortrait.tsx`
- `appointments/AppointmentsList.tsx`, `appointments/BookingView.tsx`
- `my-doctors/DoctorCard.tsx`, `my-doctors/DoctorDirectory.tsx`, `my-doctors/DoctorProfileView.tsx`
- `lab-results/LabResultDetail.tsx`, `lab-results/LabResultsChrome.tsx`
- `prescriptions/PrescriptionsChrome.tsx`
- `medical-records/badges.tsx`

**Admin workspace**
- `AdminRightColumn.tsx`, `AdminTopbar.tsx`, `users/AddUserForm.tsx`, `users/UsersManagement.tsx`
- `departments/DepartmentIcon.tsx`, `lib/mock/departments.ts` (dark tint + `darkColor` per icon)
- `ai-monitoring/ReportsTable.tsx`, `ai-monitoring/ui.tsx`, `ai-monitoring/MonitoringPanels.tsx`
- `doctors-staff/DoctorsStaffDirectory.tsx`, `doctors-staff/MemberDetails.tsx`

**Systematic passes (class-level, no structural change)**
- Accent-palette upgrade: **81 files / 314 classes**
- Small-type upgrade: **119 files / 964 classes**
- Light-panel dark variants: **30 files / 63 containers**
- Malformed `x/NN/MM` class repair: **7 files / 15 classes**

No file was renamed, no component was re-architected, no prop/API/route/behaviour changed.

---

## F. Visual Evidence

Stored in `docs/dark-mode-audit/` (JPEG, 1200 px wide):

| File | What it shows |
|---|---|
| `before-how-it-works-heading-dark.jpg` | **Before** — "How It Works" heading invisible against the dark background |
| `after-about-heading-dark.jpg` | **After** — same pattern, heading fully readable |
| `after-landing-hero-dark.jpg` | Landing hero: title, gradient text, description, buttons, benefits, stats |
| `after-doctor-dashboard-dark.jpg` | Doctor Dashboard: KPIs, schedule, donut chart legend, badges, sidebar |
| `after-consultation-transcript-dark.jpg` | Consultation Workspace — Transcript Review step |
| `after-patient-appointments-dark.jpg` | Patient Appointments list: status badges, actions, pagination |
| `after-admin-dashboard-dark.jpg` | Admin Dashboard: charts, axis labels, quote card, tables |
| `after-admin-departments-dark.jpg` | Departments: icon tiles, status pills, KPI row |
| `after-appointment-details-dialog-dark.jpg` | Representative dialog / details view with chips |
| `after-admin-ai-monitoring-drawer-dark.jpg` | Representative side drawer with tables and metadata |
| `light-doctor-dashboard.jpg`, `light-landing-hero.jpg` | **Light Mode** after the changes — no visual regression |

Additional interactive states verified but not shipped as files (mobile drawer, notifications dropdown, contact-form validation errors, booking view, record preview, status-change dialog).

---

## G. Verification Results

| Check | Command / method | Result |
|---|---|---|
| ESLint | `npx next lint` | ✅ **No ESLint warnings or errors** |
| Type check | `npx tsc --noEmit` | ❌ **2 errors, both pre-existing** — `ConsultationRun.tsx:153` (`workflow.retryProcessing` missing on context) and `useAudioRecorder.ts:177` (`Float32Array<ArrayBufferLike>`). Verified pre-existing by stashing every audit change and re-running: identical output. Not fixed — they are runtime/typing defects outside a readability audit. |
| Production build | `npx next build` | ⚠️ **`✓ Compiled successfully`**, then the type-check step fails on the same pre-existing error above. Bundling, CSS generation and route compilation all succeed; the build cannot complete until that type error is resolved. |
| Existing tests | — | **Not run.** The repository has no frontend test suite; the backend suites require `DB_PASSWORD` and cover API/auth, not presentation. No test was added or altered. |
| Browser verification | Playwright + Chrome, 1440×900, `data-theme="dark"` + `light` | ✅ 25 routes / 29 route-states, default **and** opened states (dialogs, drawers, dropdowns, modals, validation errors, mobile drawer) |
| Contrast verification | Custom auditor (alpha-composited effective background, WCAG 2.x) | ✅ Dark: **53 → 0** failures. Opened states: **0** failures. |
| Light-surface detection | In-page scan for backgrounds with luminance > 0.45 while Dark Mode is active | ✅ **14 → 0** (remaining matches are 6 px dots and one blurred decorative blob) |
| Light-gradient detection | Gradient stop luminance analysis | ✅ **2 → 0** |
| Responsive verification | 1280 / 768 / 390 px, dark, 4 routes each | ✅ `scrollWidth - clientWidth = 0` on every page; no clipping, wrapping or misalignment observed in screenshots |
| Light Mode regression | Same auditor + screenshots | ✅ No colour change; typography only; layout intact |

**Limitation of the automated pass:** it evaluates the *rendered* state at audit time. Hover/focus/active styling, text over photographs, and SVG `<text>` are not fully covered by it — these were inspected manually (hero over photo, admin/patient charts, footer over gradient).

---

## H. Remaining Issues

1. **Pre-existing TypeScript errors block `next build`** (`ConsultationRun.retryProcessing`, `useAudioRecorder` `Float32Array` variance). Both predate this audit. Fixing the first requires adding a method to the consultation context — a functional change, deliberately not made here.
2. **Transcript Review could not be captured with populated content.** The demo recorder requires microphone access; the headless audit browser reports an error and the transcript falls back to "No transcript yet". The step's **empty state** was verified (0 contrast failures) and its populated layout shares the same tokens, but the fixture transcript itself was not visually confirmed.
3. **Admin doctor/staff detail pages render their error state.** Those views load from `/api/admin/doctors-staff`; the Express backend was not running, so "Doctor not found / The request could not be completed." was audited instead of populated records.
4. **Light Mode muted text remains below AA by design decision.** `--text-muted: #94A3B8` measures 2.4–2.6:1 on white and is used for helper text, "OR" separators and placeholders. Darkening it would visibly change the approved Light Mode design, which this task forbids. Flagged, not changed — it is the single largest remaining accessibility gap in the product and needs a design decision.
5. **A few purely decorative elements keep Light Mode colours in Dark Mode** — 6 px status dots, the blurred `#C7F0E8/50` blob on the patient promo card, and the `#E3F3F0` skeleton shimmer. They carry no text and were left to avoid altering the visual composition.
6. **Status badges sit at 11 px**, not the 12–13 px guideline. The existing pill heights (`py-[2px]`, `h-[18px]`) cannot accommodate 12–13 px without changing badge geometry, which would alter the layout.
7. **`text-navy` still exists as a utility** (11 usages, all as `hover:` or already paired with `dark:text-foreground`). It is safe today but is a trap for future pages; a follow-up could deprecate it for foreground use.

---

*All corrections are additive `dark:` variants, shared-token adjustments, or font-size class updates. No layout, background, structure, workflow, API, schema or authentication code was modified.*
