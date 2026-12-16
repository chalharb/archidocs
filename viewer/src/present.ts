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
  /** Fullscreen is wanted: it is on, or the request for it is in flight. Not stored: a reload drops fullscreen, and the mode carries on in the window. */
  full: boolean;
  /** Counts the times a fullscreen change has settled; the drawing refits for each, and for nothing else about the window's size. */
  fitted: number;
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

let state: PresentState = { on: wasOn(), key: false, full: false, fitted: 0 };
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

/**
 * Fullscreen is of the whole page, so menus and dialogs outside the app root stay on screen. Leaving it with F or the Window
 * button keeps presenting; leaving it any other way (the browser's own Esc) ends the mode.
 */
let requesting = false;
// Set while a leaving we asked for is in flight, so its change is not taken for the browser's Esc.
let quiet = false;
let settleTimer = 0;

const isFullscreen = () => typeof document !== "undefined" && document.fullscreenElement !== null;
/** False where the browser has no element fullscreen (older iPhone Safari): the mode runs in the window and offers no switch. */
export const canFullscreen = () => typeof document !== "undefined" && document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === "function";

function leaveFullscreen() {
  if (quiet || !isFullscreen()) return;
  quiet = true;
  document.exitFullscreen().catch(() => {
    quiet = false;
  });
}

/** Asks for fullscreen; call it inside the click or key press, or the browser refuses. A refusal keeps the mode in the window. */
function enterFullscreen() {
  if (!canFullscreen()) return;
  set({ ...state, full: true });
  if (requesting || isFullscreen()) return;
  requesting = true;
  document.documentElement.requestFullscreen().then(
    () => {
      requesting = false;
      // Exit, or the Window button, came while the request was in flight.
      if (!state.on || !state.full) leaveFullscreen();
    },
    () => {
      requesting = false;
      set({ ...state, full: false });
    },
  );
}

export function toggleFullscreen() {
  if (state.full) {
    set({ ...state, full: false });
    leaveFullscreen();
  } else enterFullscreen();
}

export function startPresenting() {
  focusNext = "controls";
  set({ ...state, on: true, key: false });
  enterFullscreen();
}

export function stopPresenting() {
  focusNext = "present";
  set({ ...state, on: false, key: false, full: false });
  leaveFullscreen();
}

// Safari animates the change and reports several sizes: refit once they stop.
function refitWhenSettled() {
  window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => {
    settleTimer = 0;
    set({ ...state, fitted: state.fitted + 1 });
  }, 250);
}

if (typeof document !== "undefined") {
  document.addEventListener("fullscreenchange", () => {
    // Entering needs no handling: the request's own promise sees to an Exit that came in flight, and fullscreen that
    // is not ours (the viewer was already fullscreen) is left alone.
    if (!isFullscreen()) {
      if (quiet) {
        quiet = false;
        // F, or Present after Exit, came while the leaving was in flight: go back in.
        if (state.on && state.full) enterFullscreen();
      } else if (state.on && state.full) {
        // Left by the browser, such as its Esc.
        stopPresenting();
      }
    }
    refitWhenSettled();
  });
  // A resize while the change settles pushes the refit back; any other resize leaves the camera alone.
  window.addEventListener("resize", () => settleTimer !== 0 && refitWhenSettled());
}

export const setPresentKey = (key: boolean) => set({ ...state, key });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Whether the screen is presenting, and the mode's Key. A phone-width window never presents, so one narrowed or
 * reloaded there always has the Rail and plate; the tab keeps the mode for when it widens again.
 */
export function usePresent(): { presenting: boolean; key: boolean; full: boolean; fitted: number } {
  const { on, key, full, fitted } = useSyncExternalStore(subscribe, () => state);
  const phone = useMediaQuery(PHONE);
  return { presenting: on && !phone, key, full, fitted };
}

/** How far fitting may enlarge a drawing: 1:1, or while presenting up to 1.6, to fill the space the chrome left. */
export const useMaxFitZoom = () => (usePresent().presenting ? 1.6 : 1);
