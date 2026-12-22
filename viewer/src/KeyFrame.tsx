import { useState, type ReactNode } from "react";
import { usePresent } from "./present.ts";

/**
 * The Key's folding card, shared by every canvas. It starts folded so it never covers the drawing;
 * a visitor's own toggle is remembered.
 */
export function KeyFrame({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState(() => readKeyOpen());
  // Presenting, the Key is the mode's own, opened from its controls; the visitor's remembered Key is neither read nor written.
  const { presenting, key } = usePresent();
  const open = presenting ? key : stored;
  return (
    <details
      className="arc-key"
      open={open}
      onToggle={(e) => {
        // The element also fires toggle when it first renders open; only a visitor's own toggle is remembered.
        const next = (e.currentTarget as HTMLDetailsElement).open;
        if (presenting || next === open) return;
        setStored(next);
        writeKeyOpen(next);
      }}
    >
      <summary
        // React Flow cancels Space in a canvas, to pan while it is held; a button is spared, but not a summary.
        onKeyDown={(e) => e.key === " " && e.stopPropagation()}
        onClick={(e) => {
          // Remembered here, as the click lands: the toggle event comes a task later, and a reload can beat it.
          writeKeyOpen(!(e.currentTarget.parentElement as HTMLDetailsElement).open);
        }}
      >
        Key
      </summary>
      {children}
    </details>
  );
}

/** Folded by default on every screen; afterwards it stays as the visitor left it. */
function readKeyOpen(): boolean {
  try {
    return window.localStorage.getItem("archidocs.key") === "open";
  } catch {
    return false;
  }
}

function writeKeyOpen(open: boolean) {
  try {
    window.localStorage.setItem("archidocs.key", open ? "open" : "closed");
  } catch {
    // The key simply starts folded again next time.
  }
}
