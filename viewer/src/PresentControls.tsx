import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "./Icon.tsx";
import { canFullscreen, setPresentKey, startPresenting, stopPresenting, takeFocusTarget, toggleFullscreen, usePresent } from "./present.ts";
import { PointingTools } from "./PointingTools.tsx";
import { usePreferences } from "./preferences.ts";
import { PresentNote } from "./PresentNote.tsx";
import { PresentRow } from "./PresentRow.tsx";
import type { PresentTour } from "./PresentTour.ts";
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

interface PresentControlsProps {
  /** Opens Find; absent on a screen that stands in for the diagram, which has no Find, Key, pointing tools or note, and where Escape exits. */
  onFind?: (() => void) | undefined;
  tour?: PresentTour | undefined;
}

/** The top-left corner while presenting: the Stops or Steps, Find, Key and Exit. */
export function PresentControls({ onFind, tour }: PresentControlsProps) {
  const { key, full } = usePresent();
  const { shortcuts } = usePreferences();
  const root = useRef<HTMLDivElement>(null);
  const { shown, onFocus, onBlur } = useControlsShown(root);
  useEffect(() => {
    if (takeFocusTarget() === "controls") root.current?.focus();
  }, []);
  const standIn = !onFind;
  useEffect(() => {
    if (!standIn) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopPresenting();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      // There is no Present button here to focus, and the next View's must not take focus.
      takeFocusTarget();
    };
  }, [standIn]);
  // Space or Enter must never press a control the presenter can't see, so entering focuses the group, not its first button,
  // and the mouse never leaves focus on a control. With no diagram to cover they stay shown: they are the only way on.
  return (
    <div
      ref={root}
      className="arc-present-controls"
      data-hidden={shown || standIn ? undefined : ""}
      role="group"
      aria-label="Presenting"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => e.target !== e.currentTarget && keepSpace(e)}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <PresentRow tour={tour} />
      <div className="arc-present-row">
        {onFind && (
          <>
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
          </>
        )}
        <button type="button" className="arc-tool" onClick={stopPresenting}>
          <Icon name="close" />
          Exit
        </button>
      </div>
      {onFind && (
        <div className="arc-present-row" data-row="tools">
          <PointingTools />
          <PresentNote tour={tour} shortcut={shortcuts} />
        </div>
      )}
    </div>
  );
}

/** Exit alone, for a Revision that can't load: its Tour can't be read, or would carry the same Revision on. */
export function PresentExit() {
  return usePresent().presenting && <PresentControls />;
}
