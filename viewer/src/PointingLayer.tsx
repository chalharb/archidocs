import { useEffect, useRef } from "react";
import { drawnPress, lastPointer, type Point } from "./pointing.ts";

/** A line holds, then fades over its last FADE_MS, and is gone LIFE_MS after it is finished; with reduced motion it holds the whole time and goes. */
const LIFE_MS = 3000;
const FADE_MS = 1000;
const RING_PX = 72;

interface Stroke {
  points: Point[];
  /** When the line was finished; absent while it is being drawn. */
  ended?: number;
}

/**
 * The Ring and the Ink, on the screen above everything but the controls. Pointer moves are written straight to the DOM and the
 * canvas, so React renders only when a tool changes; the frame loop stops once no line is left to fade. Ink stays where it was
 * drawn on the screen: a pan, a zoom or a change of View under it does not move or clear it.
 */
export function PointingLayer({ ring, draw }: { ring: boolean; draw: boolean }) {
  const ringEl = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<Stroke | undefined>(undefined);

  const finish = () => {
    if (stroke.current) stroke.current.ended = performance.now();
    stroke.current = undefined;
  };

  useEffect(() => {
    document.body.classList.toggle("arc-drawing", draw);
    // The tool ends mid-line: what is drawn stays and fades.
    if (!draw) finish();
    return () => document.body.classList.remove("arc-drawing");
  }, [draw]);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const colors = { halo: "", core: "" };
    let strokes: Stroke[] = [];
    let frame = 0;
    const loop = () => {
      const now = performance.now();
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(innerWidth * dpr) || el.height !== Math.round(innerHeight * dpr)) {
        el.width = Math.round(innerWidth * dpr);
        el.height = Math.round(innerHeight * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.lineCap = ctx.lineJoin = "round";
      strokes = strokes.filter((s) => s.ended === undefined || now - s.ended < LIFE_MS);
      for (const { points, ended = now } of strokes) {
        // One path and one opacity for the whole line, so it has no seams however it was drawn or crosses itself.
        const path = new Path2D();
        for (const p of points) path.lineTo(p.x, p.y);
        // A line of one point (a click) is a dot.
        if (points.length === 1) path.closePath();
        ctx.globalAlpha = reduced.matches ? 1 : Math.min(1, (LIFE_MS - (now - ended)) / FADE_MS);
        for (const [color, width] of [[colors.halo, 12], [colors.core, 6]] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.stroke(path);
        }
      }
      frame = strokes.length > 0 ? requestAnimationFrame(loop) : 0;
      if (frame === 0) delete el.dataset.busy;
    };

    /** Around the pointer, on or not, so the Ring is in its place when it comes on; hidden while the pointer's place isn't known. */
    const place = () => {
      const at = lastPointer();
      const ringNode = ringEl.current!;
      ringNode.toggleAttribute("data-out", !at);
      if (at) ringNode.style.transform = `translate(${at.x - RING_PX / 2}px, ${at.y - RING_PX / 2}px)`;
    };
    place();
    const down = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || !drawnPress()) return;
      const style = getComputedStyle(document.documentElement);
      colors.halo = style.getPropertyValue("--plate").trim();
      colors.core = style.getPropertyValue("--here").trim();
      finish();
      stroke.current = { points: [{ x: e.clientX, y: e.clientY }] };
      strokes.push(stroke.current);
      el.dataset.busy = "";
      if (frame === 0) frame = requestAnimationFrame(loop);
    };
    const move = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      place();
      // A pointerup the page never got (released outside the window, or over a menu) must not leave the line drawing.
      if (e.buttons === 0) finish();
      if (stroke.current) {
        const list = e.getCoalescedEvents?.() ?? [];
        for (const c of list.length > 0 ? list : [e]) stroke.current.points.push({ x: c.clientX, y: c.clientY });
      }
    };
    const up = (e: PointerEvent) => e.isPrimary && finish();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, { capture: true, passive: true });
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    document.documentElement.addEventListener("mouseleave", place);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      document.documentElement.removeEventListener("mouseleave", place);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="arc-pointing" aria-hidden="true">
      <canvas ref={canvas} className="arc-ink" data-ink />
      <div ref={ringEl} className="arc-ring" data-ring data-out="" hidden={!ring} />
    </div>
  );
}
