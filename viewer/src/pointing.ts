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

/** Read by the pointer handlers, which must not wait for a render to learn a key went down. */
export const isOn = (tool: Tool) => state[tool].held || state[tool].on;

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
