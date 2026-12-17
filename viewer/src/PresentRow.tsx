import { useRef } from "react";
import type { PresentTour } from "./PresentTour.ts";

/**
 * The controls' first row: Back, the Stop or Step count, Next. At either end a button stays focusable and only says
 * it does nothing (aria-disabled), so focus never drops to the page. The count is plain text: the caption's live
 * region announces a move, so a screen reader hears it once.
 */
export function PresentRow({ tour }: { tour: PresentTour | undefined }) {
  const next = useRef<HTMLButtonElement>(null);
  if (!tour) return null;
  const { label, canBack, canNext, back, next: forward, returnToStop } = tour;
  return (
    <div className="arc-present-row" data-row="count">
      <button type="button" className="arc-tool" aria-disabled={!canBack} onClick={() => canBack && back()}>
        Back
      </button>
      <span className="arc-present-count">{label}</span>
      <button ref={next} type="button" className="arc-tool arc-present-next" aria-disabled={!canNext} onClick={() => canNext && forward()}>
        Next
      </button>
      {returnToStop && (
        <button
          type="button"
          className="arc-tool"
          onClick={(e) => {
            // This button goes with the move: a keyboard's focus stays in the controls, and a mouse never had it there.
            const focused = e.currentTarget === document.activeElement;
            returnToStop();
            if (focused) next.current?.focus();
          }}
        >
          Back to this Stop
        </button>
      )}
    </div>
  );
}
