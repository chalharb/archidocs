import { useSyncExternalStore } from "react";
import type { Theme } from "../../src/render/index.ts";

/**
 * The reader's Preferences: how the viewer looks and responds to them, kept in their browser.
 * They never change what a Place shows (ADR 0014). Per origin, like the Key: they are the person's, not a site's.
 */
export interface Preferences {
  theme: "system" | Theme;
  /** Whether `/`, `j` and `k` work: single-character shortcuts must be switchable off (WCAG 2.2 SC 2.1.4). */
  shortcuts: boolean;
}

// viewer/index.html reads this same key before first paint; keep the two in step.
const KEY = "archidocs.preferences";
const DEFAULTS: Preferences = { theme: "system", shortcuts: true };
const dark = window.matchMedia("(prefers-color-scheme: dark)");

function read(): Preferences {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    if (typeof stored !== "object" || stored === null) return DEFAULTS;
    const { theme, shortcuts } = stored as Record<string, unknown>;
    return {
      theme: theme === "light" || theme === "dark" ? theme : DEFAULTS.theme,
      shortcuts: typeof shortcuts === "boolean" ? shortcuts : DEFAULTS.shortcuts,
    };
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

/** The theme on screen: the chosen one, or the OS's under System. */
export const shownTheme = (): Theme => (current.theme === "system" ? (dark.matches ? "dark" : "light") : current.theme);

const apply = () => {
  document.documentElement.dataset.theme = shownTheme();
};
apply();
dark.addEventListener("change", apply);

export function setPreferences(change: Partial<Preferences>) {
  current = { ...current, ...change };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage blocked: the choice still holds for this visit.
  }
  apply();
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePreferences = (): Preferences => useSyncExternalStore(subscribe, () => current);
