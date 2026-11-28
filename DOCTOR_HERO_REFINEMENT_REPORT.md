# Medora Doctor Dashboard — Hero Section Refinement Report (corrected composition)

Scope: **only** `DoctorHero` inside `/doctor/dashboard`. No sidebar, topbar, greeting, KPI, schedule, chart, quick-action, alert component or backend/schema was changed.

---

## 1. What was wrong and what was corrected

The first pass used a patient-only crop plus a small, separately positioned doctor cutout. That made the doctor look like a floating sticker and hid the consultation room behind a mask and large waves.

| Problem | Correction |
|---|---|
| Doctor too small, detached, empty space under body | Foreground cutout enlarged to ~300 px wide (≈25 % of the card), bottom-anchored so hair, coat, hands and tablet reach the card bottom; aligned with the doctor already in the scene plate so the two read as **one person** |
| Patient excessively enlarged/cropped | Patient now comes from the approved full consultation plate at its natural scale; shoulders and upper body are visible, slightly soft, correctly positioned centre-right |
| Clinical environment hidden | The complete approved plate is used as the photo layer — consultation chair, wall cabinets, laptop, plant and natural lighting are all visible again |
| Oversized circular/oval masks and waves | Removed the patient-only crop, the dual-axis mask, the circular overlay and both large SVG ribbons. Only one quiet bottom curve remains, entirely behind the copy and never over a subject |
| Layer order | Layer 1 surface gradient → Layer 2 consultation plate → Layer 3 horizontal blend gradient → Layer 4 subtle wave → Layer 5 doctor cutout → Layer 6 copy/CTA. Background is clipped; the outer section is not |
| Harsh image boundary | Single controlled horizontal mask (`doctor-hero-scene`): transparent → 35 % at 6 % → 85 % at 13 % → opaque at 22 % of the photo width |
| CTA did not match reference | Deep emerald `#007F68` pill, **white** label, white play icon and white arrow, 44 px tall, semibold; 4.96:1 white-on-emerald |

### Doctor pop-out

The `<section>` is `relative isolate` with **visible** overflow; only the inner background container is `rounded-[24px] overflow-hidden`. The transparent doctor is a sibling of that container, `bottom:0`, `right:14%`, `height:calc(100% + 34px)`. Because the asset was trimmed to the doctor's visible pixels (no transparent padding), the coat/tablet bottom aligns with the card bottom while the hair rises ~24 px above it. On mobile the cutout is omitted — the plate already contains the doctor — so there is no duplicate and the CTA stays clear.

---

## 2. Modified files

- `src/components/doctor/overview/OverviewSections.tsx` — hero rebuilt around the approved plate; `DoctorHeroWaves` simplified; mobile scene brought inside the clipped background layer.
- `src/app/globals.css` — `.doctor-hero-surface` retained; `.doctor-hero-patient` replaced by `.doctor-hero-scene` (horizontal blend only).
- `src/lib/constants.ts` — registers `doctorHeroForeground`; the no-longer-used clinic crop was removed.

## 3. Assets

**Reused (unchanged)**
- `src/assets/doctor-hero-plate.png` — the approved consultation scene, now used as the full photo layer.
- `src/assets/Modern Digital Healthcare Consultation.png` — higher-resolution, uncropped source frame used to produce the cutout.

**Created in the previous pass, still used**
- `src/assets/doctor-hero-foreground.png` (842×873 RGBA, ~627 KB) — U²-Net cutout of the doctor; hair, glasses, stethoscope, hands, tablet and Medora branding intact; trimmed to visible pixels.

**Removed**
- `doctor-hero-clinic.png` — the patient-only crop that caused the enlarged, disconnected look.

**Evidence**
- `docs/doctor-hero/doctor-hero-dark.png` / `.jpg`
- `docs/doctor-hero/doctor-hero-light.png` / `.jpg`

---

## 4. Comparison against the supplied reference

| Aspect | Status |
|---|---|
| Doctor scale / right-side position / bottom alignment / head overflow | Close — single coherent figure seated in the scene |
| Patient size and position | Close — natural scale, centre-right, shoulders visible |
| Clinic environment (chair, cabinets, laptop, plant) | Restored and clearly visible |
| Decorative waves | Subtle single curve; no overlay on subjects |
| Image blending | Controlled horizontal gradient, no circular mask or hard seam |
| Hero proportions (278 px at 1440) and one-line heading | Match |
| CTA | Emerald pill with white text, matching reference intent with AA contrast |

Remaining differences: the doctor in the plate and the cutout come from slightly different framings, so at very close inspection the coat edge is a soft match rather than pixel-identical; the reference CTA is a brighter emerald, but that would drop white text to ~2.8:1, so a deeper emerald was used. On mobile the hair is slightly trimmed at the top of the scene band because the plate itself has no headroom — the face is complete.

---

## 5. Verification

| Check | Result |
|---|---|
| Browser comparison | Playwright/Chrome, reference viewed side by side at 1440 px, Dark and Light |
| Widths | 1920, 1648, 1440, 1280, 1024, 768, 390 — `scrollWidth - clientWidth = 0` on all |
| Dark dashboard contrast | **0 WCAG-AA failures** |
| CTA behaviour | Click still opens the consultation-selection dialog (1 dialog detected) |
| ESLint | `npx next lint` — no warnings or errors |
| Type check | Only the two **pre-existing** errors (`ConsultationRun.retryProcessing`, `useAudioRecorder` Float32Array); no new errors |
| Production build | `next build` prints `✓ Compiled successfully`, then type-checking stops on those same pre-existing errors. They are in untouched files. |

No backend, database, authentication or unrelated UI file was changed.
