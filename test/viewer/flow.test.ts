import { describe, expect, it } from "vitest";
import { flowPlan, RELAY_PAUSE, type FlowEdge } from "../../viewer/src/flow.ts";

/** A straight edge `length` px long, from x = 0. */
const edge = (from: string, to: string, length: number, twoWay = false): FlowEdge => ({ from, to, twoWay, points: [{ x: 0, y: 0 }, { x: length, y: 0 }] });
/** At 1000 px/s, a pixel takes a millisecond. */
const motion = { relay: true, speed: 1000, tail: 0 };
/** Each leg as `[key, start ms, reversed]`, where reversed means it runs from the edge's `to` end. */
const legs = (plan: ReturnType<typeof flowPlan>) => [...(plan.relay ?? [])].map(([key, leg]) => [key, leg.start, leg.points[0]!.x !== 0]);

describe("flowPlan", () => {
  it("flows nothing when nothing is highlighted", () => {
    expect(flowPlan([edge("a", "b", 100)], { picks: [] }, motion)).toEqual({ flows: new Set() });
  });

  it("relays along a picked route in order, each edge leaving its box when the relay arrives there", () => {
    const plan = flowPlan([edge("a", "b", 100), edge("b", "c", 50), edge("c", "x", 10)], { picks: ["a", "b", "c"] }, motion);
    expect(plan.flows).toEqual(new Set(["a>b", "b>c"]));
    expect(legs(plan)).toEqual([
      ["a>b", 0, false],
      ["b>c", 100, false],
    ]);
    expect(plan.relay?.get("a>b")?.period).toBe(150 + RELAY_PAUSE);
  });

  it("flows every highlighted edge at once when relay is off", () => {
    expect(flowPlan([edge("a", "b", 100), edge("b", "c", 50)], { picks: ["a", "b", "c"] }, { ...motion, relay: false })).toEqual({ flows: new Set(["a>b", "b>c"]) });
  });

  it("starts branches together, and waits at a merge for the latest arrival", () => {
    const edges = [edge("a", "b", 100), edge("a", "c", 300), edge("b", "d", 100), edge("c", "d", 100), edge("d", "e", 50)];
    expect(legs(flowPlan(edges, { picks: ["a", "b", "c", "d", "e"] }, motion))).toEqual([
      ["a>b", 0, false],
      ["a>c", 0, false],
      ["b>d", 100, false],
      ["c>d", 300, false],
      ["d>e", 400, false],
    ]);
  });

  it("runs a two-way edge away from the box the relay reaches first", () => {
    const edges = [edge("c", "b", 100), edge("a", "b", 80, true)];
    expect(legs(flowPlan(edges, { picks: ["a", "b", "c"] }, motion))).toEqual([
      ["c>b", 0, false],
      ["a>b", 100, true],
    ]);
  });

  it("starts a cycle, or a chain of two-way edges, at the first-picked box", () => {
    const edges = [edge("a", "b", 100, true), edge("b", "c", 100, true)];
    expect(legs(flowPlan(edges, { picks: ["c", "a", "b"] }, motion))).toEqual([
      ["b>c", 0, true],
      ["a>b", 100, true],
    ]);
  });

  it("converges an impact Lens's upstream side on the origin together, then leaves it downstream", () => {
    const edges = [edge("x", "o", 100), edge("y", "x", 100), edge("z", "o", 300), edge("o", "w", 100), edge("q", "r", 10)];
    const lit = new Map(edges.map((e) => [`${e.from}>${e.to}`, e.from !== "q"]));
    const sides = new Map([["o", "origin"], ["x", "upstream"], ["y", "upstream"], ["z", "upstream"], ["w", "downstream"]] as const);
    const plan = flowPlan(edges, { picks: [], lit, sides }, motion);
    expect(plan.flows).toEqual(new Set(["x>o", "y>x", "z>o", "o>w"]));
    expect(new Map(legs(plan).map(([k, ...rest]) => [k, rest]))).toEqual(
      new Map([
        ["y>x", [100, false]],
        ["x>o", [200, false]],
        ["z>o", [0, false]],
        ["o>w", [300, false]],
      ]),
    );
  });

  it("relays a path Lens from its own sources, and adds the pulse's length to the loop", () => {
    const edges = [edge("a", "b", 100), edge("b", "c", 100)];
    const lit = new Map([["a>b", true], ["b>c", true]]);
    const plan = flowPlan(edges, { picks: [], lit }, { ...motion, tail: 50 });
    expect(legs(plan)).toEqual([
      ["a>b", 0, false],
      ["b>c", 100, false],
    ]);
    expect(plan.relay?.get("b>c")?.period).toBe(200 + 50 + RELAY_PAUSE);
  });

  it("gives every lit edge of an impact Lens a leg, even one that joins its upstream side to its downstream side", () => {
    const edges = [edge("x", "o", 100), edge("o", "w", 100), edge("x", "w", 100)];
    const lit = new Map(edges.map((e) => [`${e.from}>${e.to}`, true]));
    const sides = new Map([["o", "origin"], ["x", "upstream"], ["w", "downstream"]] as const);
    const plan = flowPlan(edges, { picks: [], lit, sides }, motion);
    expect([...plan.relay!.keys()].sort()).toEqual([...plan.flows].sort());
  });

  it("plans a large layered route in linear time", () => {
    const layers = 20;
    const width = 50;
    const id = (l: number, i: number) => `n${l}-${i}`;
    const edges = Array.from({ length: layers - 1 }, (_, l) => Array.from({ length: width }, (_, i) => [edge(id(l, i), id(l + 1, i), 100), edge(id(l, i), id(l + 1, (i + 1) % width), 100), edge(id(l, i), id(l + 1, (i + 7) % width), 100)])).flat(2);
    const picks = Array.from({ length: layers }, (_, l) => Array.from({ length: width }, (_, i) => id(l, i))).flat();
    const started = performance.now();
    const plan = flowPlan(edges, { picks }, motion);
    expect(performance.now() - started).toBeLessThan(100);
    expect(plan.relay?.size).toBe(edges.length);
    expect(plan.relay?.get(`${id(layers - 2, 0)}>${id(layers - 1, 0)}`)?.start).toBe((layers - 2) * 100);
  });
});
