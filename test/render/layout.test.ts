import { describe, expect, it } from "vitest";
import { structuralView } from "../support/views.ts";
import type { ResolvedView, ViewEdge, ViewNode } from "../../src/core/views/index.ts";
import { layoutView } from "../../src/render/index.ts";
import { labelHolders, markPoint, NAME_SIZE, NODE_MAX_WIDTH, NODE_SIZES, nameRoom, nodeSize } from "../../src/render/layout.ts";
import { textWidth } from "../../src/render/text.ts";
import { infrastructureWorkspace, landscapeWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";
import { layoutProblems } from "./geometry.ts";
import { syntheticWorkspace } from "./synthetic.ts";

const noProblems = { overlaps: [], throughNodes: [], diagonal: [], detached: [], labels: [] };

describe("layoutView", () => {
  it("places every node of the C1 Landscape and routes every edge, meeting the auto-layout definition", async () => {
    const { bundle } = await loadWorkspace(landscapeWorkspace);
    const view = structuralView(bundle, "c1")!;
    const layout = await layoutView(view);

    expect(layout.nodes.map((n) => n.id)).toEqual(view.nodes.map((n) => n.id));
    expect(layout.edges.map((e) => [e.from, e.to])).toEqual(view.edges.map((e) => [e.from, e.to]));
    expect(layoutProblems(layout)).toEqual(noProblems);
  });

  it("gives every edge with words a label box, sized to its cut lines", async () => {
    const { bundle } = await loadWorkspace(landscapeWorkspace);
    const view = structuralView(bundle, "c2")!;
    const layout = await layoutView(view);
    const shopper = layout.edges.find((e) => e.from === "shop:shopper")!;

    expect(shopper.labelBox).toMatchObject({ title: "Browses and buys", detail: "HTTPS" });
    expect(shopper.labelBox!.width).toBeGreaterThan(textWidth("Browses and buys", 11));
    expect(layout.edges.filter((e) => e.labelBox === undefined)).toEqual([]);
  });

  it("cuts a long description with an ellipsis", async () => {
    const { bundle } = await loadWorkspace({ ...landscapeWorkspace, "shop/people.yaml": landscapeWorkspace["shop/people.yaml"]!.replace("Browses and buys", "Browses the catalogue, fills a basket and buys what is in it") });
    const layout = await layoutView(structuralView(bundle, "c2")!);

    expect(layout.edges.find((e) => e.from === "shop:shopper")!.labelBox!.title).toMatch(/^Browses the .*…$/);
  });
});

describe("the auto-layout definition", () => {
  const cases = ["c1", "c2", "c2 expanded", "c2/land:sys-a", "c3/land:sys-a-svc-0"];
  for (const direction of ["TB", "BT", "LR", "RL"] as const) {
    it.each(cases)(`holds for %s drawn ${direction}`, async (name) => {
      const { bundle, issues } = await loadWorkspace(syntheticWorkspace());
      expect(issues.filter((i) => i.severity === "error")).toEqual([]);
      const systems = bundle.elements.filter((e) => e.kind === "system").map((e) => e.id);
      const view = name === "c2 expanded" ? structuralView(bundle, "c2", { expand: systems })! : structuralView(bundle, name)!;
      expect(view.edges.length).toBeGreaterThan(0);
      const layout = await layoutView(view, { direction });

      expect(layout.edges).toHaveLength(view.edges.length);
      expect(layoutProblems(layout)).toEqual(noProblems);
    });
  }
});

describe("an Infrastructure View's layout", () => {
  it.each(["TB", "LR"] as const)("meets the auto-layout definition drawn %s, with every Deployment inside its Target", async (direction) => {
    const { bundle } = await loadWorkspace(infrastructureWorkspace);
    const view = structuralView(bundle, "infrastructure/prod")!;
    const layout = await layoutView(view, { direction });
    const boxes = new Map(layout.nodes.map((n) => [n.id, n]));
    const inside = (a: string, b: string) => {
      const [x, y] = [boxes.get(a)!, boxes.get(b)!];
      return x.x >= y.x && x.y >= y.y && x.x + x.width <= y.x + y.width && x.y + x.height <= y.y + y.height;
    };

    expect(layout.edges).toHaveLength(view.edges.length);
    expect(layoutProblems(layout)).toEqual(noProblems);
    for (const n of view.nodes) if (n.parent !== null) expect(inside(n.id, n.parent), `${n.id} in ${n.parent}`).toBe(true);
  });
});

/** Positions to the hundredth of a pixel, so float noise from adding offsets is not movement. */
const hundredths = (n: number) => Math.round(n * 100) / 100;

describe("layout stability", () => {
  /** Each node's position relative to its container, for the nodes inside `system`. */
  const insideOf = (layout: Awaited<ReturnType<typeof layoutView>>, system: string) => {
    const boxes = new Map(layout.nodes.map((n) => [n.id, n]));
    return layout.nodes
      .filter((n) => n.parent === system)
      .map((n) => ({ id: n.id, x: hundredths(n.x - boxes.get(system)!.x), y: hundredths(n.y - boxes.get(system)!.y) }));
  };

  it("moves no node inside an untouched System when one Service is added", async () => {
    const before = await loadWorkspace(syntheticWorkspace());
    const after = await loadWorkspace(syntheticWorkspace({ extraService: { system: 2, to: "sys-c-svc-3" } }));
    expect(after.bundle.elements).toHaveLength(before.bundle.elements.length + 1);
    const systems = before.bundle.elements.filter((e) => e.kind === "system").map((e) => e.id);
    const [a, b] = await Promise.all(
      [before, after].map(({ bundle }) => layoutView(structuralView(bundle, "c2", { expand: systems })!)),
    );

    const untouched = systems.filter((s) => s !== "land:sys-c");
    expect(untouched).toHaveLength(5);
    for (const system of untouched) expect(insideOf(b!, system), system).toEqual(insideOf(a!, system));
    expect(insideOf(b!, "land:sys-c")).not.toEqual(insideOf(a!, "land:sys-c"));
  });

  it("gives the same Layout for the same View every time", async () => {
    const { bundle } = await loadWorkspace(syntheticWorkspace());
    const view = structuralView(bundle, "c2", { expand: ["land:sys-a", "land:sys-b"] })!;

    expect(await layoutView(view)).toEqual(await layoutView(view));
  });
});

/** A View built by hand: `nodes` as `id` or `id<parent`, each a Service (a System when it has children); `edges` as `[from, to, kind?]`, each with one labelled Relationship. */
function handView(nodes: string[], edges: [string, string, ViewEdge["kind"]?][]): ResolvedView {
  const parsed = nodes.map((spec) => spec.split("<") as [string, string?]);
  const parents = new Set(parsed.map(([, parent]) => parent));
  return {
    id: "hand",
    kind: "c2",
    title: "Hand",
    direction: "LR",
    nodes: parsed.map(([id, parent]) => ({ id, kind: parents.has(id) ? "system" : "service", name: id, parent: parent ?? null, collapsed: false, external: false })),
    edges: edges.map(([from, to, kind = "call"]) => ({
      from,
      to,
      kind,
      ...(kind === "event" ? { drawn: { from: to, to: from } } : {}),
      relationships: [{ id: null, from, to, summary: null, description: "Reads and writes", technology: "HTTPS", interaction: kind === "event" ? "async" : "sync", via: null, channel: null, tags: [], source: { file: "x.yaml", line: 1 } }],
    })),
  };
}

describe("layout on hand-built Views", () => {
  it("keeps a call one way and an event back between two open Systems from wrapping round the drawing (ADR 0015)", async () => {
    // The event is drawn against its stored direction, b1 → a1, so it runs back against the call.
    const layout = await layoutView(handView(["a", "a1<a", "b", "b1<b"], [["a1", "b1"], ["a1", "b1", "event"]]));
    const boxes = layout.nodes.filter((n) => n.parent === null);
    const [left, right] = [Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x + b.width))];

    const xs = layout.edges.flatMap((e) => e.points.map((p) => p.x));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(left);
    expect(Math.max(...xs)).toBeLessThanOrEqual(right);
    expect(layoutProblems(layout)).toEqual(noProblems);
  });

  it("packs a level with few edges into a block, not one tall column", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `n${String(i).padStart(2, "0")}`);
    const layout = await layoutView(handView(ids, [["n00", "n01"], ["n02", "n03"]]));

    expect(layout.height).toBeLessThan(layout.width * 1.5);
  });

  it("lays out a generated View of 100 boxes and 200 labelled edges in seconds", { timeout: 60_000 }, async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const ids = Array.from({ length: 100 }, (_, i) => `n${String(i).padStart(3, "0")}`);
    const pairs = new Map<string, [string, string]>();
    while (pairs.size < 200) {
      const [a, b] = [ids[random(100)]!, ids[random(100)]!];
      if (a !== b) pairs.set(`${a}>${b}`, [a, b]);
    }
    // Processor time, so other work on the machine does not count.
    const started = process.cpuUsage();
    const layout = await layoutView(handView(ids, [...pairs.values()]));

    // About 1s on a laptop; network-simplex node placement took 40s here.
    const { user, system } = process.cpuUsage(started);
    expect((user + system) / 1000).toBeLessThan(10_000);
    expect(layout.edges.filter((e) => e.labelBox)).toHaveLength(200);
  });
});

describe("nodeSize", () => {
  const node = (name: string, over: Partial<ViewNode> = {}): ViewNode => ({ id: "n", kind: "service", name, parent: null, collapsed: false, external: false, ...over });

  it("keeps a short name's box at its kind's size", () => {
    expect(nodeSize(node("API"))).toEqual(NODE_SIZES.service);
  });

  it("widens the box until a long name fits on one line", () => {
    const name = "Mainframe Banking System Facade";
    const { width, height } = nodeSize(node(name));
    expect(width).toBeGreaterThan(NODE_SIZES.service.width);
    expect(nameRoom(width)).toBeGreaterThanOrEqual(textWidth(name, NAME_SIZE, 700));
    expect(height).toBe(NODE_SIZES.service.height);
  });

  it("caps the width and keeps the height for a longer name, which takes a second line", () => {
    const size = nodeSize(node("Accounts Summary and Quarterly Regulatory Reporting Controller"));
    expect(size).toEqual({ width: NODE_MAX_WIDTH, height: NODE_SIZES.service.height });
  });
});

describe("labelHolders and markPoint", () => {
  const label = { x: 100, y: 93, width: 60, height: 14, title: "t", detail: "" };

  it("lists the open boxes a label sits in, outermost first", () => {
    const nodes = [
      { id: "outer", parent: null, x: 0, y: 0, width: 400, height: 300 },
      { id: "inner", parent: "outer", x: 50, y: 50, width: 200, height: 100 },
      { id: "leaf", parent: "inner", x: 60, y: 60, width: 20, height: 20 },
      { id: "apart", parent: null, x: 500, y: 0, width: 100, height: 100 },
    ];

    expect(labelHolders(nodes, label)).toEqual(["outer", "inner"]);
  });

  it("puts a Compare mark on the line just past the label, or halfway along an edge without one", () => {
    const flat = [{ x: 0, y: 100 }, { x: 300, y: 100 }];
    const upright = [{ x: 130, y: 0 }, { x: 130, y: 300 }];

    expect(markPoint(flat, label)).toEqual({ x: 170, y: 100 });
    expect(markPoint(upright, label)).toEqual({ x: 130, y: 117 });
    expect(markPoint(flat, undefined)).toEqual({ x: 150, y: 100 });
  });
});
