# PATIENT PROFILE & SETTINGS — IMPLEMENTATION REPORT

**Date:** 30 November 2026
**Scope:** two new patient pages (`/patient/profile`, `/patient/settings`) + navigation
**Backend:** unchanged — no file under `Backend/` was touched

---

## 1. Implemented routes

| Route | File | Type |
|---|---|---|
| `/patient/profile` | `src/app/patient/profile/page.tsx` | server page → `ProfileModule` (client) |
| `/patient/settings` | `src/app/patient/settings/page.tsx` | server page → `SettingsModule` (client) |

Both render inside the existing patient layout (`src/app/patient/layout.tsx`), so they
inherit the real sidebar, topbar, search, notification bell, account menu, page-transition
wrapper, `PatientDataProvider`, `ThemeProvider` and `RouteGuard`. No second shell.

---

## 2. Components created or reused

### Created

| File | Contents |
|---|---|
| `src/components/patient/profile/ProfileCards.tsx` | `ProfileHero`, `PersonalInformationCard`, `ProfileCompletionCard` + `ProgressRing`, `AccountSummaryCard`, `EmergencyContactCard`, `HealthcareInfoCard`, shared `CardHeading` / `FieldRow` |
| `src/components/patient/profile/ProfileModule.tsx` | read/edit orchestration, validation, save, completion maths, toast |
| `src/components/patient/settings/SettingsCards.tsx` | `SettingsCard`, `PreferenceSwitch`, `SettingsRow`, `SettingsNote`, `PreferenceValue`, `ThemePreviewCard` + `MiniDashboard` |
| `src/components/patient/settings/SettingsModule.tsx` | the five settings cards |

### Reused (not re-implemented)

| Existing | Used for |
|---|---|
| `Avatar` (`components/patient/ui`) | initials avatar in the hero — no fake portrait |
| `SelectField` (`components/ui/SelectField`) | Gender in edit mode (the shared animated Select) |
| `ErrorPanel` (`components/patient/states`) | profile load failure + retry |
| `useTheme` (`components/theme/ThemeProvider`) | Appearance cards — same global state as the topbar toggle |
| `useAuth` (`lib/auth-context`) | identity, role, `created_at`, `status`, `logout()` |
| `usePatientData` (`lib/patient/PatientDataProvider`) | profile, loading, error, `refresh`, `setProfile` |
| `patientApi` (`lib/api/patient`) | profile read/update |
| `cn` (`lib/cn`) | class composition |

---

## 3. Design references used

- **Primary reference (light + responsive sheet):** page composition, two-column grid,
  hero banner, card order, Settings 2+2+1 layout, theme tiles, notification rows,
  privacy/preferences/session cards, mobile stacking.
- **Secondary reference (dark sheet + asset board):** palette swatches, primary/secondary
  button treatment, `Patient` role badge, `Active` status badge, 38×22 toggle, 85% ring,
  dark-mode surfaces.

Both were used as *composition guides only*. Nothing is a screenshot slice; every element is
a real component. The Medora logo is the existing `MedoraLogo` in the sidebar, untouched.

Where the references conflicted with Medora, Medora won:
- Reference dark sheet uses `#0B2E29 / #1F4244 / #0B8B65`; the app keeps its approved
  Emerald Night tokens (`--surface`, `--border`, `--foreground`…).
- Reference says "Dark Mode — Coming soon"; Medora already ships Dark Mode, so the tile is
  fully functional.
- Reference shows a camera badge on the avatar; there is no upload capability, so it is
  omitted rather than faked.

---

## 4. Actual API integrations

| Method | Endpoint | Used by |
|---|---|---|
| `GET` | `/api/auth/me` | `useAuth` → name, role, status, `created_at` |
| `GET` | `/api/patient/profile` | `PatientDataProvider` → profile fields |
| `PATCH` | `/api/patient/profile` | Save Changes (allowlist: `date_of_birth`, `phone`, `gender`) |
| `POST` | `/api/auth/logout` | Sign Out (existing `logout()`; clears user + redirects) |
| `GET` | `/api/notifications` | bell/unread badge in the shared topbar (unchanged) |

No new API client, no duplicate endpoint, no new backend surface. CSRF and session
handling come from the shared `request()` transport.

---

## 5. Supported profile fields

| Field | Display | Editable | Source |
|---|---|---|---|
| Full Name | yes | **no** — rejected by the API | `profile.full_name` |
| Email | yes | **no** — rejected by the API | `profile.email` |
| Phone Number | yes | **yes** | `profile.phone` → `PATCH` |
| Date of Birth | yes | **yes** | `profile.date_of_birth` → `PATCH` |
| Gender | yes | **yes** | `profile.gender` → `PATCH` |

Missing values render `Not provided` (never a placeholder identity).

---

## 6. Supported settings functionality

| Control | Behaviour |
|---|---|
| Light / Dark theme tiles | Writes to the global `ThemeProvider`; persists to `medora-theme`; stays in sync with the topbar toggle |
| Sign Out | Calls the existing `logout()` → `POST /api/auth/logout`, clears the cached user, redirects to `/login` |

That is the complete list. Nothing else on the Settings page persists.

---

## 7. Unsupported settings functionality (and how it is presented)

| Control | Why unavailable | Presentation |
|---|---|---|
| 4 notification preference switches | No preference table/endpoint — only retrieval, unread count and mark-read exist | `role="switch"` rendered **disabled**, muted rows, note: "Medora does not store notification preferences yet…" |
| Password → Change | No password-change endpoint (only invitation activation) | Button **disabled** with title + note |
| Two-Factor Authentication | No 2FA implementation | Switch **disabled**, description "Not available in Medora yet" |
| Data & Privacy | No privacy destination exists | Row is non-interactive (chevron is decorative, not a link) |
| Language | No localisation system | Read-only value `English (US)` + "Medora is currently English-only" |
| Time Zone | Scheduling policy is server-side (`Africa/Cairo`) | Read-only `Clinic time (Africa/Cairo)` + explanation |
| Date Format | No user formatting preference | Read-only `Mar 15, 1990` + explanation |
| Sign Out of All Devices | No revoke-all-sessions API | Button **disabled**, destructive styling, explicit note |
| Emergency contact | No table/endpoint | Three rows show `Not recorded`, no Save/Edit action, note explains it is not stored |
| Quick Healthcare Info (blood type / allergies / conditions) | No patient-authorized endpoint exposes these | All three `Not recorded` + footnote: *"'Not recorded' means no entry exists in your record. It is not a clinical finding."* |
| Profile photo upload | No storage | Camera badge omitted |

Every unavailable control is `disabled` at the DOM level, so it cannot be tab-focused and
cannot report a false success.

---

## 8. Explanation of unavailable controls

Disabled is used instead of hidden because the reference layout expects the row to exist;
hiding them would leave the cards structurally incomplete. Each disabled group carries a
one-sentence reason in the card footer, so a patient can tell "not built yet" from "broken".

The distinction that matters clinically is in Quick Healthcare Info: `Not recorded` is
never phrased as "no allergies" / "no chronic conditions", because an empty record is not a
negative finding.

---

## 9. Profile completion calculation

The backend is authoritative. `authService`/`patientService` set `profile_completed_at`
only when **phone, date of birth and gender** are all present, and the API returns
`completed: boolean`.

```
percent = round(present(phone, date_of_birth, gender) / 3 × 100)
completed = profile.completed || present === 3
```

So the ring reads 0 / 33 / 67 / 100. Full name and email are **not** counted — they are
always present and the backend does not require them for completion. Missing items are
listed as chips ("Phone number", "Date of birth", "Gender") with guidance text.

The ring animates with a 700 ms `stroke-dashoffset` transition and is disabled under
`prefers-reduced-motion`.

---

## 10. Light Mode

Page background from the existing shell (`#F6FAFA`). Cards are white with `#E6EFEE`
borders and the same soft shadow used by the rest of the dashboard. Headings `#0F2D4A`,
secondary text `#5B6B7C`, muted `#8A99A8`, primary action `#0A9189`. The hero uses a
mint gradient (`#F2FCF9 → #DCF4EE`) with a contained bottom wave. No new palette was
introduced — every value already exists in the patient dashboard.

---

## 11. Dark Mode

All colours come from the existing tokens (`dark:bg-surface`, `dark:border-border`,
`dark:text-foreground`, `dark:text-foreground-secondary`, `dark:text-foreground-muted`,
`dark:bg-primary/20`). The hero uses `#1F4238 → #2E5B4D`, matching the approved elevated
emerald surfaces. Verified: headings are near-white, secondary text stays legible,
disabled switches read as disabled, the destructive button uses rose on a rose tint, and
the progress ring switches to `#6EE7B7`. No black-on-emerald text and no emerald body
copy.

---

## 12. Responsive layout behaviour

| Width | Profile | Settings |
|---|---|---|
| ≥1024 px | 2 columns (`1.5fr / 1fr`): Personal Info left; Completion + Account Summary right; Emergency + Healthcare second row | 2×2 grid, Session & Account full width |
| 768–1023 px | single column, cards stacked in reference order | single column |
| <768 px | hero stacks (avatar/name, then full-width Edit Profile); field labels sit above values | single column; theme tiles stay 2-up; switches stay right-aligned |

Labels/values switch from a `150px` label column to stacked on `sm`. No fixed widths, no
CSS zoom, natural page scroll.

**Measured:** 32 renders (2 pages × 2 themes × widths 360/390/430/768/1024/1280/1440/1920)
→ **0 with horizontal overflow**.

---

## 13. Navigation changes

| Location | Before | After |
|---|---|---|
| Sidebar → Account → Profile | `comingSoon("Profile")` | `/patient/profile` (active state via existing pathname match) |
| Sidebar → Account → Settings | `comingSoon("Settings")` | `/patient/settings` |
| Topbar account dropdown → Profile | `comingSoon("Profile")` | `router.push("/patient/profile")` |
| Topbar account dropdown → Settings | `comingSoon("Settings")` | `router.push("/patient/settings")` |

The sidebar structure, item order, icons and the "Need Help?" card are unchanged. The
dropdown still uses the shared `AccountMenu` (no duplicate menu) and its Sign Out path is
untouched.

---

## 14. Files created and modified

**Created**

```
src/app/patient/profile/page.tsx
src/app/patient/settings/page.tsx
src/components/patient/profile/ProfileCards.tsx
src/components/patient/profile/ProfileModule.tsx
src/components/patient/settings/SettingsCards.tsx
src/components/patient/settings/SettingsModule.tsx
scripts/capture-profile-settings.mjs          (screenshot harness)
docs/patient-profile-settings/*.png           (9 screenshots)
```

**Modified**

```
src/components/patient/PatientSidebar.tsx     +href on the two account items
src/components/patient/PatientTopbar.tsx      router.push for Profile/Settings
src/lib/api/patient.ts                        UpdateProfilePayload.gender now allows null
public/__audit-sw.js                          temporary harness routes (not app code)
```

No other patient page was touched in this pass.

---

## 15. TypeScript

```
npx tsc --noEmit
→ 0 errors
```

---

## 16. ESLint

```
npx next lint
→ ✔ No ESLint warnings or errors
```

---

## 17. Production build

```
npx next build
→ ✓ Compiled successfully
  ○ /patient/profile     10.6 kB   151 kB
  ○ /patient/settings    7.15 kB  94.5 kB
  (all 31 routes built, 0 errors)
```

---

## 18. Browser checks actually performed

Screenshots were captured in headless Chrome via CDP, with the **read-only patient
endpoints intercepted at the network layer** (`Fetch.fulfillRequest`) so the pages could
render without a live session. This verifies layout, theme and responsiveness — **not**
the live backend.

| Check | Result |
|---|---|
| Profile — Light 1440 | ✅ `profile-light-1440.png` |
| Profile — Dark 1440 | ✅ `profile-dark-1440.png` |
| Settings — Light 1440 | ✅ `settings-light-1440.png` |
| Settings — Dark 1440 | ✅ `settings-dark-1440.png` |
| Profile — Light 390 | ✅ `profile-light-390.png` |
| Profile — Dark 390 | ✅ `profile-dark-390.png` |
| Settings — Light 390 | ✅ `settings-light-390.png` |
| Settings — Dark 390 | ✅ `settings-dark-390.png` |
| Edit mode (clicked Edit Profile) | ✅ `profile-edit-light-1440.png` — inputs, gender Select, Save/Cancel bar |
| Horizontal-overflow sweep (8 widths × 2 themes × 2 pages) | ✅ 32 renders, 0 overflow |
| Sidebar active state | ✅ visible in both screenshots |

**Not performed:** a real authenticated session against the running backend, a real
`PATCH /api/patient/profile` round-trip, and a real `POST /api/auth/logout`. Those require
credentials I do not have, and creating an account would write to the development
database without authorisation.

---

## 19. Remaining limitations

1. **No live-session verification.** Types, lint, build, layout and responsiveness are
   verified; the authenticated round-trip is not.
2. **Profile photo** — no storage, so the hero always uses initials. Adding upload needs a
   backend capability that does not exist.
3. **Emergency contact** — no table. The card is honest but inert.
4. **Quick Healthcare Info** — no patient-authorized endpoint exposes blood type, allergies
   or conditions. If one is added, `HealthcareInfoCard` is the single place to wire it.
5. **Settings persistence** — only the theme and Sign Out persist. Everything else is
   disabled by design.
6. **Profile completion** — 3 required fields means a patient with name + email can read
   0%. That is the backend's definition, not a UI choice; changing it would require a
   backend decision.
7. **`public/__audit-sw.js`** is a temporary harness file that mocks read-only endpoints.
   It is not registered by the app but must be deleted before deployment.

---

## 20. RAG confirmation

No file under `midecalRag/` was opened or modified. No FastAPI, Qdrant, FastEmbed,
embedding, LLM, agent or `/api/reference` call was added. Neither page touches any AI
service; both work with every AI component offline.
