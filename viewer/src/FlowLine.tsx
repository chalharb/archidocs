import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { halves, lengthOf, type Point } from "../../src/render/polyline.ts";
import type { Flow } from "../../src/schema/bundle.ts";
import { PULSE_SIZES, speedOf, type Moving, type RelayLeg } from "./flow.ts";

/** The dash pattern's period: a 5px dash and an 11px gap. */
const DASH = 16;
const DOT_RADIUS = 3.5;
/** The most dots on one line; a longer line's dots travel faster instead. */
const MAX_DOTS = 30;

/** Each easing as SMIL spline attributes, the curves CSS uses for the same keywords. */
const SPLINES: Record<Flow["ease"], string> = { linear: "0 0 1 1", "ease-in": "0.42 0 1 1", "ease-out": "0 0 0.58 1", "ease-in-out": "0.42 0 0.58 1" };
const GLOWS: Record<Flow["pulse"]["glow"], string> = { none: "none", soft: "drop-shadow(0 0 2px var(--pulse))", strong: "drop-shadow(0 0 3px var(--pulse)) drop-shadow(0 0 8px var(--pulse))" };

const path = (points: readonly Point[]) => points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");

/**
 * A highlighted edge moving the way it flows: source to target, or out from the middle of a two-way edge
 * to both ends; with a relay leg, one dot or pulse at its turn in the relay. The caller draws it only while
 * motion is allowed.
 */
export function FlowLine({ points, twoWay, relay, flow }: { points: readonly Point[]; twoWay: boolean; relay: RelayLeg | undefined; flow: Moving }) {
  const [length, width] = PULSE_SIZES[flow.pulse.size];
  const style = flow.style === "pulse" ? ({ "--pulse": flow.pulse.color ?? "var(--path)", strokeWidth: width, filter: GLOWS[flow.pulse.glow] } as CSSProperties) : undefined;
  const speed = speedOf(flow);
  return (
    <g className={`arc-flowing arc-flowing-${flow.style}`} style={style} aria-hidden="true">
      {relay && flow.style !== "dash" ? (
        <Leg leg={relay} flow={flow} speed={speed} pulse={length} />
      ) : (
        (twoWay ? halves(points) : [points]).map((ps, i) =>
          flow.style === "dots" ? (
            <Dots key={i} points={ps} speed={speed} rate={flow.dots.rate} ease={flow.ease} />
          ) : flow.style === "pulse" ? (
            <Pulse key={i} points={ps} speed={speed} size={length} ease={flow.ease} />
          ) : (
            <path key={i} d={path(ps)} style={{ animationDuration: `${(DASH / speed) * 1000}ms` }} />
          ),
        )
      )}
    </g>
  );
}

/** One stroke sweeping the line at `speed` px/s: it enters just before the start and leaves just past the end. */
function Pulse({ points, speed, size, ease }: { points: readonly Point[]; speed: number; size: number; ease: Flow["ease"] }) {
  const length = lengthOf(points);
  const seg = Math.min(size, length / 2);
  const style = { "--seg": `${seg}px`, "--length": `${length}px`, strokeDasharray: `${seg} ${length + seg}`, animationDuration: `${((length + seg) / speed) * 1000}ms`, animationTimingFunction: ease } as CSSProperties;
  return <path d={path(points)} style={style} />;
}

/**
 * Dots that each travel the whole line, one leaving every 1/`rate` s. The trip is rounded to a whole number of
 * those intervals, so the rate is exact and the speed is within half a gap of `speed`.
 */
function Dots({ points, speed, rate, ease }: { points: readonly Point[]; speed: number; rate: number; ease: Flow["ease"] }) {
  const count = Math.min(MAX_DOTS, Math.max(1, Math.round((lengthOf(points) / speed) * rate)));
  const easing = ease === "linear" ? { calcMode: "linear" } : { calcMode: "spline", keyTimes: "0;1", keySplines: SPLINES[ease] };
  return Array.from({ length: count }, (_, i) => (
    <circle key={i} r={DOT_RADIUS}>
      <animateMotion path={path(points)} dur={`${count / rate}s`} begin={`${-i / rate}s`} repeatCount="indefinite" {...easing} />
    </circle>
  ));
}

/**
 * When a relay plan's loop starts, on the drawing's SMIL clock: the moment the plan is shown, so it starts at its
 * first leg. Every leg of a plan is shown in one commit, so they agree. A time, not `beginElement()`, so a leg
 * whose line moves to draw last keeps its place in the loop.
 */
function useBegin(leg: RelayLeg) {
  const ref = useRef<SVGGElement>(null);
  const [begin, setBegin] = useState<string>("indefinite");
  useLayoutEffect(() => setBegin(`${ref.current?.ownerSVGElement?.getCurrentTime() ?? 0}s`), [leg]);
  return [ref, begin] as const;
}

/** A relay leg: one dot travels the line, or the pulse sweeps it, at its turn, then waits for the rest of the loop. */
function Leg({ leg, flow, speed, pulse }: { leg: RelayLeg; flow: Moving; speed: number; pulse: number }) {
  const { points, start, period } = leg;
  const [ref, begin] = useBegin(leg);
  const length = lengthOf(points);
  const timing = (end: number) => {
    const [a, b] = [Math.max(start / period, 0.0001), Math.min(end / period, 0.9999)];
    return { begin, dur: `${period}ms`, repeatCount: "indefinite", keyTimes: `0;${a};${b};1`, calcMode: "spline", keySplines: `0 0 1 1;${SPLINES[flow.ease]};0 0 1 1` };
  };
  if (flow.style === "dots") {
    const end = start + (length / speed) * 1000;
    return (
      <g ref={ref}>
        <circle r={DOT_RADIUS} opacity={0}>
          <animateMotion path={path(points)} keyPoints="0;0;1;1" {...timing(end)} />
          <animate attributeName="opacity" values="0;1;0" keyTimes={`0;${start / period};${end / period}`} calcMode="discrete" begin={begin} dur={`${period}ms`} repeatCount="indefinite" />
        </circle>
      </g>
    );
  }
  const seg = Math.min(pulse, length / 2);
  return (
    <g ref={ref}>
      <path d={path(points)} style={{ strokeDasharray: `${seg} ${length + seg}`, strokeDashoffset: seg, animation: "none" }}>
        <animate attributeName="stroke-dashoffset" values={`${seg};${seg};${-length};${-length}`} {...timing(start + ((length + seg) / speed) * 1000)} />
      </path>
    </g>
  );
}
