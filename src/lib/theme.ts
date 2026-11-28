/**
 * Medora — Global theme system.
 *
 * Single source of truth for the light/dark appearance preference.
 * Default is Light Mode; nothing is derived from OS preferences.
 * Persistence key: `medora-theme`.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "medora-theme";
export const DEFAULT_THEME: Theme = "light";

/** Read the persisted theme, falling back to Light Mode. */
export function getSavedTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark") return raw;
  } catch {
    // localStorage may be unavailable in private/incognito modes.
  }
  return DEFAULT_THEME;
}

/** Persist the selected theme. */
export function saveTheme(theme: Theme): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures: theme still applies for this session.
  }
}

/** Toggle between the two themes. */
export function toggleTheme(current: Theme): Theme {
  return current === "light" ? "dark" : "light";
}
