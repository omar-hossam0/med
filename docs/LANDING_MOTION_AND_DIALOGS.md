# Landing motion + dialog scrim

> **Updated:** the intro now plays on **every page load** (refresh always shows it), and
> the 3D section is a rotating **record cube** instead of a card fan. See §1 and §2.

## 1. Intro (first visit per session)

`src/components/landing/IntroSplash.tsx` + the `.medora-intro*` block in `globals.css`.

| Time | What happens |
|---|---|
| 0.0s | Deep emerald field fades in, brand glow grows |
| 0.22s | Medora logo lands (scale + blur-out) |
| 0.70–1.26s | Three rings expand out of the mark |
| 0.90–1.20s | 14 glowing particles radiate outward at their own angles |
| 1.90–3.05s | ECG trace draws under the logo |
| 3.10s | Tagline fades up |
| 4.70–5.40s | Whole stage lifts and fades, landing page revealed |

- **Plays on every full page load** — a module-level `playedThisPageLoad` flag resets on
  reload but survives client-side navigation, so a refresh always replays it while moving
  back to `/` from inside the app does not. The old `sessionStorage` gate was removed (it
  was why the intro "stopped working" after the first visit).
- **Skippable**: a "Skip intro" button from 0.9s, plus Escape / Enter / Space.
- **Self-terminating**: the exit is a CSS animation with `fill: forwards`, so it hides
  even if JavaScript never runs.
- `prefers-reduced-motion` skips it entirely.
- Scroll is locked only while it is on screen and always released; the component bails
  out *before* locking if the guard already marked the session.

## 2. Landing 3D stage — three strands become one record

`src/components/landing/CareFlowSection.tsx` + the `.helix*` block.

The shape carries the argument. Three filaments start apart at the bottom, spiral up,
and fuse into one column capped by the approval seal:

| Strand | Meaning | Colour |
|---|---|---|
| 1 | live consultation | teal |
| 2 | machine draft | violet |
| 3 | doctor's decision | emerald |

Geometry is computed in JSX, not CSS: each dot sits on a helix whose radius collapses
(`R * (1-t)^1.7`), which is what makes the three strands actually meet instead of running
parallel. Opacity and size also climb with `t`, so the base is faint and wide and the top
is bright and unified — resolution, drawn.

- Direction is the point: a sphere or a cube is a shape with no destination. This one has one.
- Dots are static transforms; a single keyframe rotates the group. No WebGL, no dependency.
- Node `top` is inline (px), `transform` only carries x/z — do not move y into the transform.
- Light mode needs its own dot colours (teal #0d9488 / violet #7c3aed) and a much weaker
  aura; the dark palette looks like a green cloud on white.
- Pauses on hover/focus and when off screen via IntersectionObserver.

## 3. Intro gotcha (read before touching IntroSplash)

`reactStrictMode: true` runs every effect twice (mount -> unmount -> mount). A "have I
played?" flag set inside the effect body is therefore already true on the second pass and
the intro hides itself before it ever paints — which is exactly the bug that made it
invisible. The flag (`hasPlayed`) is set **only in `finish()`**, after the sequence really
ends, so both StrictMode passes agree.


`src/components/landing/CareFlowSection.tsx` + the `.rcube*` block.

A 248px translucent cube spins on two axes (`perspective: 1200px`, `preserve-3d`,
`translateZ(124px)` per face). Each face carries one stage of the record:

| Face | Content | Colour |
|---|---|---|
| front | heartbeat waveform | emerald |
| right | draft transcript lines | violet |
| back | approval seal | green |
| left | data grid | blue |
| top / bottom | glass gradient | teal |

A pulsing core sits inside, so you see it through the glass. The story is carried by the
rotation: the approval seal only appears when the back face comes round.

- One CSS keyframe drives the spin; pauses on hover/focus and when off screen.
- Light mode uses bright glass (`rgba(255,255,255,.88)` → tinted), dark mode uses the
  emerald glass — separate `[data-theme="dark"]` overrides.
- Below 640px the cube shrinks to 170px and uses a shorter perspective.
- `prefers-reduced-motion` freezes it at a readable three-quarter view.

**Do not go back to a 120° orbit or a card fan** — an orbit only ever shows one face
(`backface-visibility` hides the rest), and cards in 3D are still cards.

## 3. Dialog scrim (the "green/blue page" fix)

The cause: **12 dialogs** painted a fully opaque `bg-[#0F2D4A]` (light) / `bg-surface-elevated`
(dark) layer with only a 2px blur, so opening any dialog replaced the page with a solid block.

Fix — one shared `.modal-scrim` class in `globals.css`:

```css
.modal-scrim {
  background-color: rgb(9 38 40 / 0.34);
  backdrop-filter: blur(10px) saturate(115%);
}
[data-theme="dark"] .modal-scrim { background-color: rgb(4 18 15 / 0.58); }
```

Applied to: `ModalShell`, `ActionDialog`, `ConfirmDialog`, `DeactivateConfirmDialog`,
`EditDepartmentModal`, `AddDepartmentModal`, `ManageDoctorsModal`, `ManageServicesModal`,
`RescheduleSuccessDialog`, `SideDrawer`, `LabReportPanel`, `MedicationDrawer`,
`PrescriptionsDialogs`.

`modalMotion` now zooms from `scale(0.93)` + 8px offset instead of `0.97`, so the panel
reads as coming toward the viewer over a blurred page.

Under `prefers-reduced-motion` the blur is dropped and the scrim is simply darker
(blur is a visual effect, not motion, but it costs paint on low-end devices).

## 4. Verification

`tsc` 0 errors · `next lint` clean · `next build` pass (`/` = 9.71 kB, 115 kB First Load) ·
overflow sweep 0 at 360/390/768/1024/1440/1920 · screenshots in `docs/landing-motion/`
and `docs/final-patient/`.
