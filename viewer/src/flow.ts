import type { ImpactSide } from "../../src/core/views/index.ts";
import { lengthOf, type Point } from "../../src/render/polyline.ts";
import type { Flow } from "../../src/schema/bundle.ts";

/** An edge as laid out: a two-way one runs from either end. */
export interface FlowEdge {
  from: string;
  to: string;
  points: readonly Point[];
  twoWay: boolean;
}

/** What is highlighted on the canvas, as far as flow cares. */
export interface Highlight {
  /** The picked boxes, in the order they were picked; every edge between two of them is a route edge. */
  picks: readonly string[];
  /** The edges a Lens with a direction lights. */
  lit?: ReadonlyMap<string, boolean>;
  /** An impact Lens's side of each node, the origin's `origin`. */
  sides?: ReadonlyMap<string, ImpactSide | undefined>;
}

export interface Motion {
  relay: boolean;
  /** Px a second. */
  speed: number;
  /** The pulse's length in px, so a loop rests only once the pulse has left the last line; 0 for dots. */
  tail: number;
}

/** One edge's part in a relay: its points the way the relay runs, when it leaves its start, and the whole loop, in ms. */
export interface RelayLeg {
  points: readonly Point[];
  start: number;
  period: number;
}

/** The edges that flow without hover, by `from>to`, and with relay on, each one's leg. */
export interface FlowPlan {
  flows: Set<string>;
  relay?: Map<string, RelayLeg>;
}

/** The rest after a relay reaches its last box, before it starts again. */
export const RELAY_PAUSE = 600;

type Legs = Map<string, { points: readonly Point[]; start: number }>;
const keyOf = (e: { from: string; to: string }) => `${e.from}>${e.to}`;

/**
 * Which edges flow on their own: every edge of a highlighted set, the picked route's and a Lens's lit ones.
 * With relay on, each set plays as a relay. The route relays from its sources. An impact Lens converges on
 * its origin from upstream, every branch arriving together, then leaves it downstream. Any other Lens
 * relays from its own sources.
 */
export function flowPlan(edges: readonly FlowEdge[], { picks, lit, sides }: Highlight, motion: Motion): FlowPlan {
  const picked = new Set(picks);
  const route = edges.filter((e) => picked.has(e.from) && picked.has(e.to));
  const lens = edges.filter((e) => lit?.get(keyOf(e)) === true);
  const flows = new Set([...route, ...lens].map(keyOf));
  if (!motion.relay || flows.size === 0) return { flows };
  const ms = (points: readonly Point[]) => (lengthOf(points) / motion.speed) * 1000;
  const legs = schedule(route, picks, ms);
  const origin = [...(sides ?? [])].find(([, side]) => side === "origin")?.[0];
  if (origin === undefined) for (const [k, l] of schedule(lens, [], ms)) legs.set(k, l);
  else {
    const on = (side: ImpactSide) => lens.filter((e) => [e.from, e.to].every((n) => n === origin || sides?.get(n) === side));
    const up = converging(on("upstream"), origin, ms);
    const lag = arrival(up, ms);
    for (const [k, l] of up) legs.set(k, l);
    for (const [k, l] of schedule(on("downstream"), [origin], ms, [origin])) legs.set(k, { ...l, start: l.start + lag });
    // A lit edge from one side to the other relays after the upstream side arrives.
    for (const [k, l] of schedule(lens.filter((e) => !legs.has(keyOf(e))), [origin], ms)) legs.set(k, { ...l, start: l.start + lag });
  }
  const period = arrival(legs, ms) + (motion.tail / motion.speed) * 1000 + RELAY_PAUSE;
  return { flows, relay: new Map([...legs].map(([k, l]) => [k, { ...l, period }])) };
}

const arrival = (legs: Legs, ms: (points: readonly Point[]) => number) => Math.max(0, ...[...legs.values()].map((l) => l.start + ms(l.points)));

/**
 * When each edge leaves: when the relay reaches its box. It walks from `sources`, else from the boxes no
 * edge enters (a two-way edge enters both its ends), splitting at branches. A box leaves once every one-way
 * edge into it has arrived, so a merge waits for its latest arrival. A two-way edge runs away from the box
 * the relay reaches first. In a cycle, the earliest box reached goes on anyway; with nothing reached, the
 * first of `order` with an edge to leave by starts. Each edge runs once. O(V + E), bar cycles.
 */
function schedule(edges: readonly FlowEdge[], order: readonly string[], ms: (points: readonly Point[]) => number, sources?: readonly string[]): Legs {
  const leaving = new Map<string, FlowEdge[]>();
  const waiting = new Map<string, number>();
  const touched = new Set<string>();
  for (const e of edges) {
    for (const n of e.twoWay ? [e.from, e.to] : [e.from]) leaving.set(n, leaving.get(n) ?? []).get(n)!.push(e);
    if (e.twoWay) touched.add(e.from).add(e.to);
    else waiting.set(e.to, (waiting.get(e.to) ?? 0) + 1);
  }
  const nodes = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  const arrive = new Map<string, number>();
  const done = new Set<string>();
  const queue: string[] = [];
  const queued = new Set<string>();
  const reach = (n: string, at: number) => {
    arrive.set(n, Math.max(arrive.get(n) ?? 0, at));
    if (done.has(n) || queued.has(n) || waiting.get(n)) return;
    queue.push(n);
    queued.add(n);
  };
  for (const n of sources ?? nodes.filter((n) => !waiting.get(n) && !touched.has(n))) reach(n, 0);
  const legs: Legs = new Map();
  for (let left = edges.length, next = 0; left > 0; ) {
    let n = next < queue.length ? queue[next++] : undefined;
    if (n === undefined) {
      const blocked = [...arrive.keys()].filter((m) => !done.has(m)).sort((a, b) => arrive.get(a)! - arrive.get(b)!)[0];
      n = blocked ?? [...order, ...nodes].find((m) => leaving.get(m)?.some((e) => !legs.has(keyOf(e))))!;
      if (blocked === undefined) arrive.set(n, Math.max(0, ...arrive.values()));
    }
    if (done.has(n)) continue;
    done.add(n);
    for (const e of leaving.get(n) ?? []) {
      if (legs.has(keyOf(e))) continue;
      left--;
      const forth = e.from === n;
      const points = forth ? e.points : [...e.points].reverse();
      const start = arrive.get(n)!;
      legs.set(keyOf(e), { points, start });
      const other = forth ? e.to : e.from;
      if (!e.twoWay) waiting.set(other, waiting.get(other)! - 1);
      reach(other, start + ms(points));
    }
  }
  return legs;
}

/** The relay run backwards from `anchor`: every edge flows toward it, timed so that every branch arrives together. */
function converging(edges: readonly FlowEdge[], anchor: string, ms: (points: readonly Point[]) => number): Legs {
  const flipped = new Map(edges.map((e) => [`${e.to}>${e.from}`, e]));
  const back = schedule(
    edges.map((e) => ({ ...e, from: e.to, to: e.from, points: [...e.points].reverse() })),
    [anchor],
    ms,
    [anchor],
  );
  const end = arrival(back, ms);
  return new Map([...back].map(([k, l]) => [keyOf(flipped.get(k)!), { points: [...l.points].reverse(), start: end - l.start - ms(l.points) }]));
}

/** Each named speed in px a second, per style; a number is px a second as it stands. */
const SPEEDS = { dash: { slow: 13, normal: 27, fast: 53 }, dots: { slow: 60, normal: 120, fast: 240 }, pulse: { slow: 180, normal: 360, fast: 720 } } as const;

/** The pulse's length and stroke width per size, in px. */
export const PULSE_SIZES = { s: [24, 3], m: [56, 5], l: [110, 8] } as const;

/** A `flow` setting whose style moves. */
export type Moving = Flow & { style: "dash" | "dots" | "pulse" };

export const isMoving = (flow: Flow): flow is Moving => flow.style !== "off";

/** A flow setting's speed in px a second. */
export const speedOf = (flow: Moving) => (typeof flow.speed === "number" ? flow.speed : SPEEDS[flow.style][flow.speed]);
