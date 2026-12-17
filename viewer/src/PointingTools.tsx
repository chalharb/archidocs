import { useEffect } from "react";
import { createPortal } from "react-dom";
import { endHeld, endTools, holdTool, toggleTool, useTools, type Tool } from "./pointing.ts";
import { PointingLayer } from "./PointingLayer.tsx";
import { usePreferences } from "./preferences.ts";

const KEYS: Record<string, Tool> = { r: "ring", d: "draw" };

const typingIn = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/**
 * Holding R shows the Ring and holding D draws. A held tool ends on the key's release, a chord, the window losing focus,
 * the page hiding and typing focus moving into a field. The keyup is heard wherever focus went, and a repeat is ignored,
 * so a tool ended by a chord is not started again by the key still held.
 */
function useHeldKeys(enabled: boolean) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // macOS swallows the keyup of a key held with Cmd, so a chord ends the tool at once.
      if (e.metaKey || e.ctrlKey || e.altKey) return endHeld();
      const tool = KEYS[e.key.toLowerCase()];
      if (tool && enabled && !e.repeat && !typingIn(e.target)) holdTool(tool, true);
    };
    const up = (e: KeyboardEvent) => {
      const tool = KEYS[e.key.toLowerCase()];
      if (tool) holdTool(tool, false);
    };
    const field = (e: FocusEvent) => typingIn(e.target) && endHeld();
    const hidden = () => document.visibilityState === "hidden" && endHeld();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", endHeld);
    window.addEventListener("focusin", field);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", endHeld);
      window.removeEventListener("focusin", field);
      document.removeEventListener("visibilitychange", hidden);
      endHeld();
    };
  }, [enabled]);
}

/** Ring and Draw in the controls, and the layer they draw on. Leaving the mode unmounts it, which ends both. */
export function PointingTools() {
  const { shortcuts } = usePreferences();
  const tools = useTools();
  useHeldKeys(shortcuts);
  useEffect(() => () => void endTools(), []);
  return (
    <div className="arc-present-row" data-row="tools">
      <button type="button" className="arc-tool" aria-pressed={tools.ring} aria-keyshortcuts={shortcuts ? "R" : undefined} onClick={() => toggleTool("ring")}>
        Ring
      </button>
      <button type="button" className="arc-tool" aria-pressed={tools.draw} aria-keyshortcuts={shortcuts ? "D" : undefined} onClick={() => toggleTool("draw")}>
        Draw
      </button>
      {createPortal(<PointingLayer ring={tools.ring} draw={tools.draw} />, document.body)}
    </div>
  );
}
