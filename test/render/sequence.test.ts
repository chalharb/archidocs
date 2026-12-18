import { beforeAll, describe, expect, it } from "vitest";
import { type ResolvedDynamicView } from "../../src/core/index.ts";
import { dynamicView } from "../support/views.ts";
import { layoutSequence, sequenceMessages, SEQUENCE, type SequenceFrame, type SequenceLayout } from "../../src/render/index.ts";
import type { Bundle } from "../../src/schema/bundle.ts";
import { textWidth } from "../../src/render/text.ts";
import { checkoutScenarioWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";
import { load, nested } from "../support/fragments.ts";

let bundle: Bundle;
let view: ResolvedDynamicView;
const names = (id: string) => bundle.elements.find((e) => e.id === id)?.name ?? id;

beforeAll(async () => {
  const loaded = await loadWorkspace(checkoutScenarioWorkspace);
  expect(loaded.issues).toEqual([]);
  bundle = loaded.bundle;
  view = dynamicView(bundle, "shop:full-checkout")!;
});

const api = "shop:checkout-api";
const rowOf = (layout: SequenceLayout, key: string) => layout.rows.find((r) => r.key === key)!;
const columnOf = (layout: SequenceLayout, id: string) => layout.columns.find((c) => c.id === id)!;

describe("sequence layout of the 46-Step full checkout", () => {
  it("has one row per Step, numbered in order and running down the page", () => {
    const layout = layoutSequence(view, { name: names });

    expect(layout.rows.map((r) => r.key)).toEqual(Array.from({ length: 46 }, (_, i) => String(i + 1)));
    for (const [i, row] of layout.rows.entries()) if (i > 0) expect(row.y).toBeGreaterThan(layout.rows[i - 1]!.y);
    expect(layout.rows[0]!.y).toBeGreaterThan(SEQUENCE.header);
    expect(layout.height).toBeGreaterThan(layout.rows.at(-1)!.y);
  });

  it("puts one column per participant, in participant order, left to right without overlapping", () => {
    const layout = layoutSequence(view, { name: names });

    expect(layout.columns.map((c) => c.id)).toEqual(view.participants);
    expect(layout.columns).toHaveLength(16);
    for (const [j, col] of layout.columns.entries()) {
      if (j === 0) {
        expect(col.x - col.width / 2).toBeGreaterThanOrEqual(0);
        continue;
      }
      const before = layout.columns[j - 1]!;
      expect(col.x - col.width / 2 - (before.x + before.width / 2)).toBeGreaterThanOrEqual(SEQUENCE.columnGap - 0.01);
    }
    const last = layout.columns.at(-1)!;
    expect(layout.width).toBeGreaterThanOrEqual(last.x + last.width / 2);
  });

  it("makes each header wide enough for its whole name, however long", () => {
    const long = "Customer Identity and Access Management Server";
    expect(long.length).toBeGreaterThanOrEqual(40);
    const layout = layoutSequence(view, { name: (id) => (id === api ? long : names(id)) });

    expect(columnOf(layout, api).width).toBeGreaterThanOrEqual(textWidth(long, SEQUENCE.nameSize, 700) + SEQUENCE.headerPad);
    for (const col of layout.columns) expect(col.width, col.id).toBeGreaterThanOrEqual(textWidth(col.id === api ? long : names(col.id), SEQUENCE.nameSize, 700) + SEQUENCE.headerPad);
  });

  it("leaves every label room between the two lifelines it joins", () => {
    const layout = layoutSequence(view, { name: names });

    for (const row of layout.rows) {
      const [a, b] = [columnOf(layout, row.from).x, columnOf(layout, row.to).x];
      expect(Math.abs(b - a), `Step ${row.key}`).toBeGreaterThanOrEqual(row.labelWidth + SEQUENCE.labelPad - 0.01);
    }
  });

  it("places each column as far left as its lower bounds allow: one bound is tight", () => {
    const layout = layoutSequence(view, { name: names });

    for (const [j, col] of layout.columns.entries()) {
      if (j === 0) continue;
      const before = layout.columns[j - 1]!;
      const bounds = [before.x + before.width / 2 + col.width / 2 + SEQUENCE.columnGap];
      for (const row of layout.rows) {
        const ends = [layout.columns.findIndex((c) => c.id === row.from), layout.columns.findIndex((c) => c.id === row.to)];
        if (Math.max(...ends) === j) bounds.push(layout.columns[Math.min(...ends)]!.x + row.labelWidth + SEQUENCE.labelPad);
      }
      expect(Math.max(...bounds), col.id).toBeCloseTo(col.x, 5);
    }
  });

  it("opens an activation bar on a sync call and closes it at the call's return, nesting deeper calls", () => {
    const layout = layoutSequence(view, { name: names });
    const bars = (id: string) => layout.activations.filter((a) => a.participant === id).map((a) => [a.top, a.bottom, a.depth]);
    const y = (key: string) => rowOf(layout, key).y;

    expect(bars(api)).toEqual([
      [y("2"), y("17"), 0],
      [y("20"), y("35"), 0],
    ]);
    expect(bars("identity:auth")).toEqual([
      [y("3"), y("4"), 0],
      [y("21"), y("22"), 0],
    ]);
    expect(bars("shop:pricing")).toEqual([[y("7"), y("10"), 0]]);
    expect(bars("payments:payments-api")).toEqual([[y("27"), y("33"), 0]]);
  });

  it("gives async calls and event Steps no activation bar", () => {
    const layout = layoutSequence(view, { name: names });

    expect(layout.activations.filter((a) => a.participant === "shop:email-provider")).toEqual([]);
    expect(layout.activations.filter((a) => a.participant === api && a.top === rowOf(layout, "37").y)).toEqual([]);
  });

  it("ends each arrow on the edge of the activation bar it meets, else on the lifeline", () => {
    const layout = layoutSequence(view, { name: names });
    const x = (id: string) => columnOf(layout, id).x;

    // Step 3: Checkout API (bar open since Step 2) calls Auth Service, opening a bar there.
    expect(rowOf(layout, "3").x1).toBe(x(api) + SEQUENCE.bar / 2);
    expect(rowOf(layout, "3").x2).toBe(x("identity:auth") - SEQUENCE.bar / 2);
    // Step 46: async to the Email Provider, whose lifeline has no bar.
    expect(rowOf(layout, "46").x2).toBe(x("shop:email-provider"));
  });

  it("styles each row by what the Step is: sync, async, return or event", () => {
    const layout = layoutSequence(view, { name: names });
    const style = (key: string) => rowOf(layout, key).style;

    expect([style("2"), style("4"), style("37"), style("46")]).toEqual(["sync", "return", "event", "async"]);
  });

  it("styles a Step over a bidirectional Relationship `bidirectional`, whichever way it goes", async () => {
    const { bundle: two } = await loadWorkspace({
      ...checkoutScenarioWorkspace,
      "shop/live.yaml": "services:\n  live:\n    name: Live\n    relationships:\n      - to: payments:payments-api\n        interaction: bidirectional\n        description: Streams\n",
      "shop/stream.yaml": "views:\n  dynamic:\n    stream:\n      title: Stream\n      steps:\n        - { from: live, to: payments:payments-api }\n        - { from: payments:payments-api, to: live }\n",
    });
    expect(sequenceMessages(dynamicView(two, "shop:stream")!).map((m) => m.style)).toEqual(["bidirectional", "bidirectional"]);
  });

  it("labels a Step by its summary, or by plain text from a long Markdown description", async () => {
    const { bundle: two } = await loadWorkspace({
      ...checkoutScenarioWorkspace,
      "shop/live.yaml": "services:\n  live:\n    name: Live\n    relationships:\n      - to: payments:payments-api\n",
      "shop/stream.yaml":
        'views:\n  dynamic:\n    stream:\n      title: Stream\n      steps:\n        - { from: live, to: payments:payments-api, summary: Streams }\n        - { from: live, to: payments:payments-api, description: "# Stream\\n\\nA **long** write-up.\\n\\n| a | b |" }\n',
    });
    expect(sequenceMessages(dynamicView(two, "shop:stream")!).map((m) => m.label)).toEqual(["Streams", "Stream"]);
  });

  it("is a pure function: the same View gives the same layout", () => {
    expect(layoutSequence(view, { name: names })).toEqual(layoutSequence(view, { name: names }));
  });
});

describe("Show brokers", () => {
  it("splits each event Step into a publish leg `na` and a deliver leg `nb` through the broker's lifeline", () => {
    const messages = sequenceMessages(view, { brokers: true });
    const legs = messages.filter((m) => m.n === 37 || m.n === 42).map((m) => [m.key, m.from, m.to, m.style]);

    expect(messages).toHaveLength(48);
    expect(legs).toEqual([
      ["37a", "payments:payments-api", "platform:event-bus", "event"],
      ["37b", "platform:event-bus", api, "event"],
      ["42a", "fulfilment:shipping-api", "platform:event-bus", "event"],
      ["42b", "platform:event-bus", api, "event"],
    ]);
  });

  it("adds the broker as a column right after the publisher of its first event Step", () => {
    const layout = layoutSequence(view, { name: names, brokers: true });
    const ids = layout.columns.map((c) => c.id);

    expect(ids).toHaveLength(17);
    expect(ids.indexOf("platform:event-bus")).toBe(ids.indexOf("payments:payments-api") + 1);
    expect(layout.rows.map((r) => r.key)).toContain("42b");
  });

  it("draws one event arrow per event Step without brokers, labelled with the broker and channel", () => {
    const messages = sequenceMessages(view);
    const event = messages.find((m) => m.n === 37)!;

    expect(messages).toHaveLength(46);
    expect(event).toMatchObject({ key: "37", from: "payments:payments-api", to: api, style: "event", via: "platform:event-bus", channel: "payment-events" });
  });
});

describe("sequence frames", () => {
  it("draws each fragment as a frame around its rows, nested frames inset inside their parent", async () => {
    const { bundle: b, issues } = await load(nested);
    expect(issues).toEqual([]);
    const flow = dynamicView(b, "shop:flow")!;
    const layout = layoutSequence(flow, { name: (id) => id });
    expect(layout.frames.map((f) => f.operator)).toEqual(["alt", "loop", "par"]);

    const [alt, loop, par] = layout.frames as [SequenceFrame, SequenceFrame, SequenceFrame];
    const rowsIn = (first: number, last: number) => layout.rows.filter((r) => r.n >= first && r.n <= last);
    for (const [frame, first, last] of [[alt, 2, 3], [loop, 4, 6], [par, 4, 5]] as const) {
      for (const r of rowsIn(first, last)) {
        expect(r.y, `${frame.operator} row ${r.n}`).toBeGreaterThan(frame.y);
        expect(r.y).toBeLessThan(frame.y + frame.height);
        expect(Math.min(r.x1, r.x2)).toBeGreaterThan(frame.x);
        expect(Math.max(r.x1, r.x2)).toBeLessThan(frame.x + frame.width);
      }
    }
    // The par frame lies inside the loop with room to spare on every side, and the loop frame holds its tag clear of the par's.
    expect(par.x - loop.x).toBeGreaterThanOrEqual(SEQUENCE.frameInset);
    expect(loop.x + loop.width - (par.x + par.width)).toBeGreaterThanOrEqual(SEQUENCE.frameInset);
    expect(par.y - loop.y).toBeGreaterThanOrEqual(SEQUENCE.frameHead);
    expect(loop.y + loop.height - (par.y + par.height)).toBeGreaterThanOrEqual(SEQUENCE.frameFoot);
    // Frames are in the chart, and the steps outside them (1 and 7) are in none.
    for (const f of layout.frames) expect(f.x + f.width).toBeLessThanOrEqual(layout.width);
    for (const f of layout.frames) expect(f.x).toBeGreaterThanOrEqual(0);
    expect(rowOf(layout, "1").y).toBeLessThan(alt.y);
    expect(rowOf(layout, "7").y).toBeGreaterThan(loop.y + loop.height);
    // Operands: alt's second starts below its first, with `[else]` as its guard; the first guard is the author's.
    expect(alt.operands.map((o) => o.guard)).toEqual(["[cache hit]", "[else]"]);
    expect(alt.operands[1]!.top).toBeGreaterThan(rowOf(layout, "2").y);
    expect(alt.operands[1]!.top).toBeLessThan(rowOf(layout, "3").y);
  });

  it("draws only the operands that hold a row, the first of them at the frame's top", async () => {
    const { bundle: b } = await load("- alt:\n    - when: a\n      steps:\n        - { from: cache, to: web }\n    - else: true\n      steps:\n        - { from: web, to: api }");
    const layout = layoutSequence(dynamicView(b, "shop:flow")!, { name: (id) => id });
    const [f] = layout.frames;
    expect(f!.operands).toEqual([expect.objectContaining({ top: f!.y, guard: "[else]" })]);
    expect(rowOf(layout, "2").y).toBeGreaterThan(f!.y);
    expect(rowOf(layout, "2").y).toBeLessThan(f!.y + f!.height);
  });

  it("makes a frame wide enough for its tag and guard", async () => {
    const { bundle: b } = await load("- loop:\n    when: a very long guard that no two columns could ever hold between them\n    steps:\n      - { from: web, to: api }");
    const layout = layoutSequence(dynamicView(b, "shop:flow")!, { name: (id) => id });
    const [f] = layout.frames;
    expect(f!.width).toBeGreaterThanOrEqual(f!.tagWidth + textWidth("[a very long guard that no two columns could ever hold between them]", SEQUENCE.subSize));
    expect(f!.x + f!.width).toBeLessThanOrEqual(layout.width);
  });
});
