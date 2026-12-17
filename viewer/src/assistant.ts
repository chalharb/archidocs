import { useSyncExternalStore } from "react";
import type { ChatProbe } from "../../src/chat/probe.ts";
import { useMediaQuery } from "./motion.ts";
import { PHONE } from "./panel-width.tsx";

/**
 * The Assistant's state in this tab (ADR 0017): the Hosted Chat Endpoint's probe and whether its drawer is open.
 * Both are memory only: never in a Place, a link, the Preferences or storage, so a reload starts clean.
 */
interface State {
  /** What `chat` answered; none until it answers, and for good if it never does. */
  probe: ChatProbe | undefined;
  open: boolean;
  /** The latest Bundle's `viewer.chat`; false hides the Assistant even once the endpoint has answered. */
  allowed: boolean;
}

let state: State = { probe: undefined, open: false, allowed: false };
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

/**
 * Called with the latest Bundle's `viewer.chat` once it loads, so a Workspace with `chat: false` never makes the request.
 * The latest Bundle decides, not the Revision on screen: it holds the author's current choice.
 * A static host may answer any path with its fallback page or a 404, so only this endpoint's own probe counts.
 */
let probed = false;
export function setAssistantAllowed(allowed: boolean) {
  if (allowed !== state.allowed) set({ ...state, allowed, open: state.open && allowed });
  if (!allowed || probed) return;
  probed = true;
  fetch("./chat")
    .then((r) => (r.ok ? (r.json() as Promise<Partial<ChatProbe>>) : undefined))
    .then((probe) => {
      if (probe?.endpoint === "archidocs/chat" && typeof probe.provider === "string" && typeof probe.model === "string") set({ ...state, probe: probe as ChatProbe });
    })
    .catch(() => undefined);
}

export const toggleAssistant = () => state.probe && state.allowed && set({ ...state, open: !state.open });
export const closeAssistant = () => set({ ...state, open: false });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * The probe once the endpoint has answered, whether the drawer is open, and whether it narrows the canvas
 * (a phone's drawer covers it instead, so the drawing keeps its place).
 */
export function useAssistant(): { probe: ChatProbe | undefined; open: boolean; narrows: boolean } {
  const { probe: found, open, allowed } = useSyncExternalStore(subscribe, () => state);
  const phone = useMediaQuery(PHONE);
  const probe = allowed ? found : undefined;
  return { probe, open: open && probe !== undefined, narrows: open && probe !== undefined && !phone };
}
