import { useEffect, useRef } from "react";
import { Icon } from "./Icon.tsx";
import { setPresentKey, startPresenting, stopPresenting, takeFocusTarget, usePresent } from "./present.ts";
import { usePreferences } from "./preferences.ts";

/** The quiet button on the Location plate, beside Copy link; the plate hides it at 640px and narrower. */
export function PresentButton() {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocusTarget() === "present") button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" className="arc-tool arc-present" aria-label="Present" title="Show only the diagram, for sharing your screen" onClick={startPresenting}>
      <Icon name="present" />
      <span className="arc-tool-label">Present</span>
    </button>
  );
}

/** The top-left corner while presenting: Find, Key and Exit. They stay visible for now. */
export function PresentControls({ onFind }: { onFind: () => void }) {
  const { key } = usePresent();
  const { shortcuts } = usePreferences();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takeFocusTarget() === "controls") root.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div ref={root} className="arc-present-controls" role="group" aria-label="Presenting">
      <button type="button" className="arc-tool" aria-keyshortcuts={shortcuts ? "/" : undefined} onClick={onFind}>
        <Icon name="find" />
        Find
      </button>
      <button type="button" className="arc-tool" aria-pressed={key} onClick={() => setPresentKey(!key)}>
        Key
      </button>
      <button type="button" className="arc-tool" onClick={stopPresenting}>
        <Icon name="close" />
        Exit
      </button>
    </div>
  );
}
