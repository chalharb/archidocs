// PROTOTYPE (#231), throwaway: the three candidate layout engines, each returning the canvas's Layout plus label centres.
import type { ELK, ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import type { ResolvedView } from "../../../src/core/views/index.ts";
import { containerMinWidth, CONTAINER_HEADER, layoutView, type Direction, type LaidOutEdge, type LaidOutNode, type Layout } from "../../../src/render/layout.ts";
import type { ProtoSizes, Size } from "./proto.ts";

type Point = { x: number; y: number };
/** A Layout edge with where its label's centre goes. */
export type ProtoEdge = LaidOutEdge & { label?: Point };

/** The View as a tree, and the edges any engine can draw: an edge between a box and something inside it has no line. */
function tree(view: ResolvedView) {
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const kids = new Map<string | null, string[]>();
  for (const n of view.nodes) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n.id]);
  const chain = (id: string): string[] => {
    const parent = byId.get(id)?.parent ?? null;
    return parent === null ? [id] : [...chain(parent), id];
  };
  const edges = view.edges.map((e, index) => ({ ...e, index })).filter((e) => !chain(e.from).includes(e.to) && !chain(e.to).includes(e.from));
  return { byId, kids, edges, isContainer: (id: string) => (kids.get(id)?.length ?? 0) > 0 };
}

export function protoLayout(view: ResolvedView, direction: Direction, sizes: ProtoSizes, elk: ELK): Promise<Layout> {
  if (sizes.engine === "current") return layoutView(view, { direction, elk, sizes: sizes.nodes, labels: sizes.labels });
  if (sizes.engine === "dot") return dot(view, direction, sizes);
  if (sizes.engine === "cola") return cola(view, direction, sizes);
  return elkTuned(view, direction, sizes, elk);
}

const ELK_DIRECTION: Record<Direction, string> = { TB: "DOWN", BT: "UP", LR: "RIGHT", RL: "LEFT" };

/** ELK, tuned: the whole hierarchy in one pass (INCLUDE_CHILDREN), network-simplex placement, labels laid out as real labels. */
async function elkTuned(view: ResolvedView, direction: Direction, sizes: ProtoSizes, elk: ELK): Promise<Layout> {
  const t = tree(view);
  const options = {
    "elk.algorithm": "layered",
    "elk.direction": ELK_DIRECTION[direction],
    "elk.hierarchyHandling": "INCLUDE_CHILDREN",
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
    "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    "elk.layered.compaction.postCompaction.strategy": "EDGE_LENGTH",
    "elk.spacing.nodeNode": "40",
    "elk.layered.spacing.nodeNodeBetweenLayers": "56",
    "elk.spacing.edgeNode": "16",
    "elk.spacing.edgeEdge": "10",
    "elk.spacing.edgeLabel": "4",
    "elk.edgeLabels.placement": "CENTER",
    "elk.json.edgeCoords": "ROOT",
  };
  const build = (id: string): ElkNode => {
    const n = t.byId.get(id)!;
    if (!t.isContainer(id)) return { id, ...sizes.nodes[id]! };
    return {
      id,
      children: t.kids.get(id)!.map(build),
      layoutOptions: { "elk.padding": `[top=${CONTAINER_HEADER + 12},left=20,bottom=20,right=20]`, "elk.nodeSize.constraints": "MINIMUM_SIZE", "elk.nodeSize.minimum": `(${containerMinWidth(n)},0)` },
    };
  };
  const root: ElkNode = {
    id: "root",
    layoutOptions: options,
    children: (t.kids.get(null) ?? []).map(build),
    edges: t.edges.map((e): ElkExtendedEdge => ({ id: `e${e.index}`, sources: [e.from], targets: [e.to], labels: [{ id: `l${e.index}`, text: "_", ...sizes.labels[e.index]! }] })), // ELK skips a label with no text
  };
  const out = await elk.layout(root);
  const nodes = new Map<string, LaidOutNode>();
  const walk = (n: ElkNode, ox: number, oy: number) => {
    for (const c of n.children ?? []) {
      const [x, y] = [ox + (c.x ?? 0), oy + (c.y ?? 0)];
      nodes.set(c.id, { id: c.id, parent: t.byId.get(c.id)!.parent, x, y, width: c.width ?? 0, height: c.height ?? 0 });
      walk(c, x, y);
    }
  };
  walk(out, 0, 0);
  const edges = (out.edges ?? []).map((e, i): ProtoEdge => {
    const s = e.sections?.[0];
    const l = e.labels?.[0];
    const v = t.edges[i]!;
    return {
      from: v.from,
      to: v.to,
      points: s ? [s.startPoint, ...(s.bendPoints ?? []), s.endPoint] : [],
      ...(l ? { label: { x: (l.x ?? 0) + (l.width ?? 0) / 2, y: (l.y ?? 0) + (l.height ?? 0) / 2 } } : {}),
    };
  });
  return { direction, width: out.width ?? 0, height: out.height ?? 0, nodes: view.nodes.map((n) => nodes.get(n.id)!), edges };
}

// The WASM build of Graphviz, loaded the first time dot is asked for, so the other engines never fetch it.
let viz: Promise<import("@viz-js/viz").Viz> | undefined;

/** A fixed-size, empty HTML label: dot keeps exactly this much room and the canvas draws the text. */
const room = (s: Size) => ({ html: `<table border="0" cellspacing="0" fixedsize="true" width="${Math.ceil(s.width)}" height="${Math.ceil(s.height)}"><tr><td></td></tr></table>` });

/** Graphviz dot: each open box a cluster, with an unseen anchor node for edges that end on it (`lhead`/`ltail`). */
async function dot(view: ResolvedView, direction: Direction, sizes: ProtoSizes): Promise<Layout> {
  const t = tree(view);
  const index = new Map(view.nodes.map((n, i) => [n.id, i]));
  const name = (id: string) => (t.isContainer(id) ? `a${index.get(id)}` : `n${index.get(id)}`);
  type Sub = import("@viz-js/viz").Subgraph;
  const members = (ids: string[]) => ({
    nodes: ids.filter((id) => !t.isContainer(id)).map((id) => ({ name: name(id), attributes: { width: sizes.nodes[id]!.width / 72, height: sizes.nodes[id]!.height / 72 } })),
    subgraphs: ids.filter(t.isContainer).map((id): Sub => {
      const inner = members(t.kids.get(id)!);
      return {
        name: `cluster_${index.get(id)}`,
        graphAttributes: { label: room({ width: containerMinWidth(t.byId.get(id)!) - 20, height: CONTAINER_HEADER - 8 }), labeljust: "l", labelloc: "t", margin: 16 },
        nodes: [...inner.nodes, { name: name(id), attributes: { shape: "point", style: "invis", width: 0.01, height: 0.01 } }],
        subgraphs: inner.subgraphs,
      };
    }),
  });
  const graph = {
    directed: true,
    graphAttributes: { rankdir: direction, compound: true, nodesep: 0.5, ranksep: 0.7, splines: "true" },
    nodeAttributes: { shape: "box", fixedsize: true, label: "" },
    ...members(t.kids.get(null) ?? []),
    edges: t.edges.map((e) => ({
      tail: name(e.from),
      head: name(e.to),
      attributes: { id: `e${e.index}`, label: room(sizes.labels[e.index]!), ...(t.isContainer(e.from) ? { ltail: `cluster_${index.get(e.from)}` } : {}), ...(t.isContainer(e.to) ? { lhead: `cluster_${index.get(e.to)}` } : {}) },
    })),
  };
  const out = (await (viz ??= import("@viz-js/viz").then((m) => m.instance()))).renderJSON(graph) as DotJson;
  const [, , , top] = out.bb.split(",").map(Number) as [number, number, number, number];
  const pt = (s: string): Point => {
    const [x, y] = s.split(",").map(Number) as [number, number];
    return { x, y: top - y };
  };
  const nodes = new Map<string, LaidOutNode>();
  for (const o of out.objects) {
    const m = /^(cluster_|n)(\d+)$/.exec(o.name);
    if (!m) continue;
    const n = view.nodes[Number(m[2])]!;
    if (m[1] === "n") {
      const c = pt(o.pos!);
      const s = sizes.nodes[n.id]!;
      nodes.set(n.id, { id: n.id, parent: n.parent, x: c.x - s.width / 2, y: c.y - s.height / 2, ...s });
    } else {
      const [x0, y0, x1, y1] = o.bb!.split(",").map(Number) as [number, number, number, number];
      nodes.set(n.id, { id: n.id, parent: n.parent, x: x0, y: top - y1, width: x1 - x0, height: y1 - y0 });
    }
  }
  const edges = (out.edges ?? []).map((e): ProtoEdge => {
    const v = t.edges[Number(e.id.slice(1))]!;
    let start: Point | undefined;
    let end: Point | undefined;
    const ctrl: Point[] = [];
    for (const tok of e.pos.split(" ")) {
      if (tok.startsWith("s,")) start = pt(tok.slice(2));
      else if (tok.startsWith("e,")) end = pt(tok.slice(2));
      else ctrl.push(pt(tok));
    }
    // shortcut: cubic Béziers sampled into 8 straight pieces each; draw them as curves if dot wins.
    const points: Point[] = [...(start ? [start] : []), ctrl[0]!];
    for (let i = 1; i + 2 < ctrl.length; i += 3) {
      const [p0, p1, p2, p3] = [ctrl[i - 1]!, ctrl[i]!, ctrl[i + 1]!, ctrl[i + 2]!];
      for (let k = 1; k <= 8; k++) {
        const s = k / 8;
        const a = (1 - s) ** 3, b = 3 * (1 - s) ** 2 * s, c = 3 * (1 - s) * s ** 2, d = s ** 3;
        points.push({ x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y });
      }
    }
    if (end) points.push(end);
    return { from: v.from, to: v.to, points, ...(e.lp ? { label: pt(e.lp) } : {}) };
  });
  const [x0, y0, x1, y1] = out.bb.split(",").map(Number) as [number, number, number, number];
  return { direction, width: x1 - x0, height: y1 - y0, nodes: view.nodes.map((n) => nodes.get(n.id)!), edges };
}

interface DotJson {
  bb: string;
  objects: { name: string; pos?: string; bb?: string }[];
  edges?: { id: string; pos: string; lp?: string }[];
}

/**
 * WebCola: a force layout with a flow constraint along the View's direction, overlap avoidance and nested groups.
 * Links join leaves only, so an edge that ends on an open box pulls on the first leaf inside it. Lines are straight,
 * clipped to both boxes, with the label at the middle.
 */
async function cola(view: ResolvedView, direction: Direction, sizes: ProtoSizes): Promise<Layout> {
  const wc = await import("webcola");
  const t = tree(view);
  const leaves = view.nodes.filter((n) => !t.isContainer(n.id)).map((n) => ({ id: n.id, ...sizes.nodes[n.id]! }) as { id: string; width: number; height: number; x: number; y: number });
  const leafAt = new Map(leaves.map((l, i) => [l.id, i]));
  const containers = view.nodes.filter((n) => t.isContainer(n.id)).map((n) => n.id);
  const groupAt = new Map(containers.map((id, i) => [id, i]));
  const groups = containers.map((id) => ({
    padding: CONTAINER_HEADER + 4,
    leaves: t.kids.get(id)!.filter((k) => leafAt.has(k)).map((k) => leafAt.get(k)!),
    groups: t.kids.get(id)!.filter((k) => groupAt.has(k)).map((k) => groupAt.get(k)!),
  })) as { padding: number; leaves: number[]; groups: number[]; bounds?: import("webcola").Rectangle }[];
  const firstLeaf = (id: string): number => (leafAt.has(id) ? leafAt.get(id)! : firstLeaf(t.kids.get(id)![0]!));
  const links = t.edges.map((e) => ({ source: firstLeaf(e.from), target: firstLeaf(e.to) })).filter((l) => l.source !== l.target);
  const vertical = direction === "TB" || direction === "BT";
  new wc.Layout()
    .size([1200, 900])
    .nodes(leaves)
    .links(links)
    // The typings say Node objects; at run time indices are what nested groups need.
    .groups(groups as unknown as import("webcola").Group[])
    .avoidOverlaps(true)
    .handleDisconnected(true)
    .linkDistance(180)
    .flowLayout(vertical ? "y" : "x", vertical ? 140 : 260)
    .start(30, 30, 30, 0, false);
  const boxes = new Map<string, { x: number; y: number; width: number; height: number }>();
  for (const l of leaves) boxes.set(l.id, { x: l.x - l.width / 2, y: l.y - l.height / 2, width: l.width, height: l.height });
  for (const [i, id] of containers.entries()) {
    const b = groups[i]!.bounds!;
    boxes.set(id, { x: b.x, y: b.y, width: b.X - b.x, height: b.Y - b.y });
  }
  // The flow points down or right; BT and RL are its mirror.
  const all = [...boxes.values()];
  const flip = (v: number, size: number, max: number) => max - v - size;
  const maxX = Math.max(...all.map((b) => b.x + b.width)), maxY = Math.max(...all.map((b) => b.y + b.height));
  for (const b of all) {
    if (direction === "BT") b.y = flip(b.y, b.height, maxY);
    if (direction === "RL") b.x = flip(b.x, b.width, maxX);
  }
  const minX = Math.min(...all.map((b) => b.x)) - 16, minY = Math.min(...all.map((b) => b.y)) - 16;
  for (const b of all) {
    b.x -= minX;
    b.y -= minY;
  }
  const rect = (b: { x: number; y: number; width: number; height: number }) => new wc.Rectangle(b.x, b.x + b.width, b.y, b.y + b.height);
  const edges = t.edges.map((e): ProtoEdge => {
    const { sourceIntersection: s, targetIntersection: d } = wc.makeEdgeBetween(rect(boxes.get(e.from)!), rect(boxes.get(e.to)!), 0);
    return { from: e.from, to: e.to, points: [s, d], label: { x: (s.x + d.x) / 2, y: (s.y + d.y) / 2 } };
  });
  return {
    direction,
    width: Math.max(...all.map((b) => b.x + b.width)) + 16,
    height: Math.max(...all.map((b) => b.y + b.height)) + 16,
    nodes: view.nodes.map((n) => ({ id: n.id, parent: n.parent, ...boxes.get(n.id)! })),
    edges,
  };
}
