import { lazy, Suspense, useEffect } from "react";
import type { ChatProbe } from "../../src/chat/probe.ts";
import type { Place } from "../../src/place/index.ts";
import { closeAssistant } from "./assistant.ts";
import { Close } from "./Rail.tsx";
import type { Workspace } from "./workspace.ts";

// The chat code, `useChat` and all, is its own chunk: it loads when the drawer first opens, and only where the endpoint answered.
const AssistantChat = lazy(() => import("./AssistantChat.tsx"));

/**
 * The Assistant's drawer, to the left of the canvas and outside the Panel (ADR 0014, ADR 0017). The privacy line
 * is here, not in the lazy chunk, so it is in view before the chat loads and whatever happens in it.
 * `at` is the Revision on screen, as the URL names it; none for the latest. `workspace` and `place` are what the
 * answers' ids link into.
 */
export function Assistant({ probe, at, workspace, place }: { probe: ChatProbe; at: string | undefined; workspace: Workspace; place: Place }) {
  // Closed with focus inside it (Escape, Close, the shortcut), focus goes back to the button that opens it.
  useEffect(
    () => () => {
      if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>("[data-assistant-toggle]")?.focus();
    },
    [],
  );
  return (
    <aside
      className="arc-assistant"
      aria-label="Assistant"
      onKeyDown={(e) => {
        // Space and the arrow keys step a Dynamic View from the window; in here they belong to the drawer.
        if (e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown") e.stopPropagation();
        else if (e.key === "Escape") {
          e.stopPropagation();
          closeAssistant();
        }
      }}
    >
      <header className="arc-flyout-head">
        <h2>Assistant</h2>
        <Close onClose={closeAssistant} />
      </header>
      <p className="arc-assistant-privacy">
        {probe.model} answers, run by {probe.provider}. Your questions, and the parts of this Workspace an answer needs, are sent to {probe.provider}.
      </p>
      <Suspense fallback={<p className="arc-assistant-hint">Loading…</p>}>
        <AssistantChat at={at} workspace={workspace} place={place} />
      </Suspense>
    </aside>
  );
}
