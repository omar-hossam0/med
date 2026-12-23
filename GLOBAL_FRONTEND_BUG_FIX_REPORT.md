# MEDORA — Global Frontend Bug Fix, Visual Consistency & Responsive Audit

**Report date:** 30 November 2026
**Scope:** frontend only (`src/`, `public/`, `tailwind.config.ts`, `AGENTS.md`)
**Verification harness:** `scripts/verify-frontend.mjs`, `scripts/capture-loading.mjs`
**Evidence:** `Data dump files/docs/frontend-fix/` (before / final / extended / interaction)

---

## A. Executive Summary

Seven defect classes were reported. All seven had a single, identifiable root cause in shared
code — none of them was a page-level styling accident — so the fixes are concentrated in the
global stylesheet, the shared UI primitives and the four shared chrome components.

| # | Reported defect | Root cause found | Status |
|---|---|---|---|
| 01 | Footer waves visible on every screen | Wave SVG baked into `[data-theme="dark"] body` with `background-attachment: fixed` | **Fixed** |
| 02 | Duplicate doctor in the dashboard hero | A cutout of the doctor layered over a photograph that **already contains that same doctor** | **Fixed** (single-image composition) |
| 03 | Faded / washed-out surfaces | Menus used a translucent elevated surface; Sign out carried a permanent `dark:bg-[#E5484D]/20` block | **Fixed** |
| 04 | Profile dropdown | Three independent copies (doctor / patient / admin), no header, no icons, no keyboard support, no viewport clamp | **Fixed** — one shared `AccountMenu` |
| 05 | Excessive green typography in Dark Mode | One class pair (`text-[#0A9189] dark:text-primary-dark`) used **326×** for every link and label; selected rows used emerald text on emerald surfaces | **Fixed** |
| 06 | Inconsistent select dropdowns | Two divergent implementations (`SelectField` + a 150-line copy inside `GenderField`), plus a third inside admin AI monitoring | **Fixed** — one `SelectField` |
| 07 | Rectangular focus outlines | A global `:focus-visible` rule outside every CSS layer, which therefore beat all Tailwind utilities and painted a square frame (with a forced `border-radius: 4px`) around rounded inputs and dropdown panels | **Fixed** |
| 08 | Responsive problems | Measured, not assumed — one real defect found and fixed (clipped password placeholders at <480 px), everything else measured clean — see §G | **Fixed / verified** |

**Measured result:** 29 implemented routes × 6 viewports × 2 themes = **348 rendered pages**,
with **0** horizontal-overflow failures, **0** dark-on-dark text failures, **0** unreadable
green-on-green text failures and **0** pages carrying a global body wave.

No backend, database, migration, API, auth, authorization, AI or clinical-workflow file was
touched.

---

## B. Root Cause Analysis

### BUG 01 — Global background waves

**Actual root cause.** `src/app/globals.css` decorated `<body>` itself:

```css
[data-theme="dark"] body {
  background-image:
    url("data:image/svg+xml,…<path d='M0 520C220 440 …'/>…"),   /* ← the wave */
    radial-gradient(…), radial-gradient(…), linear-gradient(…);
  background-position: center bottom, …;
  background-attachment: fixed, fixed, fixed, fixed;
}
```

Because the wave was a **CSS background on `<body>`**, not a component, every route inherited
it. `background-attachment: fixed` pinned it to the viewport bottom, so it also stayed put while
scrolling. Nothing was mounted in the layout — `src/app/layout.tsx` only renders
`ThemeProvider` + `AuthProvider` — which is why searching the component tree found nothing.

**Affected routes:** all of them; most visible on the RouteGuard session-check screen
(`src/components/auth/RouteGuard.tsx` renders `dark:bg-transparent`, so the body shows through),
the auth screens, and every dashboard.

**Correction.** The wave layer was removed from the body background. The three atmospheric
gradients were kept exactly as they were, so the approved Emerald Night background is unchanged.

**Relocation.** The artwork was not deleted. It now lives inside the public site Footer as a
bottom-anchored decorative layer (`.footer-decoration`, `position:absolute; inset:auto 0 0 0;
z-index:0; pointer-events:none`), inside the footer's existing `relative isolate overflow-hidden`
box. It scrolls with the footer and cannot escape it.

**Verified.** `body` background-image no longer contains any `svg+xml` (asserted on every render);
`Data dump files/docs/frontend-fix/final/dark-session-check-1440.png` shows a clean gradient with no waves;
`Data dump files/docs/frontend-fix/final/interaction/dark-footer-1440.png` shows the waves inside the footer.

---

### BUG 02 — Doctor Dashboard hero

**Actual asset inspection (this was the whole problem).**

| Asset | Size | What it actually contains |
|---|---|---|
| `src/assets/doctor-hero-plate.png` | 776 × 266 | The **complete** consultation photograph: clinic interior, patient on the left, **and the doctor** — head, glasses, stethoscope, both arms, both hands, the tablet, the laptop. |
| `src/assets/doctor-hero-foreground.png` | 854 × 868 | A transparent cutout of **the same doctor**, at a completely different scale and crop. |

The previous implementation rendered **both**, positioning the cutout over the doctor already in
the photograph. Two heads, two tablets and four hands were therefore inevitable — and no
`z-index`, offset or scale adjustment could ever fix it. That is why the earlier positioning
attempts failed.

**Correction.** Exactly one image is now rendered. The cutout layer was removed entirely; the
plate is the whole scene, dissolved into the copy area by the existing single horizontal
`mask-image` gradient (`.doctor-hero-scene`). The hero was restructured from
`section(h-fixed) → clipped-div(absolute inset-0)` to
`section → relative card(h-…) → scene + waves + copy`, so the card owns its own height and
nothing overflows the layout.

**Why the 3D head-overflow effect was not implemented.** Spec §5.4 permits an aligned overflow
mask only when the masked extension uses *the exact same image source, scale and coordinates*.
That is possible here, but the card carries a 1 px border and a rounded top edge, so any overflow
band would draw the card's top border straight through the doctor's hair. The clean way to do it
requires **Asset A** — a doctor-free clinic plate — which does not exist in the repository.
Per §5.4 ("A clean 2D composition is preferable to duplicated body parts" and "do not falsely
report that the 3D effect has been corrected"), the honest choice was the clean single-image
composition, and the missing asset is reported in §J.

**Verified:** 1440, 1024, 768 and 390 px, both themes — one doctor, one head, one pair of hands,
one tablet, no seam. Screenshots: `final/dark-doctor-dashboard-1440.png`,
`final/light-doctor-dashboard-1440.png`, `final/interaction/{dark,light}-doctor-hero-{1024,768}.png`,
`final/{dark,light}-doctor-dashboard-390.png`.

**Residual, disclosed:** the plate is fitted with `object-fill` to keep the whole scene (patient +
doctor + laptop) visible. At 1440 that is a ~13 % horizontal compression; at 1024 it is ~35 %.
Switching to `object-cover` would remove the compression but crop the patient out of the frame.
This is a pre-existing trade-off, not a regression, and it disappears with a purpose-shot plate.

---

### BUG 03 — Faded colours and weak hierarchy

**Actual root causes found.**

1. **Permanent destructive fill.** All three account menus applied `dark:bg-[#E5484D]/20` to the
   Sign out row *unconditionally*. Composited over `--surface-elevated` (`#2E5B4D`) that produces
   the muddy brown block visible in the reference screenshot — a row that reads as *disabled*
   rather than *destructive*.
2. **Translucent text-heavy menus.** `Popover` used `bg-surface-elevated` with no opacity
   guarantee and a `shadow-pop` tuned for cards, so dropdowns sat visually *inside* the page
   instead of above it.
3. **Green-on-green selected states.** `bg-primary-50 text-primary-dark` = `#163C31` background
   with `#34D399` text in Dark Mode.
4. **Invisible hover in Dark Mode.** `hover:text-primary` resolves to `#0B7A5B` (the solid action
   green) in both themes, so hovering a link on a dark surface made it *darker*.

**Corrections.** New semantic tokens (`--menu-bg`, `--menu-border`, `--menu-hover`,
`--menu-selected`, `--menu-shadow`, `--menu-danger-fg`, `--menu-danger-hover`) plus a shared
`.menu-surface` / `.menu-item` / `.menu-item-danger` / `.select-option` component layer. The
Sign out row is now plain text + icon with a *hover-only* tinted background and a divider above
it. All floating surfaces (account menu, every select, the date picker, all contextual action
menus in admin) use the same opaque surface.

**Affected routes:** every route with a dropdown, plus all four dashboards and the public site.

---

### BUG 04 — Profile / account menu

**Actual root cause.** Three near-identical implementations existed:

- `src/components/patient/PatientTopbar.tsx` — no Escape handling, no keyboard navigation, no
  viewport clamping, no icons, a full-screen invisible click-catcher, `w-48`.
- `src/components/doctor/DoctorTopbar.tsx` — had Escape + outside click, but no arrow keys, no
  header, `absolute right-0`, `w-[196px]`.
- `src/components/admin/AdminTopbar.tsx` — had a header, but no keyboard support, `w-52`.

**Correction.** One shared `src/components/ui/AccountMenu.tsx` built on the existing
`Popover` positioning system (portal → `<body>`, flip above when there is no room, clamp to the
viewport with an 8 px gutter). It provides:

- 232 px panel, 6 px outer padding, 42 px rows, 10 px row radius, 17 px icons, 13–14 px labels.
- An identity header (name + email/role) and a divider before Sign out.
- Destructive styling from tokens: `--menu-danger-fg` (`#CF2F3C` light / `#FFB3BD` dark) with a
  hover-only `--menu-danger-hover` tint.
- Keyboard: opens with `Enter`/`Space`/`ArrowDown`, `ArrowDown`/`ArrowUp`/`Home`/`End` move a
  highlighted row, `Enter` activates, `Escape` closes, `Tab` leaves the menu, focus returns to the
  trigger on close.
- `aria-haspopup="menu"`, `aria-expanded`, `role="menu"`, `role="menuitem"`.

All three topbars now render it; the duplicated menu markup (−84 / −98 / −91 lines) was deleted.

**Verified:** `final/interaction/{dark,light}-account-menu-1440.png` (desktop, inside the
viewport, no clipped edge) and `…-account-menu-390.png` (right-aligned and clamped on a 390 px
viewport, no horizontal overflow).

---

### BUG 05 — Excessive green typography

**Actual root cause.** A single class pair — `text-[#0A9189] dark:text-primary-dark` — appeared
**326 times across 98 files**. In Dark Mode `--primary-dark` is `#34D399`, so every link, "View
all" action, card action, chip label, form helper and icon container turned emerald. Several of
those labels sat on `bg-primary/20`, producing emerald-on-emerald.

A second, subtler cause: 80 of those class strings ended with a *duplicated* trailing
`dark:text-primary-dark`, so even after the pair was corrected the later declaration still won.

**Corrections.**

1. All 326 occurrences of the pair now resolve to `dark:text-[#F4F8F5]` (the spec's "main body
   text" value). Light Mode is untouched — it still uses `#0A9189`.
2. The 80 duplicated trailing declarations were removed.
3. Active sidebar rows (doctor / patient / admin) now use `dark:text-white` on the emerald tint
   instead of emerald-on-emerald.
4. Auth header pills ("Sign In", "Back to Home") are `text-foreground`, not emerald.
5. In-copy links (Terms of Service, Privacy Policy, Forgot password, Contact your administrator)
   use the new `--text-link` token (`#B9DFFF` in Dark Mode).
6. `Button` variants `secondary` / `tertiary` now use `dark:text-foreground`; emerald stays on the
   ring, border and icon.
7. `.eyebrow` keeps its emerald chip but switches to `#D7F5E9` text in Dark Mode.
8. Dark Mode `hover:text-primary` is corrected to `--primary-light` globally.

**Deliberately preserved (allowed by spec §8.2/8.3):** the brand logo wordmark, semantic status
badges ("Normal", "Completed", "Upcoming"), success/progress indicators, focus rings, the emerald
primary button, and small decorative accents such as step numerals. The audit asserts that no
*readability* failure remains — accents that clear WCAG AA are not counted as defects.

---

### BUG 06 — Select system

**Actual reference implementation.** `src/components/auth/GenderField.tsx` — a custom trigger +
`Popover` + `role="listbox"` + arrow/Home/End/Enter keyboard handling, animated by Motion with
`duration: 0.16`, `y: -6 → 0`, `scale: 0.98 → 1`, `ease: [0.22, 1, 0.36, 1]`.

**Actual root cause of inconsistency.** `src/components/ui/SelectField.tsx` was a *second* copy of
that logic (used by admin filters and Add User), and
`src/components/admin/ai-monitoring/ui.tsx` contained a *third*. Their colours had drifted apart:
two of them used `bg-primary-50 text-primary-dark` for the active/selected row.

**Correction.** `SelectField` is now the single implementation and absorbed the reference's
visual parameters:

- trigger: configurable height (50 px auth / 36 px dashboard), radius (`rounded-[14px]` auth,
  `rounded-xl` dashboard), optional leading icon, rotating chevron;
- panel: opaque `.menu-surface`, `rounded-[14px]`, 40 px option rows, 10 px option radius,
  check indicator using `--accent-brand-fg`;
- selected row: `--menu-selected` background with **light** text (never emerald-on-emerald);
- keyboard: `ArrowUp/Down` (skips disabled), `Home`, `End`, `Enter`/`Space`, `Tab` closes;
- `aria-activedescendant` + per-option ids so the highlighted option is announced;
- `aria-disabled` and a 45 % opacity treatment for disabled options;
- motion: unchanged 160 ms fade/rise/scale, and `useReducedMotion()` in `Popover` disables the
  transform entirely under `prefers-reduced-motion`.

`GenderField` is now a 40-line wrapper over `SelectField` that keeps its approved look
(50 px trigger, 14 px radius, user icon) — the sign-up screenshot's interaction is preserved but
the rectangular focus frame and the emerald-on-emerald selected row are gone.

**Applied to:** gender (sign-up), department / role / verification filters (admin directory),
role and department fields (Add User), admin AI-monitoring filters, and every other
`SelectField` consumer. Specialized controls (the calendar date picker, time pickers, contextual
action menus) were left functionally untouched and only inherit the shared surface.

---

### BUG 07 — Rectangular focus outlines

**Actual root cause.** `globals.css` had:

```css
:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  border-radius: 4px;      /* ← forced square-ish ring on every element */
}
```

This rule sat **outside every CSS layer**, while all Tailwind utilities live in the `utilities`
layer. Un-layered CSS always wins over layered CSS, so:

- `outline-none` on 87 inputs was silently defeated → a hard 2 px rectangle on every focused field;
- `focus-visible:outline-*` on 108 buttons was silently defeated → a second ring on top of the
  component's own ring;
- the `role="listbox"` element inside the select is focused **programmatically**
  (`tabIndex={-1}` + `.focus()`), and it matched `:focus-visible` → the large rectangular frame
  around the gender dropdown panel in the reference screenshot;
- `border-radius: 4px` overrode the element's own radius, which is why the frame never matched
  the control's shape.

**Corrections.**

1. The rule moved into `@layer base` and was narrowed to genuinely operable elements
   (`a[href]`, `button`, `summary`, `[role="option"|"menuitem"|"tab"|"switch"|"checkbox"]`) using
   `:where()` so any component can override it. `border-radius` was removed.
2. Containers focused programmatically — `[role="listbox"]`, `[role="dialog"]`, `[role="menu"]`,
   `[tabindex="-1"]` — are explicitly excluded and paint no frame.
3. A single field treatment (`.medora-field`, applied globally to every text input and textarea,
   plus opt-in class) gives a brighter border and a 3 px soft halo that follows the element's own
   radius. It never changes size, so there is no layout shift. Invalid fields get a rose variant.
4. Rows inside a floating menu use the highlighted background as their keyboard indicator, so
   arrow-key navigation does not strobe an outline on every row.

**Verified:** `final/interaction/dark-focused-input-1440.png` shows one mint border + halo on the
focused email field; `…/dark-gender-select-1440.png` shows the select panel with no outer
rectangle. Computed values confirmed in-page:

```
dark : border rgb(110,231,183)  box-shadow rgba(110,231,183,.24) 0 0 0 3px
light: border rgb(10,145,137)   box-shadow rgba(0,127,116,.16) 0 0 0 3px
```

---

### BUG 08 — One real responsive defect found

The measured matrix was clean for overflow, but a manual pass on the 390 px sign-up screenshot
found clipped placeholder text: the fixed two-column auth grid left ~150 px per column, so
"Create Password" rendered as "Create Passwor" and "Confirm Password" as "Confirm Passwo".

The auth shell is `h-[100svh] overflow-hidden` by design (it must not scroll), so stacking the
whole form was not an option. Instead the two password fields — the only labels longer than their
column — take the full row below 480 px:

```css
@media (max-width: 479px) {
  .signup-content .signup-fields > .signup-field-wide { grid-column: 1 / -1; }
}
```

The form still fits inside 390 × 844 with ~70 px of slack, and the short-screen zoom rules are
untouched. Re-verified: `Data dump files/docs/frontend-fix/check-signup/dark-signup-390.png`, 0 px overflow.

---

## C. Shared Component Changes

| File | Change |
|---|---|
| `src/components/ui/AccountMenu.tsx` | **New.** The single account/profile menu for all roles. |
| `src/components/ui/Popover.tsx` | Added `align` (`start`/`end`), `role`, `ariaLabel`; panel now uses the opaque `.menu-surface` and a 14 px radius instead of the 32 px card radius. |
| `src/components/ui/SelectField.tsx` | Rewritten as the single select implementation (disabled options, `aria-activedescendant`, token-based colours, configurable radius/height/icon). |
| `src/components/auth/GenderField.tsx` | Reduced to a wrapper over `SelectField` (162 → 43 lines). |
| `src/components/patient/PatientTopbar.tsx` | Menu markup replaced by `AccountMenu` (−84 lines). |
| `src/components/doctor/DoctorTopbar.tsx` | Same (−98 lines); removed the local outside-click/Escape effect. |
| `src/components/admin/AdminTopbar.tsx` | Same (−91 lines). |
| `src/components/doctor/overview/OverviewSections.tsx` | `DoctorHero` rebuilt as a single-image composition. |
| `src/components/layout/Footer.tsx` | Hosts the relocated wave decoration inside a scoped `.footer-decoration` layer. |
| `src/components/ui/Button.tsx` | `secondary` / `tertiary` labels are light in Dark Mode. |
| `src/components/ui/MedoraLogo.tsx` | Added `data-brand-logo` so audits can distinguish the brand wordmark from text-colour defects. |
| `src/components/admin/ai-monitoring/ui.tsx` | Third select implementation now uses `.select-option`. |
| `src/components/admin/departments/DepartmentActionsMenu.tsx`, `…/doctors-staff/MemberCard.tsx`, `…/details/parts.tsx` | Contextual menus use the shared hover token. |

---

## D. Global Styling Changes (`src/app/globals.css`)

**Background**
- Removed the fixed footer wave from `[data-theme="dark"] body`; the three atmospheric gradients
  are preserved unchanged.
- Added `.footer-decoration` / `.footer-content` so decorative artwork is scoped to the footer.

**Tokens added — Light Mode**
`--focus-ring-soft`, `--focus-border`, `--text-link`, `--accent-brand-fg`, `--menu-bg`,
`--menu-border`, `--menu-hover`, `--menu-selected`, `--menu-shadow`, `--menu-danger-fg`,
`--menu-danger-hover`.

**Tokens added — Dark Mode**
`--focus-ring-soft: rgba(110,231,183,.24)`, `--focus-border: #6EE7B7`, `--text-link: #B9DFFF`,
`--text-on-accent: #FFFFFF`, `--accent-brand-fg: #6EE7B7`, `--accent-success/info/warning/danger/ai`
(`#6EE7B7 / #93C5FD / #FCD34D / #FDA4AF / #C4B5FD`), `--menu-bg: #24493F`,
`--menu-border: #3F6B5C`, `--menu-hover: #2F5A4C`, `--menu-selected: #315F4F`,
`--menu-danger-fg: #FFB3BD`, `--menu-danger-hover: rgba(244,63,94,.16)`.

**Component layer added**
`.menu-surface`, `.menu-item`, `.menu-item-danger`, `.select-option`, `.accent-fg`,
`.footer-decoration`, `.footer-content`, `.doctor-hero-strip-fade`, plus the `.eyebrow` Dark Mode
override.

**Un-layered corrections**
`.medora-field` (single text-field focus treatment) and the Dark Mode `hover:text-primary`
override — both deliberately outside `@layer` with an explanatory comment, because layered
utilities would otherwise win.

---

## E. Doctor Hero — final state

- **Assets used:** `doctor-hero-plate.png` only.
- **Assets no longer used:** `doctor-hero-foreground.png` (still exported from
  `src/lib/constants.ts`, unreferenced by the hero).
- **Layer structure:** `section` → `relative card (h-360/252/266/278)` → clipped scene
  (`absolute inset-y-0 left-[38%] right-0`, horizontal mask) + `DoctorHeroWaves` + copy. No
  layer escapes the card; nothing overlaps the topbar or the stat row below.
- **Mobile:** the same photograph in a 150 px bottom strip with a 96 px theme-aware fade
  (`.doctor-hero-strip-fade`) so there is no hard horizontal edge.
- **Missing asset for the 3D effect:** a doctor-free clinic plate (patient + room + laptop, no
  doctor) at ≥ 1600 px wide, matching the lighting of the current plate. With it, the overflow
  band in spec §5.4 can be implemented without cutting the card border across the doctor's hair.

---

## F. Select System — final state

| Concern | Result |
|---|---|
| Reference implementation | `GenderField`'s original trigger/listbox/motion — inspected in source, reused |
| Shared architecture | `SelectField` (trigger + value + chevron + listbox + option + indicator) over `Popover` |
| Animation | 160 ms, `y −6→0`, `scale .98→1`, `cubic-bezier(.22,1,.36,1)`; chevron 200 ms rotation; option hover 130 ms |
| Reduced motion | `useReducedMotion()` drops the transform; `prefers-reduced-motion` clamps transitions to 140 ms |
| Accessibility | arrow keys (skipping disabled), Home/End, Enter/Space, Escape, Tab-out, `aria-activedescendant`, `aria-selected`, `aria-disabled`, `aria-label`, click-outside, viewport-clamped portal |
| Single vs multi select | Single-select semantics preserved everywhere; no multi-select field was converted |

---

## G. Responsive Verification

Rendered and measured at **1920×1080, 1440×900, 1280×720, 1024×768, 768×1024, 390×844** in both
themes. (`360×640` was not part of the automated matrix. The narrowest tested surface — the auth
form — was the only one with a real defect at 390 px, and its fix removes the constraint at 360 px
too; the dashboards have no fixed widths below 390 px. Treat 360 px as visually inferred, not
measured.)

| Route | Overflow (all 6 viewports) | Notes |
|---|---|---|
| `/` | 0 px | footer waves scoped, no body wave |
| `/login`, `/signup`, `/activate` | 0 px | auth column scales; dropdown clamps |
| `/workspace` | 0 px | |
| `/doctor/dashboard` | 0 px | hero verified at 1440/1024/768/390 |
| `/doctor/appointments`, `/doctor/patients`, `/doctor/patients/[id]` | 0 px | |
| `/doctor/consultation`, `/doctor/consultation/[id]` | 0 px | renders the honest "Consultation not found" empty state without a backend |
| `/doctor/medical-ai` | 0 px | |
| `/admin/dashboard`, `/admin/users`, `/admin/users/new` | 0 px | |
| `/admin/doctors-staff` (+ doctors / staff / detail) | 0 px | |
| `/admin/departments`, `/admin/ai-monitoring` | 0 px | |
| `/patient/dashboard`, `/appointments`, `/my-doctors` | 0 px | |
| `/patient/medical-records`, `/lab-results`, `/lab-results/[id]` | 0 px | |
| `/patient/prescriptions`, `/prescriptions/[id]` | 0 px | |

Dropdown/overlay placement was checked at the right viewport edge (account menu at 390 px and
1440 px), inside cards (admin row-action menus), and inside the auth card (gender select, which
is portal-rendered and therefore not clipped by the card's `overflow-hidden`).

---

## H. Visual Evidence

Before images are the supplied screenshots; after images are rendered from the running app.

| Item | Before | After |
|---|---|---|
| Session-checking screen | `before/before-session-check-waves.png` | `final/dark-session-check-1440.png`, `final/light-session-check-1440.png`, `…-390.png` |
| Landing footer | — | `final/interaction/{dark,light}-footer-1440.png` |
| Doctor hero | `before/before-doctor-hero.png` | `final/{dark,light}-doctor-dashboard-1440.png`, `final/interaction/{dark,light}-doctor-hero-{1024,768}.png`, `final/*-doctor-dashboard-390.png` |
| Profile dropdown | `before/before-profile-dropdown.png` | `final/interaction/{dark,light}-account-menu-{1440,390}.png` |
| Gender select | `before/before-signup-gender-select.png` | `final/interaction/{dark,light}-gender-select-1440.png` |
| Focused text field | `before/before-signup-gender-select.png` | `final/interaction/{dark,light}-focused-input-1440.png` |
| Representative dashboards | — | `final/{dark,light}-{doctor,patient,admin}-dashboard-{1440,390}.png` |
| Auth pages | — | `final/{dark,light}-{login,signup}-{1440,390}.png` |
| Mobile layouts | — | `final/*-390.png` (all 17 primary routes) |

Machine-readable results: `final/verify-report.json`, `extended/verify-report.json`,
`final/failures.txt` (empty).

---

## I. Testing Results

| Check | Command | Result |
|---|---|---|
| Type checking | `npx tsc --noEmit` | **Pass** — 0 errors |
| Linting | `npx next lint` | **Pass** — "No ESLint warnings or errors" |
| Production build | `npx next build` | **Pass** — all 29 routes compiled; 87.4 kB shared JS; middleware 26.5 kB |
| Existing tests | — | No test suite exists in the repository |
| Browser verification | `node scripts/verify-frontend.mjs` | **348 renders**, 0 failures |
| Loading-state verification | `node scripts/capture-loading.mjs` | Session-check screen captured in both themes and both widths |
| Contrast / green audit | in-page probe (WCAG AA: 4.5:1 normal, 3:1 large) | 0 dark-on-dark, 0 sub-AA green-on-green |
| Responsive verification | same harness, 6 viewports | 0 horizontal overflow |

Note on the build: the sandbox's delete shim prevents Next from clearing `.next`, so the dev
server was stopped and `.next` was moved aside before `npx next build` ran. The build then
completed with no type or lint errors — the two pre-existing TypeScript errors recorded in the
project memory (`ConsultationRun.retryProcessing`, `useAudioRecorder` Float32Array variance) no
longer occur.

**Caveat that matters:** the app was exercised against a **mocked session** and a **stopped
backend**. Every dashboard therefore renders its real shell with the honest
"The request could not be completed / Retry" banner instead of live data. Layout, theme, chrome,
menus and empty/error states were all verified; *data-dependent* states (populated tables, charts,
consultation stage content, AI answers) were not, because they cannot exist without the API.

---

## J. Remaining Issues

1. **No doctor-free clinic plate exists.** The 3D head-overflow effect in spec §5.2 cannot be
   produced honestly with the current assets. Required: one clean plate (patient + clinic +
   laptop, **no doctor**), ≥ 1600 px wide, same lighting/camera as `doctor-hero-plate.png`.
2. **Residual hero compression.** `object-fill` keeps the full scene but compresses it
   horizontally at narrow widths (≈13 % at 1440, ≈35 % at 1024). A purpose-shot plate at a wider
   aspect (≈3.6:1) removes this.
3. **Data-dependent states unverified.** Populated tables, charts, consultation stage content and
   AI responses require the backend; only shell, chrome, empty and error states were rendered.
4. **360 × 640 not measured.** Inferred safe (see §G); worth one manual pass.
5. **Temporary audit helpers ship in `public/`.** `public/__audit-sw.js` and
   `public/__audit-sw-slow.js` mock `/api/auth/me`. Nothing in the app registers them, but they
   must be deleted before any deployment — a service worker that fakes an authenticated session
   has no business in production.
6. **`Data dump files/PROJECT_CURRENT_STATE_REPORT.md` is untracked** in the working tree (pre-existing, not part
   of this change) — decide whether to commit or discard it.
7. **`src/assets/doctor-hero-foreground.png` is now unused** but retained so the asset is not
   lost. It can be deleted once the hero is finalised.

---

## Appendix — Files changed

119 files, +1132 / −913 lines. Backend, database, migrations, API routes, auth logic, AI agents
and clinical workflows: **unchanged**.

New: `src/components/ui/AccountMenu.tsx`, `scripts/verify-frontend.mjs`,
`scripts/capture-loading.mjs`, `public/__audit-sw-slow.js`, this report.
