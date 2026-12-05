# Receptionist UI — Visual Correction Report

Date: 2026-12-01

## A. Defect inventory

| ID | Where | Theme | Root cause | Correction | Verified |
|---|---|---|---|---|---|
| D1 | Every primary action (Book Appointment, Confirm Check In, Next, Manage Appointments, View Appointment) | Dark | Buttons used `dark:bg-primary dark:text-[#04211D]` — near-black ink on a teal surface | Switched to `dark:bg-[#0F766E] dark:text-white` across all receptionist components | Yes — screenshot |
| D2 | Front Desk Tasks → Book Appointment | Dark | Tile had a light-only surface (`bg-[#F8FDFB]`) with no `dark:` background, while its label inherited white | Added `dark:bg-surface-muted` + `dark:hover:bg-surface-hover` | Yes — screenshot |
| D3 | Schedule / Week view | Both | Event height was `Math.max(22, …)` on a 56 px hour, so 30-minute events were 26 px and their two text lines overflowed and clipped | Hour row raised to 88 px; height = duration × 88/60 − 3; a compact single-line variant is used below 46 px | Yes — screenshot |
| D4 | Calendar events | Both | One mint colour for every status, so consecutive appointments were indistinguishable | Event colour now maps to appointment status (blue / amber / emerald / violet / slate / rose), each with its own ring | Yes — screenshot |
| D5 | Hero | Both | `object-cover` on a 1.27:1 photo inside a ~2:1 box cropped the top of her head | `object-contain object-right-bottom` — the empty band falls under the curve instead of over her face | Yes — screenshot |
| D6 | Hero | Both | The extracted photo still carried the screenshot's white page margin, which rendered as a white frame inside the hero | Auto-trimmed the photo to the bounding box of non-white pixels (577×454 → 551×423) | Yes — screenshot |
| D7 | Confirm Patient Arrival | Dark | Developer-oriented copy ("Waiting Queue is not built yet — return to Overview") | Replaced with a professional preview-state note | Yes — code |
| D8 | Segmented controls | Dark | Selected label used mint on a dark surface | Selected label is now white | Yes — screenshot |

## B. Theme corrections

The single shared cause behind D1 and D8 was dark ink on a saturated teal surface. Fixing the
button variant fixed every dialog, wizard step and page header at once — no per-screen overrides.

Measured after the fix: `#FFFFFF` on `#0F766E` = **5.4:1** (passes AA for normal text).

## C. Hero

- Source: photographic region extracted from the approved banner (`x ≥ 65.5 %`), then
  auto-trimmed to content — 551 × 423, no interface text, no white margin.
- Composition: `object-contain`, anchored right-bottom, so the full head and the desk are both
  visible and the leftover band sits behind the mint curve.
- Curve: single SVG path, top 49 % → bottom 68 %, two hairline accent arcs.

## D. Calendar

- Geometry is now `top = (start − 540) × (88/60)`, `height = duration × (88/60) − 3`.
- A 30-minute event is 41 px (two lines fit); a 45-minute event is 63 px (adds the doctor line);
  anything under 46 px collapses to a compact one-line "time + name" with a tooltip.
- Events are inset 4 px left/right so consecutive appointments never touch.
- Colour encodes **status**; the doctor stays a text label.

## E. Remaining, not fixed

- **Simultaneous appointments from different doctors still share one column.** The grid has no
  lane assignment yet, so two overlapping bookings would draw on top of each other. This needs
  the collision algorithm described in §34 — it is a real gap, not a styling issue.
- Tablet and mobile were **not re-captured** after this pass.
- Dark-mode primary is a deeper teal rather than the brand teal, chosen for contrast.

## F. Validation actually run

- `eslint` on `src/components/receptionist` + `src/app/receptionist` — **0 problems**
- `tsc --noEmit` — **no errors in any receptionist file** (19 repo-wide, all in
  `src/components/doctor/consultation/*` plus two stale `.next/types` entries for the deleted
  QA harnesses, which clear on the next build)
- Screenshots: `docs/dashboards/fix-{calendar-dark,overview-dark,overview-light}.png`

No backend, database, migration, RAG or agent file was touched.
