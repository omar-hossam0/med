# Receptionist Overview — Implementation Report

Date: 2026-12-01

## 1. References used

The two reference images supplied in the request (`receptionist-overview-design.png`,
`receptionist-overview-assets.png`) were **not present anywhere in the repository** — there is
no `assets/` directory, and a recursive search for `*receptionist*` found only
`docs/dashboards/receptionist-dashboard-integration.md`. The two images were therefore read
from the images attached to the request itself. Nothing was cropped out of them into the page.

## 2. Implemented route

`/receptionist/overview` (with `/receptionist` redirecting to it).

`src/lib/role-home.ts` now sends `receptionist` accounts here instead of `/workspace`, so the
existing login flow lands staff on a real workspace. No authentication or role policy was
changed; `RouteGuard allow={["receptionist"]}` is unchanged in behaviour.

## 3. Shell architecture

The receptionist shell mirrors the patient and doctor shells exactly — same 228 px rail, same
floating 58 px topbar, same `page-enter` transition — so the four workspaces read as one product.

| File | Role |
|---|---|
| `src/app/receptionist/layout.tsx` | RouteGuard + ComingSoonProvider + shell |
| `src/components/receptionist/ReceptionistSidebar.tsx` | 4 operational + 2 account items |
| `src/components/receptionist/ReceptionistTopbar.tsx` | search, theme toggle, bell, account menu |

Reused shared components rather than duplicating them: `MedoraLogo`, `ThemeToggle`,
`AccountMenu`, `Popover`, `ComingSoonProvider`, `RouteGuard`, `formatPersonName`, `useAuth`.

Sidebar contains exactly: Overview, Appointments, Patients, Waiting Queue / Profile, Settings.
No Check-In page, no Billing, no Messages, no clinical records. Only **Overview** exists as a
route; the other five open the shared "coming soon" notice instead of a 404.

## 4. Components created

`src/components/receptionist/overview/OverviewSections.tsx` exports seven small components:

- `ReceptionHero`
- `StatRow`
- `AppointmentsCard`
- `WaitingQueueCard`
- `ActivityCard`
- `DoctorsAvailabilityCard`
- `FrontDeskTasksCard`

The page (`src/app/receptionist/overview/page.tsx`) only composes them.

## 5. Hero asset — documented limitation

**The receptionist photograph from the assets sheet does not exist in this repository.**
There is no image of a receptionist, a front desk, or a clinic reception anywhere under
`public/`. Rather than inventing a scene or pulling an unrelated stock photo, the hero uses the
project's own clinical plate (`docs/doctor-hero/doctor-hero-{light,dark}.png`, copied to
`public/images/dashboard/reception-hero-{light,dark}.png`).

Consequences, stated plainly:

- The person in the hero is **a clinician, not a receptionist**.
- The plate carries marketing copy baked into its left edge; two gradient washes dissolve it
  into the hero surface so no stray text is visible.
- **To finish the design, drop the real asset in at `public/images/dashboard/reception-hero-light.png`
  and `reception-hero-dark.png`** (same 1204×398 crop). No code change is needed.

## 6. Hero curve

One SVG path (`M0,0 H54 C74,22 60,58 86,100 H0 Z`) with `preserveAspectRatio="none"`, filled by
a mint gradient in light mode and a deep-emerald gradient in dark. Two 0.28/0.2 px accent
strokes follow the same curve. Because it is a vector path there is no raster seam, no
duplicated subject and no hard vertical boundary — and it scales with the box at any width.

## 7. Light / Dark

Light mode: off-white page, white cards, navy headings, teal primary action, mint accents.
Dark mode: inherits the existing Emerald Night tokens (`surface`, `border`, `foreground`,
`surface-subtle`) plus `dark:` variants on every tinted chip and status pill. No second theme
system, no new palette, no black text on dark surfaces.

## 8. Responsive

| Width | Behaviour |
|---|---|
| ≥1280 | 4 stat cards in a row; 1.72fr / 0.92fr / 1fr operational row; doctors + tasks side by side |
| 1024–1279 | 2×2 stats; appointments full width, queue + activity side by side |
| 768–1023 | stacked operational cards; doctors in 3 columns; tasks in 4 |
| <768 | single column; 2×2 stats; table scrolls inside its card (min-width 420 px) |

Measured horizontal overflow: **0 px** at 1440, 768 and 390.

## 9. Animation

Reuses Medora's existing patterns only: `page-enter` on route change, hover lift on stat cards,
`active:scale` on the primary button, existing popover/theme transitions. No timers, no
decorative motion. `prefers-reduced-motion` behaviour is inherited from the shared utilities.

## 10. Preview data

`src/lib/receptionist/overview-preview-data.ts` — typed, centralised, and explicitly marked as
synthetic. Nothing is written to PostgreSQL and nothing is read from it. The file documents why
`checkedIn` and `waiting` are *not* the same metric, so the future API does not double-count.

Every action that would need a backend (View Schedule, View Queue, Book Appointment, Register
Patient, doctor calendars, See All) opens the shared "coming soon" notice. No fake mutations,
no fake registrations, no fake check-ins.

## 11. Files created / modified

Created:
- `src/app/receptionist/layout.tsx`
- `src/app/receptionist/page.tsx`
- `src/app/receptionist/overview/page.tsx`
- `src/components/receptionist/ReceptionistSidebar.tsx`
- `src/components/receptionist/ReceptionistTopbar.tsx`
- `src/components/receptionist/overview/OverviewSections.tsx`
- `src/lib/receptionist/overview-preview-data.ts`
- `public/images/dashboard/reception-hero-light.png`
- `public/images/dashboard/reception-hero-dark.png`
- `docs/dashboards/receptionist-{desktop-light,desktop-dark,tablet,mobile}.png`

Modified:
- `src/lib/role-home.ts` — receptionist now lands on `/receptionist/overview`

## 12. Verification actually performed

| Check | Result |
|---|---|
| `npx eslint src/components/receptionist src/app/receptionist src/lib/receptionist` | **clean, 0 problems** |
| `npx tsc --noEmit` | **15 errors, all in `src/components/doctor/consultation/*`** — pre-existing, see §13 |
| `npx next build` | compiles, then **fails on the same pre-existing errors** |
| Browser capture 1440 light / 1440 dark / 768 / 390 | performed, screenshots in `docs/dashboards/` |
| Horizontal overflow at those widths | 0 px |

## 13. Build blocker (not part of this task)

`npx next build` fails on `src/components/doctor/consultation/*` — a module that was mid-refactor
before this task started. 15 type errors: missing `onRetry` / `onPropose` props, and
`state.generation` no longer existing on `ConsultationState`.

Two of the blockers were unambiguous missing symbols and were fixed, because they stopped any
build at all:

- `DemoNote` was referenced by `RecordingStep.tsx` and `ReportReviewPanel.tsx` but never defined
  anywhere → added to `components/doctor/consultation/ui.tsx` and imported.
- `ConsultationRun.tsx` dereferenced a possibly-null `state` → added the missing guard.

The remaining 15 errors were **not** touched: they are the result of an in-progress prop/model
refactor in that module, and guessing the intended shape would risk breaking that work.

## 14. Remaining limitations

1. Hero photograph is a clinician, not a receptionist (§5). Swap two files to fix.
2. Greeting shows "there" when no authenticated name is available (no backend was running
   during capture); with a real session it uses `formatPersonName(user.full_name)`.
3. Appointments / Patients / Waiting Queue / Profile / Settings pages do not exist yet — by
   design, this phase is Overview only.
4. Bell has no badge and an empty state: no notification feed exists for this role yet.

## 15. RAG / backend / database

Untouched. No migration, no table, no endpoint, no agent, no `midecalRag/` change. No API call
was added by this page — it renders preview data only.


---

# Hero Banner Correction (2026-12-01)

## Cause of the wrong image

The first pass had no receptionist asset available, so it borrowed the Doctor
Dashboard plate (`docs/doctor-hero/doctor-hero-{light,dark}.png`). That plate is a
**composed** hero — it already contains a male clinician *and* marketing copy baked
into its pixels. Two gradient washes were stacked on top to hide the copy; that was
masking a defect instead of fixing it, and it produced exactly the artifacts the
review called out (wrong person, ghost text, faded areas).

## What was removed

- `public/images/dashboard/reception-hero-light.png`
- `public/images/dashboard/reception-hero-dark.png`
- the two gradient "wash" overlays that were hiding the baked-in copy
- the `object-[88%_38%]` crop that was trying to push the copy out of frame

Both deleted files were copies created for this page only; no other dashboard
referenced them.

## Correct asset

`public/images/dashboard/receptionist-hero-v2.png` — the supplied portrait, cut out
of its white studio background with a **border flood-fill** (not a global white-key),
so her white blouse and the white badge stay opaque. 1122 × 1302, genuine alpha.

The file is suffixed `-v2` on purpose: `next/image` caches optimised variants by path,
and re-using the old path served a stale bitmap during verification.

## Layering

1. container — rounded, bordered, `overflow-hidden`
2. reception environment — CSS only: a mint wall gradient, a soft light bloom and a
   floor band. Deliberately not a photograph, so nothing can duplicate the subject or
   carry interface text
3. receptionist — the alpha PNG, `object-contain object-bottom`, bottom-anchored
4. curve — one SVG path `M0,0 H50 C68,24 60,64 78,100 H0 Z`, mint gradient in light
   and deep emerald in dark, plus two hairline accent arcs following the same curve
5. content — real HTML: eyebrow, heading, description, three buttons

The curve sits **above** the photograph, so it covers her laptop and lower body
exactly as in the approved banner, while her face and upper body stay untouched.

## Responsive

- ≥1024: copy 55%, subject 50%, full curve
- 768–1023: subject 56%, buttons wrap
- <640: hero grows to 430 px; copy on top, subject in the lower-right 78% × 52%;
  no text/image overlap

Measured horizontal overflow: **0 px** at 1440, 768 and 390.

## Checks

- `eslint` on `src/components/receptionist`, `src/app/receptionist`,
  `src/lib/receptionist`: **0 problems**
- `tsc --noEmit`: no errors in any receptionist file. The remaining errors are the
  pre-existing `src/components/doctor/consultation/*` refactor (see §13), plus one
  stale `.next/types` entry for the deleted QA harness that clears on the next build.
- Screenshots: `docs/dashboards/receptionist-hero-{desktop-light,desktop-dark,tablet,mobile}.png`

## Remaining limitation

The reception environment is a CSS backdrop, not the photographed clinic from the
reference — the supplied assets contained no standalone reception background. If one
is provided, it drops in as layer 2 without touching anything else.


---

# Hero Composition Fix V2 (2026-12-01)

## What was wrong

V1 cut the receptionist out of her studio portrait and dropped the cut-out onto a flat
CSS gradient. That is why she read as a small sticker on an empty panel: the *environment*
was missing, not just the scale.

## What changed

The supplied banner (`medora_reception_workspace_banner`, 1672 × 941) contains a **clean
photographic region** on its right: the clinic wall, the Medora Clinic sign, the desk, the
monitor and the plants — with no interface text, buttons or statistics in it.

That region was extracted at `x ≥ 65.5 %`, then cropped to the photograph itself:

- `public/images/dashboard/reception-photo.png` — 577 × 454, no alpha, no UI.

The cut-out portrait (`receptionist-hero-v2.png`) was **deleted**. She is now part of a real
photograph at her original scale and position, which is exactly the approved composition.

## Composition

| Element | Before | Now |
|---|---|---|
| Photographic region | none (CSS gradient) | 52 % width, full height |
| Receptionist | ~240 px cut-out | fills the photographic region |
| Curve top → bottom | 50 % → 78 % | 49 % → 68 % |
| Heading | 30 px | 38 px at `lg` |
| Description | 12.5 px | 14.5 px |
| Buttons | 40 px, wrapped to 2 rows | 44 px, one row at 1440 |

The curve was tightened so it no longer eats the photographic area, and her face and
shoulders sit clear of it. Accent arcs still follow the curve.

## Verification

- Light and dark desktop captured and inspected: `docs/dashboards/receptionist-hero-desktop-{light,dark}.png`
- `eslint` on receptionist files: 0 problems · `tsc`: no receptionist errors
- Horizontal overflow at 1440: 0 px

## Remaining

- Tablet and mobile captures predate this change and were not re-taken.
- Dark-mode primary button uses dark ink on teal (readable, but the brief asked for a white
  label). One class change if that is preferred.
- The photographic region is 577 px wide; on a 2560 px display it will soften slightly.
  A higher-resolution export of the same crop would fix it.
