"use client";

import { useEffect } from "react";

/**
 * Warn before a full page unload (refresh, tab close, typed URL) while the
 * component holds unsaved work.
 *
 * Next.js App Router client navigation does not fire `beforeunload`, so
 * in-app links and programmatic navigation are guarded separately.
 */
export function useBeforeUnload(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [active]);
}
