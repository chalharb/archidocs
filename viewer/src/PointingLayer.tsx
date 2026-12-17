import { useEffect, useRef } from "react";
import { useReducedMotion } from "./motion.ts";
import { isOn } from "./pointing.ts";

/** A point holds until LIFE - FADE ms after it is drawn, fades over FADE ms, and is gone at LIFE; with reduced motion it holds the whole LIFE and goes. */
const LIFE = 3000;
const FADE = 1000;
const RING = 72;
const RUN = 200;

interface Point {
  x: number;
  y: number;
  t: number;
}

/** The diagram, not its controls, caption or Details: a drag there is drawn, and nothing else hears it. */
const drawable = (t: EventTarget | null) => t instanceof Element && t.closest(".react-flow") !== null && t.closest(".react-flow__panel, .react-flow__controls, .react-flow__minimap") === null;

/** The events a drag on the diagram would otherwise pan, select, move or open a box with. */
const SWALLOWED = ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "auxclick"] as const;

/**
 * The Ring and the Ink, on the screen above everything but the controls. Pointer moves are written straight to the DOM and the
 * canvas, so React renders only when a tool changes; the frame loop stops once no line is left to fade. Ink stays where it was
 * drawn on the screen: a pan, a zoom or a change of View under it does not move or clear it.
 */
export function PointingLayer({ ring, draw }: { ring: boolean; draw: boolean }) {
  const ringEl = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const at = useRef<{ x: number; y: number } | undefined>(undefined);
  const strokes = useRef<Point[][]>([]);
  const stroke = useRef<Point[] | undefined>(undefined);
  const frame = useRef(0);
  const reducedRef = useRef(reduced);
  const loop = useRef<(now: number) => void>(() => {});

  const place = () => {
    const el = ringEl.current;
    if (el && at.current) el.style.transform = `translate(${at.current.x - RING / 2}px, ${at.current.y - RING / 2}px)`;
    el?.removeAttribute("data-out");
  };

  useEffect(() => {
    if (ring) place();
  }, [ring]);
  useEffect(() => {
    document.body.classList.toggle("arc-drawing", draw);
    // The tool ends mid-line: what is drawn stays and fades.
    if (!draw) stroke.current = undefined;
    return () => document.body.classList.remove("arc-drawing");
  }, [draw]);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const colors = { halo: "", core: "" };
    const start = () => {
      if (frame.current === 0) {
        el.dataset.busy = "";
        frame.current = requestAnimationFrame(loop.current);
      }
    };
    loop.current = (now) => {
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(innerWidth * dpr) || el.height !== Math.round(innerHeight * dpr)) {
        el.width = Math.round(innerWidth * dpr);
        el.height = Math.round(innerHeight * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      // In place: the line being drawn is the same array, and goes on growing.
      for (const s of strokes.current) while (s.length > 0 && now - s[0]!.t >= LIFE) s.shift();
      strokes.current = strokes.current.filter((s) => s.length > 0 || s === stroke.current);
      ctx.lineJoin = "round";
      // All the halos, then all the cores, so a neighbouring segment's halo never covers a core.
      for (const [style, width] of [[colors.halo, 12], [colors.core, 6]] as const) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        // One path per RUN ms of drawing, butt-capped where the next begins, so a join never doubles its opacity; a lone point (a click) is a dot.
        for (const s of strokes.current) {
          for (let i = 0; i < s.length; ) {
            const run = Math.floor(s[i]!.t / RUN);
            let end = i;
            while (end + 1 < s.length && Math.floor(s[end + 1]!.t / RUN) === run) end++;
            ctx.globalAlpha = reducedRef.current ? 1 : Math.min(1, (LIFE - (now - s[end]!.t)) / FADE);
            ctx.lineCap = s.length === 1 ? "round" : "butt";
            ctx.beginPath();
            ctx.moveTo(s[Math.max(0, i - 1)]!.x, s[Math.max(0, i - 1)]!.y);
            for (let j = i; j <= end; j++) ctx.lineTo(s[j]!.x, s[j]!.y);
            ctx.stroke();
            i = end + 1;
          }
        }
      }
      if (strokes.current.length > 0) frame.current = requestAnimationFrame(loop.current);
      else {
        frame.current = 0;
        delete el.dataset.busy;
      }
    };

    const move = (e: PointerEvent) => {
      at.current = { x: e.clientX, y: e.clientY };
      if (isOn("ring")) place();
      if (stroke.current) {
        const t = performance.now();
        const list = e.getCoalescedEvents?.() ?? [];
        for (const c of list.length > 0 ? list : [e]) stroke.current.push({ x: c.clientX, y: c.clientY, t });
        start();
      }
    };
    const end = () => {
      stroke.current = undefined;
    };
    const swallow = (e: Event) => {
      if (!isOn("draw") || !drawable(e.target)) return;
      e.stopPropagation();
      // Keeps focus where the reader put it, and starts no text selection.
      if (e.type === "mousedown") e.preventDefault();
      if (e.type === "pointerdown") {
        const p = e as PointerEvent;
        if (!p.isPrimary || p.button !== 0) return;
        const style = getComputedStyle(document.documentElement);
        colors.halo = style.getPropertyValue("--plate").trim();
        colors.core = style.getPropertyValue("--here").trim();
        stroke.current = [{ x: p.clientX, y: p.clientY, t: performance.now() }];
        strokes.current.push(stroke.current);
        start();
      }
    };
    const out = () => ringEl.current?.setAttribute("data-out", "");
    window.addEventListener("pointermove", move, { capture: true, passive: true });
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    for (const type of SWALLOWED) window.addEventListener(type, swallow, true);
    document.documentElement.addEventListener("mouseleave", out);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      for (const type of SWALLOWED) window.removeEventListener(type, swallow, true);
      document.documentElement.removeEventListener("mouseleave", out);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, []);

  return (
    <div className="arc-pointing" aria-hidden="true">
      <canvas ref={canvas} className="arc-ink" data-ink />
      <div ref={ringEl} className="arc-ring" data-ring hidden={!ring} />
    </div>
  );
}
