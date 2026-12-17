import { useEffect, useState, type FocusEvent, type RefObject } from "react";
import { usePresent } from "./present.ts";

const INTRO = 3000;
/** How close to the screen's left edge the pointer must be, in px; wide enough for a finger or a pen. */
const EDGE = 16;
/** How long they stay after the pointer leaves: a mouse has hover to tell it is gone, a finger or pen only lifts. */
const LINGER = { mouse: 1000, touch: 3000 };

/**
 * When the presenting controls show (the spec's "Controls"): for 3 seconds on entering and after each switch between
 * fullscreen and the window, while the pointer is at the left edge or over them, and while a keyboard user's focus is
 * inside them. Ordinary pointer movement leaves them alone. The caller keeps them in the tab order and the accessibility
 * tree and only fades them, so nothing here moves focus.
 */
export function useControlsShown(root: RefObject<HTMLElement | null>) {
  const { fitted } = usePresent();
  // The `fitted` whose 3 seconds have run out; the count changes with each switch, which starts them again.
  const [past, setPast] = useState(-1);
  const [near, setNear] = useState(false);
  const [focus, setFocus] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setPast(fitted), INTRO);
    return () => window.clearTimeout(timer);
  }, [fitted]);

  useEffect(() => {
    let timer = 0;
    const leave = (touch: boolean) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNear(false), touch ? LINGER.touch : LINGER.mouse);
    };
    const onPointer = (e: PointerEvent) => {
      const touch = e.pointerType !== "mouse";
      // A finger or pen that lifts is gone, wherever it landed; a mouse that clicks is still there.
      if (e.type === "pointerup" && !touch) return;
      if (e.type !== "pointerup" && (e.clientX <= EDGE || root.current?.contains(e.target as Node))) {
        window.clearTimeout(timer);
        setNear(true);
      } else leave(touch);
    };
    // Also the only end of a touch the browser takes over, or of a pen that hovered: neither sends pointerup.
    const onOut = (e: PointerEvent) => leave(e.pointerType !== "mouse");
    const types = ["pointermove", "pointerdown", "pointerup"] as const;
    for (const type of types) document.addEventListener(type, onPointer, true);
    document.documentElement.addEventListener("pointerleave", onOut);
    return () => {
      window.clearTimeout(timer);
      for (const type of types) document.removeEventListener(type, onPointer, true);
      document.documentElement.removeEventListener("pointerleave", onOut);
    };
  }, [root]);

  return {
    shown: past !== fitted || near || focus,
    // Only focus a keyboard user can see keeps them: a mouse click on Present moves focus in, and they must still go.
    onFocus: (e: FocusEvent) => setFocus(e.target.matches(":focus-visible")),
    onBlur: (e: FocusEvent) => !e.currentTarget.contains(e.relatedTarget) && setFocus(false),
  };
}
