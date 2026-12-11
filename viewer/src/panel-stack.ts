import { useEffect, useRef } from "react";
import { backPlace, isBase, panelStack, type BaseContent, type PanelLevel, type Place } from "../../src/place/index.ts";
import { go } from "./history.ts";
import { setBaseHidden, usePreferences } from "./preferences.ts";

/** Per level, the control in it that opened the level above, for focus to return to on the way back up; `left` is the Place before. An ADR's link is App's. */
const OPENER: Record<PanelLevel, (left: Place) => string | undefined> = {
  walkthrough: (left) => (left.step === null ? undefined : `[data-step="${left.step}"]`),
  changes: (left) => (left.selected === null ? undefined : `[data-change-of="${CSS.escape(left.selected)}"]`),
  step: (left) => (left.selected === null ? undefined : `[data-element="${CSS.escape(left.selected)}"]`),
  element: () => undefined,
  edge: () => undefined,
  adr: () => undefined,
};

export interface PanelStack {
  /** The base content under the stack, on a View that has one. */
  base: BaseContent | undefined;
  /** The reader hid the base content (a Preference, ADR 0014). */
  baseHidden: boolean;
  /** The level the Panel shows, and the one "← Back to {item}" returns to. */
  level: PanelLevel | undefined;
  below: PanelLevel | undefined;
  /** The Place Back goes to; null when only base content (or nothing) is left. */
  back: Place | null;
  /** Close hides base content; anywhere else it clears the whole stack and returns focus to `selection`, the `data-testid` of the canvas node or edge. */
  close: (selection: string | undefined) => void;
}

/** The Panel's stack at `place` (ADR 0014), less hidden base content, and focus handling as it changes. */
export function usePanelStack(place: Place, dynamic: boolean): PanelStack {
  const { hidden } = usePreferences();
  const stack = panelStack(place, dynamic);
  const first = stack[0];
  const base = isBase(first) ? first : undefined;
  const baseHidden = base !== undefined && hidden.includes(base);
  // Hidden base content leaves the stack; what is stacked on it still shows.
  const shown = baseHidden ? stack.slice(1) : stack;
  const level = shown.at(-1);

  // Close over base content leaves the Panel open, so focus goes back to the canvas node or edge here, not in the Panel's unmount.
  const closedFrom = useRef<string>(undefined);
  // Back, by button or Escape, returns focus to what opened the level it left: the Element's button in the Step, the Step's row in the walkthrough, or the Change's row.
  const previous = useRef(place);
  useEffect(() => {
    const was = previous.current;
    previous.current = place;
    const closed = closedFrom.current && document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(closedFrom.current)}"]`);
    closedFrom.current = undefined;
    if (closed) {
      closed.focus();
      return;
    }
    const [left, now] = [panelStack(was, dynamic), panelStack(place, dynamic)];
    const at = now.at(-1);
    // Only on the way up the stack: the new stack is the old one cut short.
    const opener = at && now.length < left.length && now.every((l, i) => l === left[i]) ? OPENER[at](was) : undefined;
    if (opener) document.querySelector<HTMLElement>(`.arc-panel ${opener}`)?.focus();
  }, [place, dynamic]);

  const close = (selection: string | undefined) => {
    if (base && level === base) return setBaseHidden(base, true);
    closedFrom.current = selection;
    go({ ...place, selected: null, edge: null, adr: null, step: null }, { replace: true });
  };

  return { base, baseHidden, level, below: shown.at(-2), back: backPlace(place), close };
}
