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
  /** The edges a Lens with a direction lights. A Team Lens's lit edges carry no direction, so the caller leaves them out. */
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
  const route = edges.filter((e) => picks.includes(e.from) && picks.includes(e.to));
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
  }
  const period = arrival(legs, ms) + (motion.tail / motion.speed) * 1000 + RELAY_PAUSE;
  return { flows, relay: new Map([...legs].map(([k, l]) => [k, { ...l, period }])) };
}

const arrival = (legs: Legs, ms: (points: readonly Point[]) => number) => Math.max(0, ...[...legs.values()].map((l) => l.start + ms(l.points)));

/**
 * When each edge leaves: when the relay reaches its box. It walks from `sources`, else from the boxes no
 * edge enters (a two-way edge enters both its ends), splitting at branches and, where branches merge,
 * waiting for the latest arrival. A two-way edge runs away from the box the relay reaches first. With
 * nothing to start from, as in a cycle, it starts at the first of `order` that has an edge to leave by.
 */
function schedule(edges: readonly FlowEdge[], order: readonly string[], ms: (points: readonly Point[]) => number, sources?: readonly string[]): Legs {
  const left = new Set(edges);
  const oneWayInto = (n: string) => [...left].filter((e) => e.to === n && !e.twoWay);
  const leaves = (n: string, e: FlowEdge) => e.from === n || (e.twoWay && e.to === n);
  const arrive = new Map<string, number>();
  const legs: Legs = new Map();
  const nodes = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  for (const n of sources ?? nodes.filter((n) => oneWayInto(n).length === 0 && !edges.some((e) => e.twoWay && (e.from === n || e.to === n)))) arrive.set(n, 0);
  const done = new Set<string>();
  while (left.size > 0) {
    const reached = [...arrive.keys()].filter((n) => !done.has(n));
    if (reached.length === 0) {
      const fresh = [...order, ...nodes].find((n) => [...left].some((e) => leaves(n, e)))!;
      arrive.set(fresh, Math.max(0, ...arrive.values()));
      done.delete(fresh);
      continue;
    }
    // Leave first from a box no other live branch can still reach, so a merge waits for its latest arrival; else the earliest.
    const ready = reached.filter((n) => {
      const live = new Set(reached.filter((m) => m !== n));
      for (const m of live) for (const e of left) if (e.from === m && e.to !== n) live.add(e.to);
      return oneWayInto(n).every((e) => !live.has(e.from));
    });
    const n = (ready.length > 0 ? ready : reached).sort((a, b) => arrive.get(a)! - arrive.get(b)!)[0]!;
    done.add(n);
    for (const e of [...left]) {
      if (!leaves(n, e)) continue;
      left.delete(e);
      const forth = e.from === n;
      const points = forth ? e.points : [...e.points].reverse();
      const start = arrive.get(n)!;
      legs.set(keyOf(e), { points, start });
      const other = forth ? e.to : e.from;
      arrive.set(other, Math.max(arrive.get(other) ?? 0, start + ms(points)));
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
