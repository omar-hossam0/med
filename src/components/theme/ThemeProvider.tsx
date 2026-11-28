"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { toggleTheme, type Theme, getSavedTheme, saveTheme, DEFAULT_THEME } from "@/lib/theme";

/**
 * ThemeProvider — single global theme state for Medora.
 *
 * - Defaults to Light Mode.
 * - Restores the saved preference from localStorage after hydration.
 * - Applies `data-theme="light" | data-theme="dark"` to `<html>`.
 * - Never reads OS preferences; Light Mode is always the default.
 * - Hydration-safe: renders Light Mode on the server, then syncs to saved
 *   preference on the client so there is no flash of the wrong theme.
 */

type ThemeContextValue = {
  theme: Theme;
  setTheme: (next: Theme) => void;
  toggle: () => void;
  mounted: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(DEFAULT_THEME);
  const [mounted, setMounted] = useState(false);

  // Hydration-safe: after mount, restore the saved theme (or default).
  useEffect(() => {
    setMounted(true);
    const saved = getSavedTheme();
    setThemeState(saved);
    document.documentElement.setAttribute("data-theme", saved);
  }, []);

  const setThemeAndPersist = useCallback((next: Theme) => {
    setThemeState(next);
    saveTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }, []);

  const toggle = useCallback(() => {
    setThemeAndPersist(toggleTheme(theme));
  }, [theme, setThemeAndPersist]);

  // Apply theme attribute on every change.
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const value: ThemeContextValue = { theme, setTheme: setThemeAndPersist, toggle, mounted };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside <ThemeProvider>");
  }
  return ctx;
}
