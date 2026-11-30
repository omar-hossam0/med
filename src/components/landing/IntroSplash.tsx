"use client";

import { useCallback, useEffect, useState } from "react";
import { MedoraLogo } from "@/components/ui/MedoraLogo";

/**
 * Medora intro — a short title sequence that plays before the landing page.
 *
 * Timeline (5.2 s, skippable from the first frame):
 *   0.00  opaque field + loader ring (nothing behind it can show through)
 *   0.45  field layers settle, letterbox bars close in
 *   0.45  three rings implode toward the centre
 *   1.10  the mark is wiped in, then a light sweep crosses it
 *   1.60  the ECG trace draws, with a playhead running along it
 *   2.30  the hairline rule opens, the tagline rises
 *   3.30  hold
 *   4.40  the whole frame lifts away
 *
 * Why the guard is written the way it is:
 *   `reactStrictMode` is on, so React runs every effect twice on mount
 *   (mount → unmount → mount). A flag set inside the effect body is therefore
 *   already `true` on the second run and the intro would hide itself before it
 *   ever painted. The flag is only set when the sequence actually *finishes*,
 *   so both StrictMode passes agree and the intro always plays.
 *
 *   It lives at module scope, which resets on a full reload (so a refresh
 *   replays the intro) but survives client-side navigation (so coming back to
 *   `/` from inside the app does not replay it).
 *
 * Everything is CSS on `opacity` / `transform` / `clip-path`; there is no JS
 * frame loop and no new dependency. The exit is a CSS animation with
 * `fill-mode: forwards`, so the panel hides itself even if JS never runs.
 */
const TOTAL_MS = 5200;

let hasPlayed = false;

/** Radial burst: angle (deg), travel (px), delay (ms), size (px). */
const PARTICLES = [
  { a: -90, r: 210, d: 620, s: 5 },
  { a: -58, r: 176, d: 760, s: 3 },
  { a: -30, r: 238, d: 690, s: 6 },
  { a: -4, r: 188, d: 820, s: 3 },
  { a: 22, r: 218, d: 660, s: 5 },
  { a: 48, r: 164, d: 800, s: 3 },
  { a: 76, r: 244, d: 720, s: 6 },
  { a: 100, r: 192, d: 850, s: 3 },
  { a: 126, r: 224, d: 680, s: 5 },
  { a: 152, r: 168, d: 810, s: 3 },
  { a: 180, r: 234, d: 740, s: 6 },
  { a: 208, r: 180, d: 870, s: 3 },
  { a: 236, r: 214, d: 700, s: 5 },
  { a: 262, r: 162, d: 830, s: 3 },
  { a: 290, r: 240, d: 760, s: 5 },
  { a: 318, r: 186, d: 890, s: 3 },
];

export function IntroSplash() {
  const [done, setDone] = useState(false);

  const finish = useCallback(() => {
    hasPlayed = true;
    setDone(true);
    const root = document.documentElement;
    root.classList.remove("intro-lock");
    root.style.removeProperty("--intro-sbw");
  }, []);

  useEffect(() => {
    // Older builds stored a "seen" flag; clear it so returning visitors are not
    // permanently skipped.
    try {
      window.sessionStorage.removeItem("medora-intro");
    } catch {
      /* ignore */
    }
    document.documentElement.removeAttribute("data-intro");

    if (hasPlayed) {
      setDone(true);
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      hasPlayed = true;
      setDone(true);
      return;
    }

    const root = document.documentElement;

    // Reserving the scrollbar width keeps the page from jumping sideways when
    // the intro releases the scroll lock.
    const scrollbar = window.innerWidth - root.clientWidth;
    if (scrollbar > 0) root.style.setProperty("--intro-sbw", `${scrollbar}px`);

    root.classList.add("intro-lock");

    const timer = window.setTimeout(finish, TOTAL_MS);

    // Any deliberate action skips the rest of the sequence.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") finish();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      root.classList.remove("intro-lock");
      root.style.removeProperty("--intro-sbw");
    };
  }, [finish]);

  if (done) return null;

  return (
    <div className="mintro" data-theme="dark" role="presentation" aria-label="Medora is starting">
      {/* Letterbox — the frame that makes it read as film rather than a loader */}
      <span className="mintro-bar mintro-bar--top" aria-hidden />
      <span className="mintro-bar mintro-bar--bottom" aria-hidden />

      {/* Moving field: aurora, grid, grain, vignette */}
      <span className="mintro-field" aria-hidden>
        <span className="mintro-aurora" />
        <span className="mintro-grid" />
        <span className="mintro-grain" />
        <span className="mintro-vignette" />
      </span>

      {/* Feedback from the very first painted frame. */}
      <span className="mintro-loader" aria-hidden />

      <div className="mintro-stage">
        <span className="mintro-halo" aria-hidden />

        {/* Rings imploding toward the mark */}
        <span className="mintro-rings" aria-hidden>
          <span className="mintro-ring" style={{ ["--d" as string]: "450ms" }} />
          <span className="mintro-ring" style={{ ["--d" as string]: "640ms" }} />
          <span className="mintro-ring" style={{ ["--d" as string]: "830ms" }} />
        </span>

        {/* Particles leaving the mark */}
        <span className="mintro-burst" aria-hidden>
          {PARTICLES.map((particle, index) => (
            <span
              key={index}
              className="mintro-particle"
              style={{
                ["--a" as string]: `${particle.a}deg`,
                ["--r" as string]: `${particle.r}px`,
                ["--d" as string]: `${particle.d}ms`,
                ["--s" as string]: `${particle.s}px`,
              }}
            />
          ))}
        </span>

        <div className="mintro-mark">
          <MedoraLogo variant="primary" height={78} priority alt="Medora" />
          <span className="mintro-sweep" aria-hidden />
        </div>

        <div className="mintro-trace-wrap">
          <svg className="mintro-trace" viewBox="0 0 260 44" fill="none" aria-hidden="true">
            <path
              d="M2 26h46l8-11 7 22 8-29 8 18h24l7-8 6 8h46l7-11 6 22 7-11h72"
              pathLength={300}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="mintro-playhead" aria-hidden />
        </div>

        <span className="mintro-rule" aria-hidden />

        <p className="mintro-tagline">Smarter healthcare, one clean record at a time.</p>
      </div>

      <span className="mintro-progress" aria-hidden>
        <span className="mintro-progress-fill" />
      </span>

      <button type="button" className="mintro-skip" onClick={finish}>
        Skip intro
      </button>
    </div>
  );
}
