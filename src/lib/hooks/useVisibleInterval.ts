"use client";

import { useEffect, useRef } from "react";

/**
 * Run `callback` on an interval only while the tab is visible and the previous
 * run has finished. Returns nothing — the caller owns the work.
 *
 * Used by the waiting queue and the dashboard so a receptionist check-in shows
 * up without the doctor pressing refresh, without overlapping requests and
 * without polling a background tab.
 */
export function useVisibleInterval(
  callback: () => void | Promise<unknown>,
  intervalMs: number,
  enabled = true,
) {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        await saved.current();
      } finally {
        busy = false;
      }
    };
    const id = window.setInterval(() => void tick(), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, enabled]);
}
