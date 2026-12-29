import { beforeAll, describe, expect, it } from "vitest";
import { dynamicView } from "../support/views.ts";
import { renderSequenceSvg, type RenderSource } from "../../src/render/index.ts";
import type { Bundle } from "../../src/schema/bundle.ts";
import { checkoutScenarioWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";
import { load, nested } from "../support/fragments.ts";

const source: RenderSource = { workspace: "acme-architecture", commit: "0123456789abcdef0123456789abcdef01234567", date: "2026-11-22T10:30:00+01:00" };
let bundle: Bundle;

beforeAll(async () => {
  ({ bundle } = await loadWorkspace(checkoutScenarioWorkspace));
});

const render = (id: string, brokers = false) => renderSequenceSvg({ bundle, view: dynamicView(bundle, id)!, source, brokers });

/** The text a reader sees, one string per `<text>` element, entities decoded. */
const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1]!.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
/** The Step arrows, by their data-step key. */
const arrows = (svg: string) => [...svg.matchAll(/<path data-step="([^"]+)"([^>]*)\/>/g)].map((m) => ({ key: m[1]!, attrs: m[2]! }));

describe("renderSequenceSvg", () => {
  it("draws the 46-Step full checkout exactly as its golden file, the same bytes every time", async () => {
    const svg = render("shop:full-checkout");

    await expect(svg).toMatchFileSnapshot("golden/sequence-full-checkout.svg");
    expect(render("shop:full-checkout")).toBe(svg);
  });

  it("orients arrowheads with plain `auto`, which every viewer supports", () => {
    const svg = render("shop:full-checkout");

    expect([...svg.matchAll(/<marker [^>]*orient="([^"]+)"/g)].map((m) => m[1])).toEqual(["auto", "auto"]);
  });

  it("titles the chart and gives its source line", () => {
    expect(texts(render("shop:pay")).slice(0, 2)).toEqual(["Pay for an order", "acme-architecture · 0123456 · 2026-11-22"]);
  });

  it("names each participant in its header and numbers every Step", () => {
    const seen = texts(render("shop:pay"));

    for (const name of ["Checkout API", "Payments API", "Fraud Scorer"]) expect(seen).toContain(name);
    for (const n of ["1", "2", "3", "4"]) expect(seen).toContain(n);
  });

  it("draws no Owner label in its headers with `viewer: owners: false`", () => {
    const off = { ...bundle, viewer: { ...bundle.viewer, owners: false } };
    const labelled = texts(render("shop:pay"));
    const bare = texts(renderSequenceSvg({ bundle: off, view: dynamicView(off, "shop:pay")!, source }));
    const codes = ["FUL", "GRO", "IDE", "ORD", "PAY"];

    expect(labelled.some((t) => codes.includes(t))).toBe(true);
    expect(bare).toEqual(labelled.filter((t) => !codes.includes(t)));
  });

  it("draws sync calls solid with a filled head, async solid with an open head and returns dashed with an open head", () => {
    const byKey = new Map(arrows(render("shop:full-checkout")).map((a) => [a.key, a.attrs]));

    expect(byKey.get("2")).toContain('marker-end="url(#head-filled)"');
    expect(byKey.get("2")).not.toContain("stroke-dasharray");
    expect(byKey.get("46")).toContain('marker-end="url(#head-open)"');
    expect(byKey.get("46")).not.toContain("stroke-dasharray");
    expect(byKey.get("4")).toContain('marker-end="url(#head-open)"');
    expect(byKey.get("4")).toContain("stroke-dasharray");
  });

  it("draws an event Step dotted with an open head", () => {
    const attrs = new Map(arrows(render("shop:full-checkout")).map((a) => [a.key, a.attrs])).get("37")!;

    expect(attrs).toContain('stroke-dasharray="2 4"');
    expect(attrs).toContain('marker-end="url(#head-open)"');
  });

  it("draws a Step over a bidirectional Relationship solid with an open head, either way", async () => {
    const { bundle: two } = await loadWorkspace({
      ...checkoutScenarioWorkspace,
      "shop/live.yaml": "services:\n  live:\n    name: Live\n    relationships:\n      - to: payments:payments-api\n        interaction: bidirectional\n        description: Streams\n",
      "shop/stream.yaml": "views:\n  dynamic:\n    stream:\n      title: Stream\n      steps:\n        - { from: live, to: payments:payments-api }\n        - { from: payments:payments-api, to: live }\n",
    });
    const arrow = arrows(renderSequenceSvg({ bundle: two, view: dynamicView(two, "shop:stream")!, source }));

    expect(arrow.map((a) => a.key)).toEqual(["1", "2"]);
    for (const a of arrow) {
      expect(a.attrs).toContain('marker-end="url(#head-open)"');
      expect(a.attrs).not.toContain("stroke-dasharray");
    }
  });

  it("labels an event Step with its broker and channel, or with brokers shown draws its two legs", () => {
    expect(texts(render("shop:full-checkout"))).toContain("via Event Bus · payment-events");
    const legs = arrows(render("shop:full-checkout", true)).map((a) => a.key);
    expect(legs).toEqual(expect.arrayContaining(["37a", "37b", "42a", "42b"]));
    expect(texts(render("shop:full-checkout", true))).toContain("Event Bus");
  });

  it("has a key for the arrow styles", () => {
    expect(texts(render("shop:pay"))).toEqual(expect.arrayContaining(["Sync call", "Async", "Return", "Event", "Two-way"]));
  });
});

describe("fragments in the sequence SVG", () => {
  it("draws each frame with its tag, guards and dashed separators, and numbers the Steps through them", async () => {
    const { bundle: b } = await load(nested);
    const svg = renderSequenceSvg({ bundle: b, view: dynamicView(b, "shop:flow")!, source });
    expect([...svg.matchAll(/data-operator="(\w+)"/g)].map((m) => m[1])).toEqual(["alt", "loop", "par"]);
    expect(texts(svg)).toEqual(expect.arrayContaining(["alt", "[cache hit]", "[else]", "loop", "[each page]", "par"]));
    expect(arrows(svg).map((a) => a.key)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    // alt and par have a separator each.
    expect(svg.match(/stroke-dasharray="6 4"\/>/g)!.length).toBeGreaterThanOrEqual(2);
    await expect(svg).toMatchFileSnapshot("golden/sequence-fragments.svg");
  });
});
