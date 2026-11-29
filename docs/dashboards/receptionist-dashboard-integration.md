# Receptionist / staff dashboard — integration gaps and actions

**Scope:** the only existing page, `src/app/workspace/page.tsx`.
**Scope boundary:** work is limited to pages that already exist. Controls and navigation items that display "coming soon" are excluded and left unchanged. No new pages or navigation destinations are proposed.
**Goal:** keep the single existing page correct, honest and connected to the live session.
**Status:** backend-first. The staff API is complete; no operational frontend pages exist yet.

## In-scope page

| Route | Current source | Live endpoint |
|---|---|---|
| `/workspace` | `useAuth` → `GET /api/auth/me` | already connected |

## Current state

- `/workspace` is a guarded account-status card showing name, email, role and status, with sign-out and a link back to the landing page. It states that the staff workspace is not available yet. It does not display a "coming soon" control.
- `src/lib/role-home.ts` sends `receptionist` to `/workspace` and `doctor` to `/doctor/dashboard`, but the `/workspace` guard currently allows both roles.
- `src/lib/api/staff.ts` does not exist and no `/api/staff/*` call is made, because there is no existing page that could consume it.
- The backend exposes 13 staff endpoints (`/me`, `/dashboard`, `/patients/:id`, appointment list/detail, schedule, notes, confirm, check-in, start, complete, no-show, proposal booking), all requiring `appointments.manage`.

## What is missing within scope

| # | Gap | Affected file |
|---|---|---|
| 1 | The doctor role still has a valid path to `/workspace`, contradicting the role-home mapping | `src/app/workspace/page.tsx` |
| 2 | No page-level data integration work exists: the only page already reads the live session | — |
| 3 | Placeholder copy must remain accurate while no operational staff pages exist | `src/app/workspace/page.tsx` |

## Required actions

1. Restrict the `/workspace` guard to `["receptionist", "staff"]` so a doctor session is redirected to `/doctor/dashboard` by `src/lib/role-home.ts`.
2. Keep the account-status fields bound to `useAuth` (`/api/auth/me`) and keep the existing sign-out and back-to-home actions; do not introduce fixture data on this page.
3. Keep the "workspace not available" wording unchanged and do not add links to pages that have not been created.
4. Verify: receptionist sign-in → `/workspace` shows live name, email, role and status; doctor sign-in → `/doctor/dashboard`.

## Definition of done

The one existing page is guarded by the correct role, shows live session data, and contains no links to non-existent pages.

## Excluded from this plan

Creating a front-desk overview, appointment queue, appointment detail, patient lookup, proposal-booking screen, staff API client, shared providers or notification UI all require new pages or new navigation destinations. They are out of scope under the current instruction. Existing "coming soon" controls, if any, remain unchanged.

**Reference:** `Backend/routes/staffRoutes.js` (endpoint and permission list), `docs/FRONTEND_API_HANDOFF.md` (client conventions).
