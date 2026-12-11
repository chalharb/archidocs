import { useSyncExternalStore } from "react";
import type { Theme } from "../../src/render/index.ts";

/**
 * The reader's Preferences: how the viewer looks and responds to them, kept in their browser.
 * They never change what a Place shows (ADR 0013). Per origin, like the Key: they are the person's, not a site's.
 */
export interface Preferences {
  theme: "system" | Theme;
  /** Whether `/`, `j` and `k` work: single-character shortcuts must be switchable off (WCAG 2.2 SC 2.1.4). */
  shortcuts: boolean;
  /** The Panel's base content the reader closed; it stays closed on every View until reopened (ADR 0014). */
  hidden: BaseContent[];
}

/** The Panel's base content (ADR 0014): a Dynamic View's walkthrough, or Compare's Changes list. */
export type BaseContent = "walkthrough" | "changes";
const BASES: readonly unknown[] = ["walkthrough", "changes"] satisfies BaseContent[];

// viewer/index.html reads this same key before first paint; keep the two in step.
const KEY = "archidocs.preferences";
const DEFAULTS: Preferences = { theme: "system", shortcuts: true, hidden: [] };
const dark = window.matchMedia("(prefers-color-scheme: dark)");

function read(): Preferences {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    if (typeof stored !== "object" || stored === null) return DEFAULTS;
    const { theme, shortcuts, hidden } = stored as Record<string, unknown>;
    return {
      theme: theme === "light" || theme === "dark" ? theme : DEFAULTS.theme,
      shortcuts: typeof shortcuts === "boolean" ? shortcuts : DEFAULTS.shortcuts,
      hidden: Array.isArray(hidden) ? (hidden.filter((b) => BASES.includes(b)) as BaseContent[]) : DEFAULTS.hidden,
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

/** Hides or shows one kind of base content. */
export const setBaseHidden = (base: BaseContent, hide: boolean) => setPreferences({ hidden: [...current.hidden.filter((b) => b !== base), ...(hide ? [base] : [])] });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePreferences = (): Preferences => useSyncExternalStore(subscribe, () => current);
