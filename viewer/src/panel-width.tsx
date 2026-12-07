import { useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";

export const PANEL_MIN = 340;
const KEY = "archidocs.panelWidth";
const STEP = 24;
/** The widest the panel gets: 60% of the window, so the canvas always keeps the larger share. */
const maxWidth = () => Math.max(PANEL_MIN, Math.round(window.innerWidth * 0.6));
const clamp = (w: number) => Math.min(maxWidth(), Math.max(PANEL_MIN, Math.round(w)));

function read(): number {
  try {
    const n = Number(window.localStorage.getItem(KEY));
    return Number.isFinite(n) && n > 0 ? n : PANEL_MIN;
  } catch {
    return PANEL_MIN;
  }
}

let stored = read();
const listeners = new Set<() => void>();

function apply() {
  document.documentElement.style.setProperty("--arc-panel-w", `${stored}px`);
}
apply();

function set(width: number) {
  stored = clamp(width);
  apply();
  try {
    window.localStorage.setItem(KEY, String(stored));
  } catch {
    // The width simply resets next visit.
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("resize", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("resize", l);
  };
}

/** The Element panel's width in pixels, kept within the window as it resizes. */
export function usePanelWidth(): number {
  useSyncExternalStore(subscribe, () => stored);
  return clamp(stored);
}

/** The drag handle on a side panel's left edge; every panel shares one width. */
export function PanelResizer() {
  const width = usePanelWidth();
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = { ArrowLeft: width + STEP, ArrowRight: width - STEP, Home: PANEL_MIN, End: maxWidth() }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    set(next);
  };
  return (
    <div
      className="arc-panel-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={maxWidth()}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
      onDoubleClick={() => set(PANEL_MIN)}
    />
  );
}
