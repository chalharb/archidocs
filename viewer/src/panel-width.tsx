import { useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";

const STEP = 24;

/** Where the Panel becomes a half-height bottom sheet; the same breakpoint as overrides.css. */
export const PHONE = "(max-width: 640px)";

interface Sizing {
  key: string;
  cssVar: string;
  label: string;
  min: number;
  initial: number;
  /** The share of the window the width may reach, so the canvas always keeps the larger share. */
  share: number;
  /** Which edge of the panel the handle sits on: a right panel is dragged on its left edge, and vice versa. */
  handle: "left" | "right";
}

/** A side panel's persisted, window-clamped width (a CSS variable and a localStorage key) and its drag handle. */
function resizable({ key, cssVar, label, min, initial, share, handle }: Sizing) {
  const maxWidth = () => Math.max(min, Math.round(window.innerWidth * share));
  const clamp = (w: number) => Math.min(maxWidth(), Math.max(min, Math.round(w)));

  function read(): number {
    try {
      const n = Number(window.localStorage.getItem(key));
      return Number.isFinite(n) && n > 0 ? n : initial;
    } catch {
      return initial;
    }
  }

  let stored = read();
  const listeners = new Set<() => void>();

  const apply = () => document.documentElement.style.setProperty(cssVar, `${stored}px`);
  apply();

  function set(width: number) {
    stored = clamp(width);
    apply();
    try {
      window.localStorage.setItem(key, String(stored));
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

  const useWidth = () => {
    useSyncExternalStore(subscribe, () => stored);
    return clamp(stored);
  };

  // A right-edge handle grows the panel rightwards, so the arrow keys and the drag run the other way round.
  const dir = handle === "right" ? 1 : -1;

  function Resizer() {
    const width = useWidth();
    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const box = e.currentTarget.parentElement!.getBoundingClientRect();
      set(handle === "right" ? e.clientX - box.left : box.right - e.clientX);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
      const next = { ArrowRight: width + dir * STEP, ArrowLeft: width - dir * STEP, Home: min, End: maxWidth() }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      set(next);
    };
    return (
      <div
        className={`arc-resizer arc-resizer-${handle}`}
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={maxWidth()}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        onDoubleClick={() => set(initial)}
      />
    );
  }

  return { useWidth, Resizer };
}

const panel = resizable({ key: "archidocs.panelWidth", cssVar: "--arc-panel-w", label: "Resize panel", min: 340, initial: 340, share: 0.6, handle: "left" });
const flyout = resizable({ key: "archidocs.sidebarWidth", cssVar: "--arc-sidebar-w", label: "Resize Flyout", min: 240, initial: 320, share: 0.5, handle: "right" });

/** The Panel's width in pixels, kept within the window as it resizes. */
export const usePanelWidth = panel.useWidth;
/** The drag handle on a right panel's left edge; every such panel shares one width. */
export const PanelResizer = panel.Resizer;
/** The drag handle on a Flyout's right edge; every Flyout shares one width. */
export const FlyoutResizer = flyout.Resizer;
