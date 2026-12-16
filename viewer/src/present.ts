import { useSyncExternalStore } from "react";
import { useMediaQuery } from "./motion.ts";
import { PHONE } from "./panel-width.tsx";

/**
 * Presentation mode (ADR 0016): a state of this browser tab, kept in session storage.
 * It is never in the Place, a link or the Preferences. The Key it shows is the mode's own, so the normal viewer's Key is never written.
 */
interface PresentState {
  on: boolean;
  key: boolean;
  /** The full Panel is open over the diagram. Open only while there is a caption or an ADR for it to show. */
  details: boolean;
}

// viewer/index.html does not read this: unlike the Theme, the mode needs no first paint.
const STORE_KEY = "archidocs.present";

function wasOn(): boolean {
  try {
    return window.sessionStorage.getItem(STORE_KEY) === "on";
  } catch {
    return false;
  }
}

let state: PresentState = { on: wasOn(), key: false, details: false };
const listeners = new Set<() => void>();

function set(next: PresentState) {
  state = next;
  try {
    if (next.on) window.sessionStorage.setItem(STORE_KEY, "on");
    else window.sessionStorage.removeItem(STORE_KEY);
  } catch {
    // Storage blocked: the mode holds for this page, and a reload ends it.
  }
  for (const listener of listeners) listener();
}

/** Where focus goes once the screen has changed: into the controls on entering, to the Present button on leaving. */
let focusNext: "controls" | "present" | undefined;
export const takeFocusTarget = () => {
  const target = focusNext;
  focusNext = undefined;
  return target;
};

export function startPresenting() {
  focusNext = "controls";
  set({ on: true, key: false, details: false });
}

export function stopPresenting() {
  focusNext = "present";
  set({ on: false, key: false, details: false });
}

export const setPresentKey = (key: boolean) => set({ ...state, key });
export const setPresentDetails = (details: boolean) => set({ ...state, details });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Whether the screen is presenting, and the mode's Key. A phone-width window never presents, so one narrowed or
 * reloaded there always has the Rail and plate; the tab keeps the mode for when it widens again.
 */
export function usePresent(): { presenting: boolean; key: boolean; details: boolean } {
  const { on, key, details } = useSyncExternalStore(subscribe, () => state);
  const phone = useMediaQuery(PHONE);
  return { presenting: on && !phone, key, details };
}

/** How far fitting may enlarge a drawing: 1:1, or while presenting up to 1.6, to fill the space the chrome left. */
export const useMaxFitZoom = () => (usePresent().presenting ? 1.6 : 1);
