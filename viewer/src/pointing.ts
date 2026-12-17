import { useSyncExternalStore } from "react";

/**
 * Pointing while presenting: the Ring and Ink tools. A tool is on while its key is held, or while its button has it on.
 * Nothing here is stored: leaving the mode, a reload and an unknown View all start with both off.
 */
export type Tool = "ring" | "draw";

interface Flags {
  /** Its key is down. */
  held: boolean;
  /** Its button turned it on. */
  on: boolean;
}
type State = Record<Tool, Flags>;

const OFF: State = { ring: { held: false, on: false }, draw: { held: false, on: false } };
let state = OFF;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

const isOn = (tool: Tool) => state[tool].held || state[tool].on;

/** The button: a tool the key holds is on already, so pressing the button turns it off. */
export const toggleTool = (tool: Tool) => set({ ...state, [tool]: { held: false, on: !isOn(tool) } });

export const holdTool = (tool: Tool, held: boolean) => state[tool].held !== held && set({ ...state, [tool]: { ...state[tool], held } });

/** A held tool ends; a tool its button turned on stays. */
export const endHeld = () => (state.ring.held || state.draw.held) && set({ ring: { ...state.ring, held: false }, draw: { ...state.draw, held: false } });

/** Both tools off: Escape, and leaving the mode. Whether one was on tells Escape if it has done its step. */
export function endTools(): boolean {
  const was = isOn("ring") || isOn("draw");
  if (state !== OFF) set(OFF);
  return was;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useTools(): { ring: boolean; draw: boolean } {
  const s = useSyncExternalStore(subscribe, () => state);
  return { ring: s.ring.held || s.ring.on, draw: s.draw.held || s.draw.on };
}

export interface Point {
  x: number;
  y: number;
}

let pointer: Point | undefined;
let drawn = false;

/** Where the pointer is, also when it has not moved since the mode began; unknown before its first event and outside the window. */
export const lastPointer = () => pointer;
/** Whether the current press began as a line, whatever Draw is by now. */
export const drawnPress = () => drawn;

/** The diagram, not its controls, caption or Details: a drag there is drawn, and nothing else hears it. */
const drawable = (t: EventTarget | null) => t instanceof Element && t.closest(".react-flow") !== null && t.closest(".react-flow__panel, .react-flow__controls, .react-flow__minimap") === null;

/** Keeps the rest of a drawn press from the diagram, which would pan, select, move or open a box with it. */
function swallow(e: UIEvent) {
  // A click with no detail comes from the keyboard, not the press.
  if (!drawn || (e.type === "click" && e.detail === 0)) return;
  e.stopPropagation();
  // Keeps focus where the reader put it, and starts no text selection.
  if (e.type === "mousedown") e.preventDefault();
}

// For the page's life, not the layer's: the press that ends the mode must not click the normal viewer. Capture listeners, so they run before the layer's.
if (typeof document !== "undefined") {
  const track = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    pointer = { x: e.clientX, y: e.clientY };
    // Decided once, at the press; every press decides anew, so it never outlives its own click.
    if (e.type === "pointerdown") drawn = isOn("draw") && drawable(e.target);
  };
  window.addEventListener("pointerdown", track, true);
  window.addEventListener("pointermove", track, { capture: true, passive: true });
  for (const type of ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "auxclick"] as const) window.addEventListener(type, swallow, true);
  document.documentElement.addEventListener("mouseleave", () => (pointer = undefined));
}
