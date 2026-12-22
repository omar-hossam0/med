"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useBeforeUnload } from "@/lib/hooks/useBeforeUnload";

/**
 * Scoped unsaved-work guard for the Doctor portal.
 *
 * It covers the two navigations the App Router exposes to a client component:
 *
 *   1. Full page unload (refresh, closing the tab, typing a new URL) through
 *      `beforeunload`.
 *   2. In-app navigation through any `<a>` / `<Link>` inside the doctor shell,
 *      caught once at the shell root instead of at every link. Modifier
 *      clicks, new-tab links, downloads, external origins and same-page links
 *      are left alone.
 *
 * Programmatic `router.push` calls that could leave unsaved work ask
 * `confirmLeave()` explicitly before navigating. Browser Back/Forward is not
 * intercepted; the completion report documents that limitation honestly.
 */

type Guard = { active: boolean; message: string };

type GuardContextValue = {
  setGuard: (id: string, guard: Guard | null) => void;
  confirmLeave: () => boolean;
};

const UnsavedWorkContext = createContext<GuardContextValue | null>(null);

export function UnsavedWorkProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Map<string, Guard>());
  const [activeCount, setActiveCount] = useState(0);

  const recount = useCallback(() => {
    let next = 0;
    for (const guard of guards.current.values()) {
      if (guard.active) next += 1;
    }
    setActiveCount((current) => (current === next ? current : next));
  }, []);

  const setGuard = useCallback(
    (id: string, guard: Guard | null) => {
      if (guard && guard.active) guards.current.set(id, guard);
      else guards.current.delete(id);
      recount();
    },
    [recount],
  );

  const confirmLeave = useCallback(() => {
    const active = [...guards.current.values()].filter((guard) => guard.active);
    if (active.length === 0) return true;
    const message = active.map((guard) => guard.message).join("\n\n");
    return window.confirm(`${message}\n\nLeave without saving?`);
  }, []);

  useBeforeUnload(activeCount > 0);

  const onClickCapture = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }
      if (!confirmLeave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [confirmLeave],
  );

  const value = useMemo<GuardContextValue>(
    () => ({ setGuard, confirmLeave }),
    [setGuard, confirmLeave],
  );

  return (
    <UnsavedWorkContext.Provider value={value}>
      <div className="contents" onClickCapture={onClickCapture}>
        {children}
      </div>
    </UnsavedWorkContext.Provider>
  );
}

/** Register a piece of unsaved work while `active` is true. */
export function useUnsavedWork(active: boolean, message: string) {
  const context = useContext(UnsavedWorkContext);
  const id = useId();

  useEffect(() => {
    if (!context) return;
    context.setGuard(id, active ? { active: true, message } : null);
    return () => context.setGuard(id, null);
  }, [context, id, active, message]);
}

/** Ask before a programmatic navigation that could discard unsaved work. */
export function useUnsavedWorkGuard(): { confirmLeave: () => boolean } {
  const context = useContext(UnsavedWorkContext);
  return useMemo(
    () => ({ confirmLeave: context ? context.confirmLeave : () => true }),
    [context],
  );
}
