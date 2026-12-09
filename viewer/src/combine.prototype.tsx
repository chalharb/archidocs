// PROTOTYPE (#392), throwaway: draws a pair of edges that run both ways as one line.
// Read from the page's query string, before the `#`: `?combine=1&marker=ends|mid&label=none|count|words|stack&flow=dash|dots|pulse|0&dots=1..5&speed=slow|normal|fast&ease=linear|ease-in|ease-out|ease-in-out&psize=s|m|l&pcolor=yellow|ink|accent|white&pglow=none|soft|strong&relay=1|0`.
import type { ResolvedView, ViewEdge } from "../../src/core/views/index.ts";
import type { BundleRelationship } from "../../src/schema/bundle.ts";
import type { CSSProperties } from "react";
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
/** Dot speeds in px/s. A pulse sweeps 3 times as fast, so `normal` (360px/s) keeps about the earlier 1.1s sweep of a ~330px half-edge. */
const SPEEDS = { normal: 120, slow: 60, fast: 240 } as const;
const PULSE_SPEED = 3;
/** A pulse's length, capped at half the line so a short edge still shows a gap, and its width. */
const PSIZES = { m: [56, 5], s: [24, 3], l: [110, 8] } as const;
const PSIZE = pick("psize", Object.keys(PSIZES) as (keyof typeof PSIZES)[]);
const PCOLORS = { yellow: "--here", ink: "--ink", accent: "--path", white: "--on-plate" } as const;
const PCOLOR = pick("pcolor", Object.keys(PCOLORS) as (keyof typeof PCOLORS)[]);
const PGLOWS = { soft: "drop-shadow(0 0 2px var(--pulse))", none: "none", strong: "drop-shadow(0 0 3px var(--pulse)) drop-shadow(0 0 8px var(--pulse))" } as const;
const PGLOW = pick("pglow", Object.keys(PGLOWS) as (keyof typeof PGLOWS)[]);
const SPEED = pick("speed", Object.keys(SPEEDS) as (keyof typeof SPEEDS)[]);
const RELAY = pick("relay", ["1", "0"]) === "1" && (FLOW === "pulse" || FLOW === "dots");
/** The rest after a relay reaches the last box, before it starts again. */
const RELAY_PAUSE = 600;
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
export function FlowDash({ points, both, relay }: { points: readonly Point[]; both: boolean; relay?: RelayLeg }) {
  if (FLOW === "0") return null;
  return (
    <g className={`arc-flowing arc-flowing-${FLOW}`} style={FLOW === "pulse" ? ({ "--pulse": `var(${PCOLORS[PCOLOR]})`, strokeWidth: PSIZES[PSIZE][1], filter: PGLOWS[PGLOW] } as CSSProperties) : undefined} aria-hidden="true">
      {relay ? <Relay leg={relay} /> : (both ? halves(points) : [points]).map((ps, i) => (FLOW === "dots" ? <Dots key={i} points={ps} /> : FLOW === "pulse" ? <Pulse key={i} points={ps} /> : <path key={i} d={path(ps)} />))}
    </g>
  );
}

/** One edge's part in a relay: its points the way the relay runs, when its head leaves the start, and the whole relay's length, in ms. */
export interface RelayLeg {
  points: readonly Point[];
  start: number;
  period: number;
}

interface RouteEdge {
  from: string;
  to: string;
  points: readonly Point[];
}

const relaySpeed = () => SPEEDS[SPEED] * (FLOW === "pulse" ? PULSE_SPEED : 1);

type Key = `${string}>${string}`;
type Legs = Map<Key, { points: readonly Point[]; start: number }>;
const keyOf = (e: RouteEdge): Key => `${e.from}>${e.to}`;

/**
 * When each edge's pulse (or dot) leaves, in ms: each leaves a box when the relay reaches it. It walks from
 * `sources`, or else from the boxes no edge enters (a two-way edge enters both its ends), splitting at branches
 * and, where branches merge, waiting for the latest arrival. A two-way edge runs away from the box the relay reaches
 * first. With nothing to start from (a cycle), it starts at the first of `order`. Each edge is visited once.
 */
function schedule(edges: readonly RouteEdge[], isTwoWay: (key: Key) => boolean, order: readonly string[], sources?: readonly string[]): Legs {
  const oneWayInto = (n: string, left: Set<RouteEdge>) => [...left].filter((e) => e.to === n && !isTwoWay(keyOf(e)));
  const speed = relaySpeed() / 1000;
  const left = new Set(edges);
  const arrive = new Map<string, number>();
  const legs: Legs = new Map();
  const nodes = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  for (const n of sources ?? nodes.filter((n) => oneWayInto(n, left).length === 0 && !edges.some((e) => isTwoWay(keyOf(e)) && (e.from === n || e.to === n)))) arrive.set(n, 0);
  const done = new Set<string>();
  while (left.size > 0) {
    const reached = [...arrive.keys()].filter((n) => !done.has(n));
    if (reached.length === 0) {
      // Nothing reached is left to leave from: a cycle, or edges cut off from every source. Start again at the first in order.
      const leaves = (p: string) => [...left].some((e) => e.from === p || (isTwoWay(keyOf(e)) && e.to === p));
      const fresh = [...order, ...nodes].find(leaves)!;
      arrive.set(fresh, Math.max(0, ...arrive.values()));
      done.delete(fresh);
      continue;
    }
    // Leave first from a box no other live branch can still reach, so merges wait for their latest arrival; else the earliest.
    const ready = reached.filter((n) => {
      const live = new Set(reached.filter((m) => m !== n));
      for (const m of live) for (const e of left) if (e.from === m && e.to !== n) live.add(e.to);
      return oneWayInto(n, left).every((e) => !live.has(e.from));
    });
    const n = (ready.length > 0 ? ready : reached).sort((a, b) => arrive.get(a)! - arrive.get(b)!)[0]!;
    done.add(n);
    for (const e of [...left]) {
      const forth = e.from === n;
      if (!forth && !(isTwoWay(keyOf(e)) && e.to === n)) continue;
      left.delete(e);
      const points = forth ? e.points : [...e.points].reverse();
      const start = arrive.get(n)!;
      legs.set(keyOf(e), { points, start });
      const other = forth ? e.to : e.from;
      arrive.set(other, Math.max(arrive.get(other) ?? 0, start + lengthOf(points) / speed));
    }
  }
  return legs;
}

const travel = (points: readonly Point[]) => lengthOf(points) / (relaySpeed() / 1000);
const arrival = (legs: Legs) => Math.max(0, ...[...legs.values()].map((l) => l.start + travel(l.points)));

/** The same relay run backwards: every edge flows toward `anchor`, timed so all branches arrive there together. */
function converging(edges: readonly RouteEdge[], isTwoWay: (key: Key) => boolean, anchor: string): Legs {
  const flipped = new Map(edges.map((e) => [keyOf({ ...e, from: e.to, to: e.from }), e]));
  const back = schedule([...flipped.values()].map((e) => ({ from: e.to, to: e.from, points: [...e.points].reverse() })), (k) => isTwoWay(keyOf(flipped.get(k)!)), [anchor], [anchor]);
  const end = arrival(back);
  return new Map([...back].map(([k, l]) => [keyOf(flipped.get(k)!), { points: [...l.points].reverse(), start: end - l.start - travel(l.points) }]));
}

/** Each edge in a highlighted set flows, so the set can be played as a relay. */
export interface FlowPlan {
  flows: Set<string>;
  relay?: Map<string, RelayLeg>;
}

/**
 * Which edges flow on their own, without hover: one shared rule for every highlighted set. The picked route, and the
 * edges a Lens lights, each flow; with `relay` on, each plays as a relay. An impact Lens has an anchor, its origin:
 * the upstream side flows toward it and arrives together, then the downstream side flows out of it. Any other set
 * relays from its own sources. A Team Lens (`lit` left out by the caller) and Compare marks don't flow: they don't say
 * which way anything goes.
 */
export function flowPlan(edges: readonly RouteEdge[], picks: readonly string[], lit: ReadonlyMap<string, boolean> | undefined, sides: ReadonlyMap<string, { side?: string } | undefined>, isTwoWay: (key: Key) => boolean): FlowPlan {
  const route = edges.filter((e) => picks.includes(e.from) && picks.includes(e.to));
  const lens = edges.filter((e) => lit?.get(keyOf(e)) === true);
  const flows = new Set([...route, ...lens].map(keyOf));
  if (!RELAY || flows.size === 0) return { flows };
  const legs: Legs = schedule(route, isTwoWay, picks);
  const origin = [...sides].find(([, m]) => m?.side === "origin")?.[0];
  if (origin === undefined) for (const [k, l] of schedule(lens, isTwoWay, [])) legs.set(k, l);
  else {
    const on = (side: string) => lens.filter((e) => [e.from, e.to].every((n) => n === origin || sides.get(n)?.side === side));
    const up = converging(on("upstream"), isTwoWay, origin);
    const lag = arrival(up);
    const down = schedule(on("downstream"), isTwoWay, [origin], [origin]);
    for (const [k, l] of up) legs.set(k, l);
    for (const [k, l] of down) legs.set(k, { ...l, start: l.start + lag });
  }
  const tail = FLOW === "pulse" ? PSIZES[PSIZE][0] / (relaySpeed() / 1000) : 0;
  const period = arrival(legs) + tail + RELAY_PAUSE;
  return { flows, relay: new Map([...legs].map(([k, l]) => [k, { ...l, period }])) };
}

/** Holds still, moves once over [start, end] with the chosen easing, then holds again, on a loop of `period` ms. */
function timing(start: number, end: number, period: number) {
  const [a, b] = [Math.max(start / period, 0.0001), Math.min(end / period, 0.9999)];
  const ease = (SPLINE[EASE] as { keySplines?: string }).keySplines ?? "0 0 1 1";
  return { dur: `${period}ms`, repeatCount: "indefinite", keyTimes: `0;${a};${b};1`, calcMode: "spline", keySplines: `0 0 1 1;${ease};0 0 1 1` };
}

/** A relay leg: the pulse sweeps once, or one dot travels once, then waits for the rest of the relay. */
function Relay({ leg: { points, start, period } }: { leg: RelayLeg }) {
  const length = lengthOf(points);
  const speed = relaySpeed() / 1000;
  if (FLOW === "dots")
    return (
      <circle r={3.5} opacity={0}>
        <animateMotion path={path(points)} keyPoints="0;0;1;1" {...timing(start, start + length / speed, period)} />
        <animate attributeName="opacity" values="0;1;0" keyTimes={`0;${start / period};${(start + length / speed) / period}`} calcMode="discrete" dur={`${period}ms`} repeatCount="indefinite" />
      </circle>
    );
  const seg = Math.min(PSIZES[PSIZE][0], length / 2);
  return (
    <path d={path(points)} style={{ strokeDasharray: `${seg} ${length + seg}`, strokeDashoffset: seg, animation: "none" }}>
      <animate attributeName="stroke-dashoffset" values={`${seg};${seg};${-length};${-length}`} {...timing(start, start + (length + seg) / speed, period)} />
    </path>
  );
}

const lengthOf = (points: readonly Point[]) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

/** One stroke sweeping the line at a fixed px/s: it enters just before the start and leaves just past the end. */
function Pulse({ points }: { points: readonly Point[] }) {
  const length = lengthOf(points);
  const seg = Math.min(PSIZES[PSIZE][0], length / 2);
  const style = {
    "--seg": `${seg}px`,
    "--length": `${length}px`,
    strokeDasharray: `${seg} ${length + seg}`,
    animationDuration: `${((length + seg) / (SPEEDS[SPEED] * PULSE_SPEED)) * 1000}ms`,
    animationTimingFunction: EASE,
  } as CSSProperties;
  return <path d={path(points)} style={style} />;
}

/**
 * Dots that each travel the whole line, eased start to end, one leaving every 1/DOTS s. The trip is rounded to a
 * whole number of those intervals, so the rate is exact and the speed is SPEEDS[SPEED] give or take half a gap per trip.
 */
function Dots({ points }: { points: readonly Point[] }) {
  const length = lengthOf(points);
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
      {(FLOW === "dots" || FLOW === "pulse") && choice("speed", "speed", Object.keys(SPEEDS), SPEED)}
      {FLOW === "pulse" && choice("psize", "size", Object.keys(PSIZES), PSIZE)}
      {FLOW === "pulse" && choice("pcolor", "colour", Object.keys(PCOLORS), PCOLOR)}
      {FLOW === "pulse" && choice("pglow", "glow", Object.keys(PGLOWS), PGLOW)}
      {FLOW !== "0" && FLOW !== "dash" && choice("ease", "ease", EASES, EASE)}
      {(FLOW === "dots" || FLOW === "pulse") && choice("relay", "relay", ["1", "0"], RELAY ? "1" : "0")}
    </div>
  );
}
