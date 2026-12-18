import type { BundleDeployment, BundleElement, BundleLens, BundleRelationship } from "../../schema/bundle.ts";
import type { EnvironmentLevel } from "../../schema/workspace.ts";

/** The most nodes a View may have before `oversized-view` warns. */
export const MAX_VIEW_NODES = 150;

/** The kinds of Structural View: the three levels, the Infrastructure and Networking Views. */
export type ViewKind = "c1" | "c2" | "c3" | EnvironmentLevel;

/** The kinds of Logical View: the three levels. */
export type LogicalViewKind = Exclude<ViewKind, EnvironmentLevel>;

/** How Compare marks a node or edge of a View between two Bundles. */
export type CompareMark = "added" | "removed" | "changed" | "unchanged";

/**
 * One node of a resolved View: an Element, drawn as a box or as a container.
 * An Infrastructure or Networking View also has Deployment Targets (`target`),
 * Deployments (`deployment`, id `<service>@<target>`) and the System boxes
 * inside each Target (`system`, id `<system>@<target>`).
 */
export interface ViewNode {
  id: string;
  kind: BundleElement["kind"] | "target" | "deployment";
  name: string;
  /** The Element a Deployment or a Target's System box draws, when the node's id is not that Element's. */
  element?: string;
  /** A Deployment's Deployment Target. */
  target?: string;
  /** A Network Target's CIDR range, when it has one. */
  address?: string;
  /** A scaled Deployment's `instances` (a count above 1, or an autoscale range); absent for one instance. */
  instances?: BundleDeployment["instances"];
  /** The nearest ancestor that is itself a node of this View, else null. */
  parent: string | null;
  /** True when the Element has children in the Model that this View hides inside it. */
  collapsed: boolean;
  /** True for an External System or Service. */
  external: boolean;
  /** Set on every node of a View with a Lens: whether the Lens hits it, and for an impact Lens its nearest distance. */
  mark?: NodeMark;
  /** Set on every node of a View drawn for Compare (`compareView`). */
  change?: CompareMark;
}

/** How a Lens marks a node; a collapsed box is hit when anything inside it is. */
export interface NodeMark {
  hit: boolean;
  distance?: number;
  /** For an impact Lens: the origin itself, or the side of it the node sits on, at its nearest distance. */
  side?: ImpactSide;
}

export type ImpactSide = "origin" | "upstream" | "downstream";

/** The way a View draws: top to bottom, bottom to top, left to right or right to left. */
export type ViewDirection = "TB" | "BT" | "LR" | "RL";

/** How an edge's Relationships talk: a call is solid, an event (a Relationship with a `via` broker) is dotted, a bidirectional (a two-way connection) is solid with an arrowhead at both ends; a connection is a Network Connection, a plain line. */
export const EDGE_KINDS = ["call", "event", "bidirectional", "connection"] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/** Each Relationship edge kind's Key wording and dash, for the SVG and the viewer alike. */
export const EDGE_STYLE = {
  call: { key: "Solid: call (points to what it calls)" },
  event: { key: "Dotted: event (points the way it travels)", dash: "2 4" },
  bidirectional: { key: "Solid, both ends: two-way connection (from the side that opens it)" },
} satisfies Record<Exclude<EdgeKind, "connection">, { key: string; dash?: string }>;

/** The two nodes an edge's arrow is drawn between: it starts on `from` and ends on `to`. */
export interface DrawnEnds {
  from: string;
  to: string;
}

/** What identifies an edge within a View: its two ends and kind, since a call and an event may join the same pair. */
export const edgeId = (e: { from: string; to: string; kind: EdgeKind }) => `${e.from}>${e.to}>${e.kind}`;

/** The ends an edge's arrow is drawn between: `drawn`, else `from` → `to`. */
export const drawnEnds = (e: Pick<ViewEdge, "from" | "to" | "drawn">): DrawnEnds => e.drawn ?? { from: e.from, to: e.to };

/** An edge between two nodes, with the declared Relationships beneath it. */
export interface ViewEdge {
  from: string;
  to: string;
  /** Relationships merge per pair and kind, so a call and an event between two nodes are two edges. */
  kind: EdgeKind;
  relationships: BundleRelationship[];
  /** The ends the arrow is drawn between: an event runs Publisher → Subscriber, against `from` → `to`, which stay the stored direction analysis follows. Absent on a Network Connection. */
  drawn?: DrawnEnds;
  /** An event edge's `via <broker> · <channel>`, each distinct pair once. */
  label?: string;
  /** Set on a Network Connection (a Networking View edge): drawn without an arrowhead, labeled with its `kind`. */
  connection?: { kind: string; description?: string };
  /** Set on every edge of a View with a Lens: whether the Lens lights it. */
  lit?: boolean;
  /** Set on every edge of a View drawn for Compare (`compareView`). */
  change?: CompareMark;
}

/** A Structural View resolved to nodes and edges, sorted by id and by `from`, then `to`. */
export interface ResolvedView {
  id: string;
  kind: ViewKind;
  title: string;
  /** The way the View draws: a Saved View's own, else `TB` for an Infrastructure or Networking View, else `LR`. */
  direction: ViewDirection;
  /** An Infrastructure or Networking View's Environment. */
  environment?: string;
  /** A Saved View's Lens, if it carries one. */
  lens?: BundleLens;
  nodes: ViewNode[];
  edges: ViewEdge[];
}

export interface ResolveOptions {
  /**
   * Systems and Services to open, showing their children; viewer state, not a
   * different View. A box opens only while it is itself shown, so a Service
   * stays shut inside a closed System. C1 opens nothing.
   */
  expand?: readonly string[];
  /**
   * Systems the C2 Landscape shows closed (it opens every other System), or
   * boxes a Saved View opens that the viewer closes. Viewer state, like
   * `expand`; other Generated Views ignore it. On the C2 Landscape a System
   * also in `expand` is open.
   */
  collapse?: readonly string[];
  /**
   * The Lens over the View, which marks nodes and lights edges without
   * changing which nodes the View holds: `"own"` (the default) is a Saved
   * View's own Lens and none on any other View, `"none"` is no Lens, and a
   * given Lens replaces the View's own.
   */
  lens?: LensChoice;
}

/** Which Lens a View is resolved with: its own, none, or this one. */
export type LensChoice = "own" | "none" | BundleLens;

/** The kinds a View is listed under: a Saved Structural View's is its `level`. */
export type ListedKind = ViewKind | "dynamic";

/** A View as listed, without its nodes and edges. */
export interface ViewSummary {
  id: string;
  kind: ListedKind;
  title: string;
  /** Only a Saved View has one: its folder, `/`-separated, or null at the top level. */
  folder?: string | null;
  /** Only a Saved View has them, and only when written: its one-line summary and its full write-up. */
  summary?: string;
  description?: string;
}
