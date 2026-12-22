import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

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

/**
 * Around Find or a Rail flyout: as it closes with the focus inside, the focus goes back to what had it when it opened.
 * What a pick opens, such as the Panel, takes the focus after this.
 */
export function ReturnFocus({ children }: { children: ReactNode }) {
  // A layout effect sees the opener before Find's input takes the focus, and cleans up while the flyout is still in the document, as in Panel.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      if (document.activeElement?.closest(".arc-flyout")) opener?.focus();
    };
  }, []);
  return children;
}
