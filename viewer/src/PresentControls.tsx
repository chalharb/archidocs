import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "./Icon.tsx";
import { canFullscreen, setPresentKey, startPresenting, stopPresenting, takeFocusTarget, toggleFullscreen, usePresent } from "./present.ts";
import { usePreferences } from "./preferences.ts";
import { PresentNote } from "./PresentNote.tsx";
import { PresentRow } from "./PresentRow.tsx";
import type { PresentTour } from "./PresentTour.ts";

/** Space presses the focused button; it must not reach a Dynamic View's window handler, which plays on it. */
export const keepSpace = (e: ReactKeyboardEvent) => e.key === " " && e.stopPropagation();

/** The quiet button on the Location plate, beside Copy link; the plate hides it at 640px and narrower. */
export function PresentButton() {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocusTarget() === "present") button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" className="arc-tool arc-present" aria-label="Present" title="Show only the diagram, for sharing your screen" onClick={startPresenting} onKeyDown={keepSpace}>
      <Icon name="present" />
      <span className="arc-tool-label">Present</span>
    </button>
  );
}

/** The top-left corner while presenting: Find, Key and Exit. */
export function PresentControls({ onFind, tour }: { onFind: () => void; tour: PresentTour | undefined }) {
  const { key, full } = usePresent();
  const { shortcuts } = usePreferences();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takeFocusTarget() === "controls") root.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div ref={root} className="arc-present-controls" role="group" aria-label="Presenting" onKeyDown={keepSpace}>
      <PresentRow tour={tour} />
      <div className="arc-present-row">
        <button type="button" className="arc-tool" aria-keyshortcuts={shortcuts ? "/" : undefined} onClick={onFind}>
          <Icon name="find" />
          Find
        </button>
        <button type="button" className="arc-tool" aria-pressed={key} onClick={() => setPresentKey(!key)}>
          Key
        </button>
        {canFullscreen() && (
          <button type="button" className="arc-tool" aria-keyshortcuts={shortcuts ? "F" : undefined} onClick={toggleFullscreen}>
            {full ? "Window" : "Fullscreen"}
          </button>
        )}
        <ExitButton onClick={stopPresenting} />
      </div>
      <PresentNote tour={tour} shortcut={shortcuts} />
    </div>
  );
}

/** Exit alone, by button or Escape, for a screen that stands in for the diagram while presenting. */
export function PresentExit() {
  const { presenting } = usePresent();
  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopPresenting();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      // There is no Present button here to focus, and the next View's must not take focus.
      takeFocusTarget();
    };
  }, [presenting]);
  return (
    presenting && (
      <div className="arc-present-controls" role="group" aria-label="Presenting">
        <ExitButton onClick={stopPresenting} />
      </div>
    )
  );
}

const ExitButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="arc-tool" onClick={onClick}>
    <Icon name="close" />
    Exit
  </button>
);
