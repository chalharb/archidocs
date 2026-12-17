import { useCallback, useRef } from "react";
import type { PresentTour } from "./PresentTour.ts";

/** The Note button, for the Stop's note in the caption; N does the same. Only a Tour's Stop has a note. */
export function PresentNote({ tour, shortcut }: { tour: PresentTour | undefined; shortcut: boolean }) {
  const note = tour?.note;
  if (!note) return null;
  return (
    <div className="arc-present-row" data-row="note">
      <button type="button" className="arc-tool arc-note-button" aria-pressed={note.shown} aria-keyshortcuts={shortcut ? "N" : undefined} onClick={note.toggle}>
        Note
      </button>
    </div>
  );
}

/** Ref for the note's scrolling box: if the note goes (a new Stop) while focus is in it, focus moves to the Note button, never to the page. */
export function useNoteFocus() {
  const box = useRef<HTMLElement | null>(null);
  return useCallback((el: HTMLElement | null) => {
    if (el) box.current = el;
    else if (box.current?.contains(document.activeElement)) document.querySelector<HTMLElement>(".arc-note-button")?.focus();
  }, []);
}
