import { useEffect, useRef } from "react";

/** Closes a menu on Escape or a pointer down outside it (the event says which); returns the ref for the menu's root. */
export function useDismiss(open: boolean, close: (event: Event) => void) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onEvent = (e: Event) => {
      if (!(e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node))) return;
      // A menu claims Escape, so App's Escape handler skips it.
      if (e instanceof KeyboardEvent) e.preventDefault();
      close(e);
    };
    window.addEventListener("keydown", onEvent, true);
    window.addEventListener("pointerdown", onEvent);
    return () => {
      window.removeEventListener("keydown", onEvent, true);
      window.removeEventListener("pointerdown", onEvent);
    };
  }, [open, close]);
  return root;
}
