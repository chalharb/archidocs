// PROTOTYPE (#392), throwaway: draws a pair of edges that run both ways as one line.
// Read from the page's query string, before the `#`: `?combine=1&marker=ends|mid&label=none|count|words|stack&flow=dash|dots|pulse|0&dots=1..5&speed=slow|normal|fast&ease=linear|ease-in|ease-out|ease-in-out`.
import type { ResolvedView, ViewEdge } from "../../src/core/views/index.ts";
import type { BundleRelationship } from "../../src/schema/bundle.ts";
import "./styles/combine.prototype.css";

const params = new URLSearchParams(window.location.search);
const pick = <T extends string>(name: string, values: readonly T[]): T => values.find((v) => v === params.get(name)) ?? values[0]!;
const MARKERS = ["ends", "mid"] as const;
const LABELS = ["none", "count", "words", "stack"] as const;
export const COMBINE = params.get("combine") === "1";
export const MARKER = pick("marker", MARKERS);
export const LABEL = pick("label", LABELS);
const FLOWS = ["dash", "dots", "pulse", "0"] as const;
const FLOW = params.has("combine") ? pick("flow", FLOWS) : "0";
const RATES = ["3", "1", "2", "4", "5"] as const;
const DOTS = Number(pick("dots", RATES));
const SPEEDS = { normal: 120, slow: 60, fast: 240 } as const;
const SPEED = pick("speed", Object.keys(SPEEDS) as (keyof typeof SPEEDS)[]);
const EASES = ["linear", "ease-in", "ease-out", "ease-in-out"] as const;
const EASE = pick("ease", EASES);
/** Each easing as SMIL spline attributes, the same curves CSS uses for these keywords. */
const SPLINE: Record<(typeof EASES)[number], object> = {
  linear: { calcMode: "linear" },
  "ease-in": { calcMode: "spline", keyTimes: "0;1", keySplines: "0.42 0 1 1" },
  "ease-out": { calcMode: "spline", keyTimes: "0;1", keySplines: "0 0 0.58 1" },
  "ease-in-out": { calcMode: "spline", keyTimes: "0;1", keySplines: "0.42 0 0.58 1" },
};

// Scopes the prototype's hover and focus styles to pages that name `combine`.
document.documentElement.classList.toggle("arc-proto", params.has("combine"));

type Point = { x: number; y: number };
const path = (ps: readonly Point[]) => ps.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");

/** The polyline cut at its midpoint into two halves that each start there. */
function halves(points: readonly Point[]): [Point[], Point[]] {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]! && lengths[i]! > 0) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const t = left / lengths[i]!;
      const mid = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      return [[mid, ...points.slice(0, i + 1).reverse()], [mid, ...points.slice(i + 1)]];
    }
    left -= lengths[i]!;
  }
  return [[...points], []];
}

/**
 * Moving gaps over a hovered or focused edge, the way it flows: source to target, or out from the middle of a
 * two-way edge to both ends. Hidden until then by `combine.prototype.css`, and never drawn with reduced motion.
 */
export function FlowDash({ points, both }: { points: readonly Point[]; both: boolean }) {
  if (FLOW === "0") return null;
  return (
    <g className={`arc-flowing arc-flowing-${FLOW}`} style={FLOW === "pulse" ? { animationTimingFunction: EASE } : undefined} aria-hidden="true">
      {(both ? halves(points) : [points]).map((ps, i) => (FLOW === "dots" ? <Dots key={i} points={ps} /> : <path key={i} d={path(ps)} pathLength={FLOW === "pulse" ? 100 : undefined} />))}
    </g>
  );
}

/**
 * Dots that each travel the whole line, eased start to end, one leaving every 1/DOTS s. The trip is rounded to a
 * whole number of those intervals, so the rate is exact and the speed is SPEEDS[SPEED] give or take half a gap per trip.
 */
function Dots({ points }: { points: readonly Point[] }) {
  const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
  const count = Math.max(1, Math.round((length / SPEEDS[SPEED]) * DOTS));
  return Array.from({ length: count }, (_, i) => (
    <circle key={i} r={3.5}>
      <animateMotion path={path(points)} dur={`${count / DOTS}s`} begin={`${-i / DOTS}s`} repeatCount="indefinite" {...SPLINE[EASE]} />
    </circle>
  ));
}

/** A combined edge's Relationships each way: `from` to `to`, then back. */
export const twoWay = new WeakMap<ViewEdge, { forth: BundleRelationship[]; back: BundleRelationship[] }>();

/** The View with each pair of edges between the same two nodes, one each way, drawn as one edge from the lower id. */
export function combine<V extends ResolvedView | undefined>(view: V): V {
  if (!COMBINE || !view) return view;
  const byKey = new Map(view.edges.map((e) => [`${e.from}>${e.to}`, e]));
  const edges: ViewEdge[] = [];
  for (const e of view.edges) {
    const back = byKey.get(`${e.to}>${e.from}`);
    if (!back) edges.push(e);
    else if (e.from < e.to) {
      const both: ViewEdge = {
        ...e,
        relationships: [...e.relationships, ...back.relationships],
      };
      if (e.lit !== undefined) both.lit = e.lit || back.lit === true;
      if (e.change !== undefined) both.change = e.change === back.change ? e.change : "changed";
      twoWay.set(both, { forth: e.relationships, back: back.relationships });
      edges.push(both);
    }
  }
  return { ...view, edges };
}

/** The bar that switches variants: shown only when the URL names `combine`, so a plain viewer has none. */
export function PrototypeBar() {
  if (!params.has("combine")) return null;
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    next.set(name, value);
    window.location.assign(`?${next}${window.location.hash}`);
  };
  const choice = (name: string, label: string, values: readonly string[], value: string) => (
    <label>
      {label}{" "}
      <select value={value} onChange={(e) => set(name, e.target.value)}>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="arc-proto-bar" role="toolbar" aria-label="Prototype variants">
      <strong>Prototype #392</strong>
      {choice("combine", "combine", ["0", "1"], COMBINE ? "1" : "0")}
      {choice("marker", "marker", MARKERS, MARKER)}
      {choice("label", "label", LABELS, LABEL)}
      {choice("flow", "flow", FLOWS, FLOW)}
      {FLOW === "dots" && choice("dots", "dots/s", RATES.toSorted(), String(DOTS))}
      {FLOW === "dots" && choice("speed", "speed", Object.keys(SPEEDS), SPEED)}
      {FLOW !== "0" && FLOW !== "dash" && choice("ease", "ease", EASES, EASE)}
    </div>
  );
}
