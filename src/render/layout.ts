import ElkBundled from "elkjs/lib/elk.bundled.js";
import type { ELK, ElkExtendedEdge, ElkNode, LayoutOptions } from "elkjs/lib/elk-api.js";
import { drawnEnds, type ResolvedView, type ViewEdge, type ViewNode } from "../core/views/index.ts";
import { edgeWords } from "./structural.ts";
import { cut, textWidth } from "./text.ts";

/** Which way a View's edges flow: top to bottom, bottom to top, left to right or right to left. */
export type Direction = "TB" | "BT" | "LR" | "RL";
export const directions: readonly Direction[] = ["TB", "BT", "LR", "RL"];

/** One node's box, in absolute coordinates; a container's box holds its children's. */
export interface LaidOutNode {
  id: string;
  parent: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An edge's label, in absolute coordinates: its box, and its title and detail lines cut to fit (either may be empty). */
export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  detail: string;
}

/** One View edge with its right-angled polyline, from the border of the node it is drawn from to the one it is drawn to, and its label if it has words. */
export interface LaidOutEdge extends ViewEdge {
  points: { x: number; y: number }[];
  labelBox?: LabelBox;
}

/** A View's Layout: nodes in the View's order, edges in the View's order, and the drawing's size. */
export interface Layout {
  direction: Direction;
  width: number;
  height: number;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
}

export interface LayoutOptionsInput {
  /** Overrides the View's own direction, as `archidocs export --direction` and the viewer's direction control do. */
  direction?: Direction;
  /** The ELK instance to run, such as one backed by a web worker in the browser; defaults to the bundled, in-thread one. */
  elk?: ELK;
}

/** The least size of a node per kind; `nodeSize` widens it for a long name. Containers are sized by their contents. */
export const NODE_SIZES: Record<ViewNode["kind"], { width: number; height: number }> = {
  // A guide-sign card stacks a top row (glyph, kind word, Team tile), the name and a foot row (technology, toggle, way in).
  person: { width: 210, height: 84 },
  system: { width: 230, height: 84 },
  service: { width: 220, height: 80 },
  component: { width: 210, height: 76 },
  target: { width: 240, height: 84 },
  deployment: { width: 220, height: 80 },
};

/** No box grows wider than this for its name; a longer name takes a second line instead. */
export const NODE_MAX_WIDTH = 360;
/** The extra height a box gets for a second line of name. */
export const NAME_LINE = 18;
/** A card's name size and weight: 15px bold, on its own row under the kind word. */
export const NAME_SIZE = 15;
/** What a card's name row holds beside the name: its side padding, with a little slack for the viewer's heavier 800 weight. */
const HEAD_CHROME = 36;
/** The expand toggle of a collapsed System or Service in the foot row, and the way-in tile in an open box's head row. */
const TOGGLE_CHROME = 30;
const WAY_IN_CHROME = 30;

/** The room a box of this kind needs beside its name: a Person's pill takes a wider margin. */
function headChrome(n: ViewNode): number {
  return HEAD_CHROME + (n.kind === "person" ? 14 : 0);
}

/** A scaled Deployment's count chip, `×3` or `2–10`, as wide as the viewer and the SVG draw it. */
export function chipWidth(chip: string): number {
  return Math.ceil(textWidth(chip, 10, 700)) + 12;
}

/** The width a box of `width` leaves for its name. */
export function nameRoom(n: ViewNode, width: number): number {
  return width - headChrome(n);
}

/**
 * A box's size: its kind's size, widened in 10px steps until its name fits on one line, up to NODE_MAX_WIDTH;
 * a name longer than that takes two lines and the box grows by one. Measured with the embedded font's advances,
 * so the same View lays out the same everywhere.
 */
export function nodeSize(n: ViewNode): { width: number; height: number } {
  const base = NODE_SIZES[n.kind];
  const wanted = Math.ceil((textWidth(n.name, NAME_SIZE, 700) + headChrome(n)) / 10) * 10;
  const width = Math.min(NODE_MAX_WIDTH, Math.max(base.width, wanted));
  return { width, height: base.height + (namesTwoLines(n) ? NAME_LINE : 0) };
}

export function namesTwoLines(n: ViewNode): boolean {
  return textWidth(n.name, NAME_SIZE, 700) + headChrome(n) > NODE_MAX_WIDTH;
}

/** What an open box's head row holds beside its name: padding, glyph, its kind in words and the Team code tile. */
const CONTAINER_CHROME = 210;

/** The least width of an open box, so its head row shows its whole name; capped like any box, past which the name is cut. */
export function containerMinWidth(n: ViewNode): number {
  const opens = n.kind === "system" || n.kind === "service";
  return Math.min(NODE_MAX_WIDTH + 80, Math.ceil(textWidth(n.name, 13, 700) + CONTAINER_CHROME + (opens ? TOGGLE_CHROME + WAY_IN_CHROME : 0)));
}

/** A label's lines: the title in 11px ink, the detail in 10px muted, each cut to LABEL_MAX with an ellipsis; `baseline` is from the line's top. */
export const LABEL_TITLE = { size: 11, line: 14, baseline: 11 };
export const LABEL_DETAIL = { size: 10, line: 12, baseline: 9.5 };
const LABEL_MAX = 180;
/** The ground a label is drawn on reaches this far past its words, so no line behind it touches them. */
export const LABEL_PAD = { x: 4, y: 2 };

/** An edge's label lines, cut to fit, and the size of its box; undefined for an edge with nothing to say. */
function measureLabel(edge: ViewEdge): Omit<LabelBox, "x" | "y"> | undefined {
  const words = edgeWords(edge);
  if (!words) return undefined;
  const title = cut(words.title, LABEL_TITLE.size, LABEL_MAX);
  const detail = cut(words.detail, LABEL_DETAIL.size, LABEL_MAX);
  const width = Math.max(textWidth(title, LABEL_TITLE.size), textWidth(detail, LABEL_DETAIL.size));
  const height = (title ? LABEL_TITLE.line : 0) + (detail ? LABEL_DETAIL.line : 0);
  return { title, detail, width: Math.ceil(width) + 2 * LABEL_PAD.x, height: height + 2 * LABEL_PAD.y };
}

/** Room at the top of a container for its label. */
export const CONTAINER_HEADER = 40;
const CONTAINER_PADDING = `[top=${CONTAINER_HEADER + 12},left=24,bottom=24,right=24]`;

const ELK_DIRECTION: Record<Direction, string> = { TB: "DOWN", BT: "UP", LR: "RIGHT", RL: "LEFT" };
/** The border side edges leave a container by, then the side they enter one by. */
const PORT_SIDES: Record<Direction, [string, string]> = {
  TB: ["SOUTH", "NORTH"],
  BT: ["NORTH", "SOUTH"],
  LR: ["EAST", "WEST"],
  RL: ["WEST", "EAST"],
};

// elk.bundled.js is CommonJS whose module.exports is the ELK class; its typings describe an ES module instead.
const ElkConstructor = ElkBundled as unknown as new () => ELK;
let sharedElk: ELK | undefined;

/**
 * Lays out a resolved View with elkjs `layered` and orthogonal routing. Each
 * container is laid out on its own (`SEPARATE_CHILDREN`): every edge that
 * leaves a container is cut at a port on its border, one port per
 * (container, direction, destination branch). Siblings are ordered by
 * `siblingRanks`, and an edge that runs back against that order gets ports on
 * the facing sides, so it doesn't wrap round the drawing. Editing inside one
 * System leaves every other System's inside where it was, unless the edit
 * changes which boxes beside it talk to which (ADR 0015). The order breaks ties
 * by id, which, with fixed node sizes, makes the Layout deterministic.
 */
export async function layoutView(view: ResolvedView, options: LayoutOptionsInput = {}): Promise<Layout> {
  const direction = options.direction ?? view.direction;
  const elk = options.elk ?? (sharedElk ??= new ElkConstructor());
  const graph = new ViewGraph(view);
  const { root, routes, labels } = toElk(graph, direction);
  const result = await elk.layout(root);
  return fromElk(result, graph, routes, labels, direction);
}

/** A View's nodes as a tree, with lookups the layout needs. */
class ViewGraph {
  readonly byId: Map<string, ViewNode>;
  readonly childrenOf = new Map<string | null, ViewNode[]>();
  readonly view: ResolvedView;

  constructor(view: ResolvedView) {
    this.view = view;
    this.byId = new Map(view.nodes.map((n) => [n.id, n]));
    for (const n of view.nodes) {
      const list = this.childrenOf.get(n.parent) ?? [];
      list.push(n);
      this.childrenOf.set(n.parent, list);
    }
  }

  isContainer(id: string): boolean {
    return (this.childrenOf.get(id)?.length ?? 0) > 0;
  }

  /** The node's ancestors from the top level down, then the node itself. */
  chain(id: string): string[] {
    const out = [id];
    for (let p = this.byId.get(id)?.parent ?? null; p !== null && !out.includes(p); p = this.byId.get(p)?.parent ?? null) out.unshift(p);
    return out;
  }
}

/** One piece of a cut edge, laid out inside `owner` (null for the top level). */
interface Piece {
  id: string;
  owner: string | null;
  source: string;
  target: string;
  /** The indexes of the View edges whose labels sit on this piece. */
  labels?: number[];
}

/** Builds the ELK graph, returning with it each View edge's pieces in order (keyed by edge index). */
function toElk(graph: ViewGraph, direction: Direction): { root: ElkNode; routes: Map<number, string[]>; labels: Map<number, Omit<LabelBox, "x" | "y">> } {
  const common: LayoutOptions = {
    "elk.algorithm": "layered",
    "elk.direction": ELK_DIRECTION[direction],
    "elk.edgeRouting": "ORTHOGONAL",
    // Not NETWORK_SIMPLEX: with a label dummy per edge it takes 40s for 100 boxes and 200 edges, and overflows the stack at 400.
    // Aligned up and left, the drawing starts where the viewer opens, and edges come out about as short as network simplex's.
    "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
    "elk.layered.nodePlacement.bk.fixedAlignment": "LEFTUP",
    // Children come in `siblingRanks` order, and the edges that run against it are the ones whose ports face back.
    "elk.layered.cycleBreaking.strategy": "MODEL_ORDER",
    "elk.spacing.nodeNode": "48",
    // A labelled edge has a layer of its own for its label, so this gap comes twice.
    "elk.layered.spacing.nodeNodeBetweenLayers": "48",
    "elk.spacing.edgeNode": "20",
    "elk.spacing.edgeEdge": "12",
    "elk.layered.spacing.edgeNodeBetweenLayers": "24",
    "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
  };
  const [outSide, inSide] = PORT_SIDES[direction];
  const ports = new Map<string, Map<string, string>>();
  const addPort = (container: string, id: string, side: string) => {
    const list = ports.get(container) ?? new Map<string, string>();
    list.set(id, side);
    ports.set(container, list);
    return id;
  };
  const pieces = new Map<string, Piece>();
  const routes = new Map<number, string[]>();
  const labels = new Map<number, Omit<LabelBox, "x" | "y">>();
  /** Per level (null for the top), the boxes on it that an edge touches. */
  const linked = new Map<string | null, Set<string>>();
  const cuts = graph.view.edges.map((edge) => {
    const ends = drawnEnds(edge);
    const from = graph.chain(ends.from);
    const to = graph.chain(ends.to);
    let i = 0;
    while (i < from.length - 1 && i < to.length - 1 && from[i] === to[i]) i++;
    return { ends, from, to, i };
  });
  const rank = siblingRanks(graph, cuts.map(({ from, to, i }) => [from[i]!, to[i]!]));
  for (const [index, edge] of graph.view.edges.entries()) {
    const { ends, from, to, i } = cuts[index]!;
    // An edge between a container and something inside it has no border to cut; it isn't drawn.
    if (from.includes(ends.to) || to.includes(ends.from)) continue;
    const [fromBranch, toBranch] = [from[i]!, to[i]!];
    // An edge running back against its siblings' order leaves and enters by the facing sides, rather than wrapping round the drawing.
    const back = rank.get(toBranch)! < rank.get(fromBranch)!;
    // e.from → out-ports of its containers up to the branch → in-ports down to e.to.
    type Stop = { node: string; ref: string; inPort: boolean };
    const stops: Stop[] = [{ node: ends.from, ref: ends.from, inPort: false }];
    for (let k = from.length - 2; k >= i; k--) stops.push({ node: from[k]!, ref: addPort(from[k]!, `${from[k]}#out>${toBranch}`, k === i && back ? inSide : outSide), inPort: false });
    for (let k = i; k <= to.length - 2; k++) stops.push({ node: to[k]!, ref: addPort(to[k]!, `${to[k]}#in<${fromBranch}`, k === i && back ? outSide : inSide), inPort: true });
    stops.push({ node: ends.to, ref: ends.to, inPort: false });
    const route: string[] = [];
    for (const [k, a] of stops.slice(0, -1).entries()) {
      const b = stops[k + 1]!;
      // A piece touching the edge's own nodes carries its kind, so a call and a two-way edge on one pair route apart. The last
      // piece also carries where the edge comes from, so every edge has a piece of its own to hold its label.
      const id = `${a.ref}=>${b.ref}${a.ref === ends.from || b.ref === ends.to ? `>${edge.kind}` : ""}${b.ref === ends.to && a.ref !== ends.from ? `<${ends.from}` : ""}`;
      // A piece leaving an in-port runs inside that container; any other runs beside its start node.
      const owner = a.inPort ? a.node : (graph.byId.get(a.node)?.parent ?? null);
      pieces.set(id, { id, owner, source: a.ref, target: b.ref });
      for (const n of [a.node, b.node]) if (graph.byId.get(n)?.parent === owner) linked.set(owner, (linked.get(owner) ?? new Set()).add(n));
      route.push(id);
    }
    routes.set(index, route);
    const label = measureLabel(edge);
    if (label) labels.set(index, label);
  }
  // A label sits on a piece no other edge shares: the one between the two branches, laid out among siblings, when it can,
  // else the last piece, which is always the edge's own.
  const uses = new Map<string, number>();
  for (const route of routes.values()) for (const id of route) uses.set(id, (uses.get(id) ?? 0) + 1);
  for (const index of labels.keys()) {
    const route = routes.get(index)!;
    const { from, i } = cuts[index]!;
    const branch = route[from.length - 1 - i]!;
    const own = uses.get(branch) === 1 ? branch : route.at(-1)!;
    (pieces.get(own)!.labels ??= []).push(index);
  }

  const order = (a: ViewNode, b: ViewNode) => rank.get(a.id)! - rank.get(b.id)!;
  const elkNodes = new Map<string, ElkNode>();
  const build = (n: ViewNode): ElkNode => {
    const children = (graph.childrenOf.get(n.id) ?? []).toSorted(order).map(build);
    const nodePorts = [...(ports.get(n.id) ?? [])].sort(([a], [b]) => cmp(a, b));
    const node: ElkNode = {
      id: n.id,
      ...(children.length > 0 ? { children } : nodeSize(n)),
      ...(nodePorts.length > 0 ? { ports: nodePorts.map(([id, side]) => ({ id, width: 0, height: 0, layoutOptions: { "elk.port.side": side } })) } : {}),
      layoutOptions: {
        ...(children.length > 0 ? { ...common, "elk.padding": CONTAINER_PADDING, "elk.nodeSize.constraints": "MINIMUM_SIZE", "elk.nodeSize.minimum": `(${containerMinWidth(n)},0)` } : {}),
        ...(nodePorts.length > 0 ? { "elk.portConstraints": "FIXED_SIDE" } : {}),
      },
      edges: [],
    };
    elkNodes.set(n.id, node);
    return node;
  };
  const root: ElkNode = {
    id: "root",
    layoutOptions: {
      ...common,
      "elk.hierarchyHandling": "SEPARATE_CHILDREN",
      "elk.json.edgeCoords": "ROOT",
      "elk.padding": "[top=0,left=0,bottom=0,right=0]",
    },
    children: (graph.childrenOf.get(null) ?? []).toSorted(order).map(build),
    edges: [],
  };
  for (const piece of [...pieces.values()].sort(byId)) {
    const owner = piece.owner === null ? root : elkNodes.get(piece.owner)!;
    const elkLabels = (piece.labels ?? []).map((index) => {
      const { width, height } = labels.get(index)!;
      // ELK drops a label with no text; it never reads the text otherwise, as the size is given.
      return { id: `label:${index}`, width, height, text: "label", layoutOptions: LABEL_OPTIONS };
    });
    owner.edges!.push({ id: piece.id, sources: [piece.source], targets: [piece.target], ...(elkLabels.length > 0 ? { labels: elkLabels } : {}) } satisfies ElkExtendedEdge);
  }
  // A level where most boxes have an edge is laid out as one component, so a loose box joins the flow instead of a row of
  // its own; any other keeps ELK's packing of components, or its loose boxes stand in one long column.
  for (const [owner, boxes] of linked) {
    if (2 * boxes.size > graph.childrenOf.get(owner)!.length) (owner === null ? root : elkNodes.get(owner)!).layoutOptions!["elk.separateConnectedComponents"] = "false";
  }
  return { root, routes, labels };
}

/** A label sits on its line at the middle, in a layer of its own, so the layout makes room for it. */
const LABEL_OPTIONS: LayoutOptions = { "elk.edgeLabels.placement": "CENTER", "elk.edgeLabels.inline": "true" };

function fromElk(result: ElkNode, graph: ViewGraph, routes: Map<number, string[]>, labels: Map<number, Omit<LabelBox, "x" | "y">>, direction: Direction): Layout {
  const boxes = new Map<string, LaidOutNode>();
  const sections = new Map<string, { x: number; y: number }[]>();
  const placed = new Map<string, { x: number; y: number }>();
  const walk = (n: ElkNode, ox: number, oy: number) => {
    for (const e of n.edges ?? []) {
      const s = e.sections?.[0];
      if (s) sections.set(e.id, [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]);
      for (const l of e.labels ?? []) placed.set(l.id!, { x: l.x ?? 0, y: l.y ?? 0 });
    }
    for (const c of n.children ?? []) {
      const [x, y] = [ox + (c.x ?? 0), oy + (c.y ?? 0)];
      boxes.set(c.id, { id: c.id, parent: graph.byId.get(c.id)?.parent ?? null, x, y, width: c.width ?? 0, height: c.height ?? 0 });
      walk(c, x, y);
    }
  };
  walk(result, 0, 0);
  const edges: LaidOutEdge[] = [];
  for (const [index, edge] of graph.view.edges.entries()) {
    const route = routes.get(index);
    if (!route) continue;
    const label = labels.get(index);
    edges.push({ ...edge, points: simplify(route.flatMap((id) => sections.get(id) ?? [])), ...(label ? { labelBox: { ...placed.get(`label:${index}`)!, ...label } } : {}) });
  }
  return {
    direction,
    width: result.width ?? 0,
    height: result.height ?? 0,
    nodes: graph.view.nodes.map((n) => boxes.get(n.id)!),
    edges,
  };
}

/** Drops repeated points and the middle of three points on one line, where two pieces of an edge meet. */
function simplify(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && same(last.x, p.x) && same(last.y, p.y)) continue;
    const before = out.at(-2);
    if (before && last && ((same(before.x, last.x) && same(last.x, p.x)) || (same(before.y, last.y) && same(last.y, p.y)))) out.pop();
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byId = <T extends { id: string }>(a: T, b: T) => cmp(a.id, b.id);

/** The point halfway along a polyline. */
export function midpoint(points: { x: number; y: number }[]): { x: number; y: number } {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]! && lengths[i]! > 0) {
      const t = left / lengths[i]!;
      return { x: points[i]!.x + t * (points[i + 1]!.x - points[i]!.x), y: points[i]!.y + t * (points[i + 1]!.y - points[i]!.y) };
    }
    left -= lengths[i]!;
  }
  return points[0] ?? { x: 0, y: 0 };
}

/** The open boxes a label sits in, outermost first: the innermost is what its patch takes the fill of. */
export function labelHolders(nodes: LaidOutNode[], label: LabelBox): string[] {
  const containers = new Set(nodes.map((n) => n.parent));
  const [x, y] = [label.x + label.width / 2, label.y + label.height / 2];
  return nodes
    .filter((n) => containers.has(n.id) && x > n.x && x < n.x + n.width && y > n.y && y < n.y + n.height)
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .map((n) => n.id);
}

/** Where an edge's Compare mark goes: halfway along it, or, when its label sits there, on its line just past the label. */
export function markPoint(points: { x: number; y: number }[], label: LabelBox | undefined): { x: number; y: number } {
  if (!label) return midpoint(points);
  const [x, y] = [label.x + label.width / 2, label.y + label.height / 2];
  const across = points.slice(1).some((b, k) => Math.abs(points[k]!.y - y) <= 1 && Math.abs(b.y - y) <= 1 && x >= Math.min(points[k]!.x, b.x) && x <= Math.max(points[k]!.x, b.x));
  return across ? { x: label.x + label.width + MARK_GAP, y } : { x, y: label.y + label.height + MARK_GAP };
}
const MARK_GAP = 10;

/**
 * Each node's place among its siblings: an order with few edges running backward between them (Eades, Lin and Smyth's
 * greedy feedback arc set: sinks go last, sources first, else the node with the most out minus in), ties by id.
 */
function siblingRanks(graph: ViewGraph, pairs: [string, string][]): Map<string, number> {
  const rank = new Map<string, number>();
  for (const siblings of graph.childrenOf.values()) {
    const left = new Set(siblings.map((n) => n.id));
    const arcs = pairs.filter(([a, b]) => a !== b && left.has(a) && left.has(b));
    const head: string[] = [];
    const tail: string[] = [];
    const degree = (id: string, end: 0 | 1) => arcs.filter((p) => p[end] === id && left.has(p[1 - end]!)).length;
    while (left.size > 0) {
      const ids = [...left].sort(cmp);
      const sink = ids.find((id) => degree(id, 0) === 0);
      if (sink !== undefined) {
        tail.unshift(sink);
        left.delete(sink);
        continue;
      }
      const source = ids.find((id) => degree(id, 1) === 0);
      const pick = source ?? ids.reduce((best, id) => (degree(id, 0) - degree(id, 1) > degree(best, 0) - degree(best, 1) ? id : best));
      head.push(pick);
      left.delete(pick);
    }
    for (const [k, id] of [...head, ...tail].entries()) rank.set(id, k);
  }
  return rank;
}
