import type { Transition } from "motion/react";

/**
 * Reusable animation presets for the Admin "Add New User" stepper and the
 * confirmation dialog. Kept in the existing `transitions` folder so motion
 * values stay centralized (consistent with the sidebar/route transitions).
 */
export const STEP_TRANSITION: Transition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1],
};

export const MODAL_TRANSITION: Transition = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1],
};

/** Directional slide + fade for step changes. */
export const stepMotion = (direction: number) => ({
  initial: { opacity: 0, x: direction >= 0 ? 16 : -16 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: direction >= 0 ? -16 : 16 },
  transition: STEP_TRANSITION,
});

/** Subtle fade + scale-in for the centered confirmation dialog. */
/**
 * Dialog panels zoom in from slightly below the scrim rather than fading in
 * place: the depth cue is what makes the panel read as "on top of" the page
 * instead of replacing it.
 */
export const modalMotion = {
  initial: { opacity: 0, scale: 0.93, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: 4 },
  transition: MODAL_TRANSITION,
};
