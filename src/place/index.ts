import type { Direction } from "../render/layout.ts";
import { EDGE_KINDS, ownViewId, type EdgeKind } from "../core/views/index.ts";
import type { Bundle, BundleLens } from "../schema/bundle.ts";
import { POINT_GRAMMAR } from "../revisions/index.ts";

export type { Direction };
export type Lens = BundleLens;
export type ImpactWay = "upstream" | "downstream" | "both";
const ways: readonly ImpactWay[] = ["upstream", "downstream", "both"];
export const directions: readonly Direction[] = ["TB", "BT", "LR", "RL"];
/** The values of `paths`, `mode` and `brokers` that aren't numbers, shared by the parser, the formatter and the list. */
const SHORTEST = "shortest";
const GRAPH = "graph";
const BROKERS_ON = "1";
const BROKERS_OFF = "0";

/** Values as a sentence: `` `a`, `b` or `c` ``. */
const oneOf = (values: readonly (string | number)[]): string => {
  const code = values.map((v) => `\`${v}\``);
  return code.length < 2 ? code.join("") : `${code.slice(0, -1).join(", ")} or ${code.at(-1)}`;
};

/** The route every place sits under: a View, by id. Query parameters follow a `?`. */
const ROUTE_PREFIX = "#/view/";
export const VIEW_ROUTE = {
  prefix: ROUTE_PREFIX,
  syntax: `${ROUTE_PREFIX}<view-id>`,
  does: "Opens the View with this id: `c2`, a Generated View such as `c2/payments:payments` or `infrastructure/prod`, or a Saved View's qualified id. An empty route opens the top-most View, the C1 Landscape `c1`.",
} as const;

/** A query parameter the viewer reads from its URL. */
export interface UrlParameter {
  name: string;
  /** The values it takes, as Markdown. */
  values: string;
  /** What it does on screen, as Markdown. */
  does: string;
}

/**
 * Every query parameter the viewer reads, in the order it writes them.
 * `parsePlace` and `formatPlace` read and write only these names, and the
 * docs' viewer URL reference is generated from this list.
 */
/** The point grammar as a values cell. */
const POINT = POINT_GRAMMAR.charAt(0).toUpperCase() + POINT_GRAMMAR.slice(1);

export const URL_PARAMETERS = [
  { name: "open", values: "Element ids, separated by commas", does: "Opens these boxes to show what is inside them, in the order they were opened." },
  { name: "closed", values: "Element ids, separated by commas", does: "Closes these boxes: Systems on the C2 Landscape, which opens every other System, or boxes a Saved View opens with `expand`. Read on no other View." },
  { name: "sel", values: "An Element id", does: "Selects this node and shows it in the Panel." },
  { name: "rel", values: "Two node ids, separated by a comma, in the edge's stored (dependency) order, then `event` for a dotted edge or `bidirectional` for a two-way one", does: "Selects the edge between the two nodes (the dotted one when it ends `event`, the two-way one when it ends `bidirectional`, else the solid call, or the pair's only edge when it has no call) and shows its Relationships in the Panel. Read only without `sel`." },
  { name: "dir", values: oneOf(directions), does: "Lays the View out in this direction. Left out, the View's own direction." },
  { name: "impact", values: "An Element id", does: "Turns on the Impact Lens around this Element." },
  { name: "way", values: oneOf(ways), does: "Which way the Impact Lens looks. Left out, `both`. Read only with `impact`." },
  { name: "team", values: "A Team id", does: "Turns on the Team Lens: what this Team owns. Read only without `impact`." },
  { name: "from", values: "An Element id", does: "Turns on the Connect to… Lens: the paths from this Element to the one `to` names. Read only without `impact` and `team`." },
  { name: "to", values: "An Element id", does: "The other end of the Connect to… Lens. Read only with `from`." },
  { name: "paths", values: `${oneOf([SHORTEST])}, or a whole number of hops`, does: "Which paths the Connect to… Lens lights: the shortest, however long, or every path of at most that many hops. Left out, `shortest`." },
  { name: "picks", values: "Element or Deployment ids, separated by commas", does: "Picks these nodes, as Save as View and downloads use them." },
  { name: "step", values: "A whole number from 1", does: "Selects this Step of a Dynamic View." },
  { name: "mode", values: oneOf([GRAPH]), does: "Draws a Dynamic View as the graph of numbered Steps instead of the sequence chart." },
  { name: "brokers", values: oneOf([BROKERS_ON, BROKERS_OFF]), does: "`1` draws a Dynamic View's event Steps as publish and deliver legs through their broker, and `0` draws them direct. Left out, the Workspace's `viewer: brokers` setting." },
  { name: "at", values: POINT, does: "Shows the whole viewer at this past Revision." },
  { name: "vs", values: POINT, does: "Compares against this Revision: what changed from it to `at`, or to the latest. A Dynamic View ignores it: it shows a notice with a link to clear the compare." },
  { name: "adr", values: "An ADR's qualified id, such as `payments:0001`", does: "Opens this ADR in the reader." },
  { name: "tour", values: "A Tour's qualified id, such as `digital:first-day`", does: "Plays this Tour: its card over the canvas says what the Stop shows, with Back and Next. It stays on as the reader moves around, until they close it." },
  { name: "stop", values: "A whole number from 1", does: "Which Stop of the Tour is playing. Left out, `1`. Read only with `tour`." },
] as const satisfies readonly UrlParameter[];

export type UrlParameterName = (typeof URL_PARAMETERS)[number]["name"];

/** Whether a hash names a place: it starts with the View route. */
export const isPlaceHash = (hash: string): boolean => hash.startsWith(VIEW_ROUTE.prefix);

/**
 * Everything on screen, as the URL holds it: the View, its open boxes (in the
 * order they were opened) and, on the C2 Landscape or a Saved View, its closed boxes, the selected node, the direction (null for the
 * View's default), the Lens and the picked nodes; on a Dynamic View also the
 * selected Step, the Sequence | Graph mode and whether brokers are shown (null: the Workspace's default);
 * and the ADR open in the reader.
 */
export interface Place {
  view: string;
  open: string[];
  /** Boxes closed on the C2 Landscape (which opens every other System) or on a Saved View (which opens some with `expand`); read on no other View. */
  closed: string[];
  selected: string | null;
  /** The selected edge, by its two nodes; never set with `selected`. */
  edge: EdgeRef | null;
  direction: Direction | null;
  lens: Lens | null;
  picks: string[];
  /** A Dynamic View's selected Step, by its number. */
  step: number | null;
  /** A Dynamic View drawn as the numbered-Step graph instead of the sequence chart. */
  graph: boolean;
  /** A Dynamic View's event Steps drawn as publish and deliver legs through their broker; null for the Workspace's default. */
  brokers: boolean | null;
  /** A past Revision the whole viewer shows (a tag, sha or date); null for the latest. */
  at: string | null;
  /** A Revision to Compare against: Compare shows what changed from it to `at` (or the latest). */
  vs: string | null;
  /** The ADR open in the reader, by its qualified id. */
  adr: string | null;
  /** The Tour playing, by its qualified id, and its Stop by number. */
  tour: TourStop | null;
}

/** A Tour and one of its Stops, by number from 1. */
export interface TourStop {
  id: string;
  stop: number;
}

/** An edge of a View, by the nodes at its two ends and its kind; a link may leave the kind out. */
export interface EdgeRef {
  from: string;
  to: string;
  kind?: EdgeKind;
}

/** The edge `ref` names: of its kind, else the pair's call, else the pair's only edge. */
export function findEdge<E extends Required<EdgeRef>>(edges: readonly E[], ref: EdgeRef): E | undefined {
  const pair = edges.filter((e) => e.from === ref.from && e.to === ref.to);
  return pair.find((e) => e.kind === (ref.kind ?? "call")) ?? (ref.kind === undefined && pair.length === 1 ? pair[0] : undefined);
}

/** Where an empty or unreadable hash lands: the top-most View, the C1 Landscape. */
export const HOME: Place = { view: "c1", open: [], closed: [], selected: null, edge: null, direction: null, lens: null, picks: [], step: null, graph: false, brokers: null, at: null, vs: null, adr: null, tour: null };

/** The route, then the View id up to the first `?`, then the query. */
const ROUTE_PATTERN = new RegExp(`^${ROUTE_PREFIX}([^?]*)(?:\\?(.*))?$`);

/**
 * Reads a place from a hash such as `#/view/c2?open=shop:cart&closed=payments:payments&sel=shop:cart&dir=TB`.
 * A Lens is `impact=<id>&way=upstream|downstream|both`, `team=<id>` or
 * `from=<id>&to=<id>&paths=shortest|4`; picks are `picks=a,b`. A Dynamic
 * View adds `step=<n>`, `mode=graph` and `brokers=1` or `brokers=0`; an open ADR is `adr=<id>`.
 * `at=<point>` shows a past Revision and `vs=<point>` Compares against one.
 */
export function parsePlace(hash: string): Place {
  const match = ROUTE_PATTERN.exec(hash);
  if (!match) return HOME;
  const params = new URLSearchParams(match[2] ?? "");
  const get = (name: UrlParameterName) => params.get(name);
  const list = (name: UrlParameterName) => [...new Set((get(name) ?? "").split(",").filter(Boolean))];
  const dir = get("dir") as Direction | null;
  return {
    view: decodeView(match[1]!) || HOME.view,
    open: list("open"),
    closed: list("closed"),
    selected: get("sel") || null,
    edge: get("sel") ? null : parseEdge(get("rel")),
    direction: dir !== null && directions.includes(dir) ? dir : null,
    lens: parseLens(get),
    picks: list("picks"),
    step: positive(get("step")),
    graph: get("mode") === GRAPH,
    brokers: { [BROKERS_ON]: true, [BROKERS_OFF]: false }[get("brokers") ?? ""] ?? null,
    at: get("at") || null,
    vs: get("vs") || null,
    adr: get("adr") || null,
    tour: get("tour") ? { id: get("tour")!, stop: positive(get("stop")) ?? 1 } : null,
  };
}

/** A View id cut off mid-escape (`c2%`) is unreadable: it lands on HOME, as an unreadable hash does. */
function decodeView(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return HOME.view;
  }
}

function parseEdge(s: string | null): EdgeRef | null {
  const [from, to, kind, ...rest] = (s ?? "").split(",");
  if (!from || !to || rest.length > 0) return null;
  if (kind === undefined) return { from, to };
  return EDGE_KINDS.includes(kind as EdgeKind) ? { from, to, kind: kind as EdgeKind } : null;
}

function positive(s: string | null): number | null {
  const n = Number(s);
  return s !== null && Number.isInteger(n) && n > 0 ? n : null;
}

function parseLens(get: (name: UrlParameterName) => string | null): Lens | null {
  const impact = get("impact");
  if (impact) {
    const way = get("way") as ImpactWay | null;
    return { impact, direction: way !== null && ways.includes(way) ? way : "both" };
  }
  const team = get("team");
  if (team) return { team };
  const [from, to] = [get("from"), get("to")];
  if (from && to) {
    const hops = Number(get("paths"));
    return { path: { from, to, paths: Number.isInteger(hops) && hops > 0 ? hops : SHORTEST } };
  }
  return null;
}

/** One `name=value` pair; `value` is already encoded. */
const pair = (name: UrlParameterName, value: string | number): string => `${name}=${value}`;

function formatLens(lens: Lens): string[] {
  if ("impact" in lens) return [pair("impact", encode(lens.impact)), pair("way", lens.direction)];
  if ("team" in lens) return [pair("team", encode(lens.team))];
  const { from, to, paths } = lens.path;
  return [pair("from", encode(from)), pair("to", encode(to)), ...(paths !== undefined && paths !== SHORTEST ? [pair("paths", paths)] : [])];
}

/** Writes a place as a hash; ids keep their `:`, `/` and `@` (a Deployment's `<service>@<target>`) so links stay readable. */
export function formatPlace(place: Place): string {
  const query: string[] = [];
  if (place.open.length > 0) query.push(pair("open", place.open.map(encode).join(",")));
  if (place.closed.length > 0) query.push(pair("closed", place.closed.map(encode).join(",")));
  if (place.selected !== null) query.push(pair("sel", encode(place.selected)));
  if (place.edge !== null && place.selected === null) query.push(pair("rel", `${encode(place.edge.from)},${encode(place.edge.to)}${place.edge.kind === undefined || place.edge.kind === "call" ? "" : `,${place.edge.kind}`}`));
  if (place.direction !== null) query.push(pair("dir", place.direction));
  if (place.lens !== null) query.push(...formatLens(place.lens));
  if (place.picks.length > 0) query.push(pair("picks", place.picks.map(encode).join(",")));
  if (place.step !== null) query.push(pair("step", place.step));
  if (place.graph) query.push(pair("mode", GRAPH));
  if (place.brokers !== null) query.push(pair("brokers", place.brokers ? BROKERS_ON : BROKERS_OFF));
  if (place.at !== null) query.push(pair("at", encode(place.at)));
  if (place.vs !== null) query.push(pair("vs", encode(place.vs)));
  if (place.adr !== null) query.push(pair("adr", encode(place.adr)));
  if (place.tour !== null) query.push(pair("tour", encode(place.tour.id)), pair("stop", place.tour.stop));
  return `${VIEW_ROUTE.prefix}${encode(place.view)}${query.length > 0 ? `?${query.join("&")}` : ""}`;
}

const encode = (s: string) => encodeURIComponent(s).replace(/%3A/gi, ":").replace(/%2F/gi, "/").replace(/%40/gi, "@");

/**
 * Opens a View afresh: nothing opened or closed, nothing selected or picked, its default
 * direction, no ADR; a Lens carries over when given, and `at`, `vs` and the Tour from
 * the place it is opened from, so moving around stays at the same Revisions and in the Tour.
 */
export const viewPlace = (view: string, selected: string | null = null, lens: Lens | null = null, from?: Pick<Place, "at" | "vs"> & Partial<Pick<Place, "tour">>): Place => ({
  view,
  open: [],
  closed: [],
  selected,
  edge: null,
  direction: null,
  lens,
  picks: [],
  step: null,
  graph: false,
  brokers: null,
  at: from?.at ?? null,
  vs: from?.vs ?? null,
  adr: null,
  tour: from?.tour ?? null,
});

/**
 * The Place that shows an Element without reference to any View on screen: a
 * Component lands on its Service's View, a Person on `c1`, any other on its
 * own View, or the C2 Landscape when it has none; the Element is selected.
 * `from` and `lens` carry over as in `viewPlace`.
 */
export function elementPlace(bundle: Bundle, id: string, lens: Lens | null = null, from?: Pick<Place, "at" | "vs"> & Partial<Pick<Place, "tour">>): Place {
  const element = bundle.elements.find((e) => e.id === id);
  const home = element?.kind === "component" ? ownViewId(bundle, element.parent!) : element?.kind === "person" ? "c1" : ownViewId(bundle, id);
  // An Element outside any System has no View of its own; it sits on the C2 Landscape, which C1 (home) leaves out.
  return viewPlace(home ?? "c2", id, lens, from);
}

/** A level of the Panel's stack: the base content (a Dynamic View's walkthrough, or Compare's Changes), the Step, the Element or edge, the ADR. */
export type PanelLevel = "walkthrough" | "changes" | "step" | "element" | "edge" | "adr";

/** The Panel's base content (ADR 0014): a Dynamic View's walkthrough, or Compare's Changes list. */
export type BaseContent = Extract<PanelLevel, "walkthrough" | "changes">;

/** Whether a level, or a value read from storage, is base content. */
export const isBase = (level: unknown): level is BaseContent => level === "walkthrough" || level === "changes";

/** The Panel's stack, shallowest first; the Panel shows the last level (ADR 0014). A Dynamic View ignores `vs`. */
export function panelStack(place: Place, dynamic: boolean): PanelLevel[] {
  const stack: PanelLevel[] = [];
  if (dynamic) stack.push("walkthrough");
  else if (place.vs !== null) stack.push("changes");
  if (place.step !== null) stack.push("step");
  if (place.selected !== null) stack.push("element");
  else if (place.edge !== null) stack.push("edge");
  if (place.adr !== null) stack.push("adr");
  return stack;
}

/** The Place "Back" goes to: the deepest of `adr`, the selected Element or edge, and `step` cleared; null when only base content (or nothing) is left. */
export function backPlace(place: Place): Place | null {
  if (place.adr !== null) return { ...place, adr: null };
  if (place.selected !== null || place.edge !== null) return { ...place, selected: null, edge: null };
  if (place.step !== null) return { ...place, step: null };
  return null;
}
