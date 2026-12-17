import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "./Icon.tsx";
import { canFullscreen, setPresentKey, startPresenting, stopPresenting, takeFocusTarget, toggleFullscreen, usePresent } from "./present.ts";
import { PointingTools } from "./PointingTools.tsx";
import { usePreferences } from "./preferences.ts";
import { useControlsShown } from "./present-controls-shown.ts";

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
export function PresentControls({ onFind }: { onFind: () => void }) {
  const { key, full } = usePresent();
  const { shortcuts } = usePreferences();
  const root = useRef<HTMLDivElement>(null);
  const { shown, onFocus, onBlur } = useControlsShown(root);
  useEffect(() => {
    if (takeFocusTarget() === "controls") root.current?.focus();
  }, []);
  // Space or Enter must never press a control the presenter can't see, so entering focuses the group, not Find,
  // and the mouse never leaves focus on a control. Tab from the group reaches Find.
  return (
    <div
      ref={root}
      className="arc-present-controls"
      data-hidden={shown ? undefined : ""}
      role="group"
      aria-label="Presenting"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => e.target !== e.currentTarget && keepSpace(e)}
      onFocus={onFocus}
      onBlur={onBlur}
    >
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
      <PointingTools />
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
