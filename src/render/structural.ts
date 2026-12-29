import { describeLens, drawnEnds, EDGE_STYLE, edgeId, instancesChip, targetDetail, type DrawnEnds, type EdgeKind, type ResolvedView, type ViewEdge, type ViewNode } from "../core/views/index.ts";
import { shortText } from "../core/short-text.ts";
import type { Bundle, BundleLens, ServiceType } from "../schema/bundle.ts";
import { teamStyles, type TeamStyle } from "./teams.ts";

/** A Service type's label: the capitalised type, bar `web` and `mobile`, which say "app". */
const TYPE_LABELS: Partial<Record<ServiceType, string>> = { web: "Web app", mobile: "Mobile app" };
export const typeLabel = (type: ServiceType): string => TYPE_LABELS[type] ?? type[0]!.toUpperCase() + type.slice(1);

/** Each node kind's display name. */
export const KIND_NAMES: Record<ViewNode["kind"], string> = { person: "Person", system: "System", service: "Service", component: "Component", target: "Deployment Target", deployment: "Deployment" };

/** What one box of a Structural View says and how it is marked, before any pixels or colours. */
export interface DrawnBox {
  /** The View's node, its Lens mark (`NodeMark`) passed through unchanged. */
  node: ViewNode;
  /** An open box, drawn as a frame around the boxes inside it. */
  container: boolean;
  /** The kind word in a card's top row, or in an open box's head after the name: "System", "External System", "Datastore", "Region". Drawn in capitals. */
  kind: string;
  /** The foot band's text: the technology, a Deployment's address, a collapsed System's "4 Services"; empty when there is none. */
  sublabel: string;
  /** What the card says under the name: the Element's short text (a Deployment's is the deployed Element's), or the Target's; empty when there is none. */
  description: string;
  /** A Service's (or its Deployment's) type when it isn't a plain app: drawn as its own shape. */
  type: Exclude<ServiceType, "app"> | undefined;
  team: TeamStyle | undefined;
  /** The Owner label to draw: `team`, or undefined when the Workspace sets `viewer: owners: false`. `team` still colors the Team Lens ring. */
  tile: TeamStyle | undefined;
  /** A scaled Deployment's count chip, `×3` or `2–10`; set, the box also draws its stack. */
  chip: string | undefined;
  /** A Deployment Target's Target Depth: 1 for an outermost Target, one more per Target it nests in. */
  targetDepth: number | undefined;
}

/** How one edge is drawn: its line style and arrowheads. Its label is in the Layout, which reserves room for it. */
export interface DrawnEdge {
  kind: EdgeKind;
  /** The two nodes the arrow runs between. */
  ends: DrawnEnds;
  /** An arrowhead at the drawn `to` end; a Network Connection has none. */
  head: boolean;
  /** An arrowhead at the drawn `from` end too: a bidirectional edge. */
  tail: boolean;
}

/** What an edge's label says, uncut: a title line and a muted detail line, either of which may be empty. */
export interface EdgeWords {
  title: string;
  detail: string;
}

/**
 * An edge's label: a Relationship's description over its technology, after an
 * event's `via <broker> · <channel>` so a cut line keeps it; "N relationships"
 * over their technologies for a merged edge; a Network Connection's kind over its
 * description. Undefined when there is nothing to say.
 */
export function edgeWords(edge: ViewEdge): EdgeWords | undefined {
  const words = (title: string, ...details: (string | null | undefined)[]) => ({ title, detail: details.filter(Boolean).join(" · ") });
  const { connection, relationships: rs } = edge;
  const said = connection
    ? words(connection.kind, connection.description)
    : rs.length === 1
      ? words(shortText(rs[0]!) ?? "", edge.label, rs[0]!.technology)
      : words(`${rs.length} relationships`, edge.label, [...new Set(rs.map((r) => r.technology).filter(Boolean))].join(", "));
  return said.title || said.detail ? said : undefined;
}

/** One row of the Key: what a mark or line style on the View means. */
export type KeyRow = { row: "team" | "external" | "broker" | Exclude<EdgeKind, "connection"> | "scaled" | "origin" | "upstream" | "downstream"; label: string } | { row: "lens"; lens: BundleLens; label: string };

export interface StructuralDrawing {
  /** By node id. */
  boxes: Map<string, DrawnBox>;
  /** By `edgeId`. */
  edges: Map<string, DrawnEdge>;
  /** The Key rows that apply to the View, in reading order. */
  key: KeyRow[];
}

/**
 * What a Structural View's boxes say, how its edges are drawn and which Key
 * rows it needs, for the canvas and the Export to paint alike. It needs no
 * Layout, so it holds no positions, colours or sizes.
 */
export function structuralDrawing(view: ResolvedView, bundle: Bundle): StructuralDrawing {
  const elements = new Map(bundle.elements.map((e) => [e.id, e]));
  const targets = new Map(bundle.targets.map((t) => [t.id, t]));
  const teams = teamStyles(bundle);
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const containers = new Set(view.nodes.map((n) => n.parent).filter((p) => p !== null));
  const deployments = new Map(bundle.deployments.filter((d) => d.environment === view.environment).map((d) => [`${d.service}>${d.target}`, d]));
  const targetDepth = (n: ViewNode): number => (n.kind !== "target" ? 0 : 1 + (n.parent === null ? 0 : targetDepth(byId.get(n.parent)!)));

  /** What a collapsed box holds: "4 Services", "1 Component". */
  const holds = (id: string): string | undefined => {
    const kids = bundle.elements.filter((e) => e.parent === id);
    if (kids.length === 0) return undefined;
    const noun = kids.every((k) => k.kind === "service") ? "Service" : kids.every((k) => k.kind === "component") ? "Component" : "Element";
    return `${kids.length} ${noun}${kids.length === 1 ? "" : "s"}`;
  };

  const kind = (n: ViewNode, type: DrawnBox["type"]): string => {
    const target = n.kind === "target" ? targets.get(n.id) : undefined;
    if (target) return target.kind;
    if (n.kind === "system") return n.external ? "External System" : "System";
    if (n.kind === "service" || n.kind === "deployment") return `${n.external ? "External " : ""}${type ? typeLabel(type) : KIND_NAMES[n.kind]}`;
    return KIND_NAMES[n.kind];
  };

  const sublabel = (n: ViewNode, container: boolean): string => {
    const target = n.kind === "target" ? targets.get(n.id) : undefined;
    if (target) return targetDetail(target);
    const element = elements.get(n.element ?? n.id);
    if (n.kind === "deployment") {
      const url = deployments.get(`${n.element}>${n.target}`)?.url;
      if (url) return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
      const at = n.target === undefined ? undefined : targets.get(n.target)?.name;
      if (at) return at;
    }
    if (n.kind === "system") return n.external || container || !element ? "" : (holds(element.id) ?? "");
    return (element && "technology" in element ? element.technology : null) ?? "";
  };

  const boxes = new Map(
    view.nodes.map((n): [string, DrawnBox] => {
      const element = elements.get(n.element ?? n.id);
      const owner = element?.owner ?? (n.kind === "target" ? targets.get(n.id)?.owner : undefined);
      const container = containers.has(n.id);
      const type = element?.kind === "service" && element.type !== "app" ? element.type : undefined;
      const team = teams.get(owner ?? "");
      return [
        n.id,
        {
          node: n,
          container,
          kind: kind(n, type),
          sublabel: sublabel(n, container),
          description: shortText(n.kind === "target" ? targets.get(n.id) : element) ?? "",
          type,
          team,
          tile: bundle.viewer.owners ? team : undefined,
          chip: n.instances === undefined ? undefined : instancesChip(n.instances),
          targetDepth: n.kind === "target" ? targetDepth(n) : undefined,
        },
      ];
    }),
  );

  const edges = new Map(view.edges.map((e): [string, DrawnEdge] => [edgeId(e), { kind: e.kind, ends: drawnEnds(e), head: !e.connection, tail: e.kind === "bidirectional" }]));

  const kinds = new Set(view.edges.map((e) => e.kind));
  const lens = view.lens;
  const key: KeyRow[] = [
    ...(bundle.viewer.owners ? [{ row: "team" as const, label: "Swatch and code: owning Team" }] : []),
    { row: "external", label: "Grey, hatched: External" },
    { row: "broker", label: "Striped band: broker" },
    ...(["call", "event", "bidirectional"] as const).filter((k) => kinds.has(k)).map((k) => ({ row: k, label: EDGE_STYLE[k].key })),
    ...(view.nodes.some((n) => n.instances !== undefined) ? [{ row: "scaled" as const, label: "Stacked: scaled (×3 fixed, 2–10 autoscale)" }] : []),
    ...(lens && "impact" in lens
      ? [
          { row: "origin" as const, label: "Lens origin" },
          { row: "upstream" as const, label: "Upstream" },
          { row: "downstream" as const, label: "Downstream" },
        ]
      : []),
    ...(lens ? [{ row: "lens" as const, lens, label: `Lens: ${describeLens(bundle, lens)}` }] : []),
  ];

  return { boxes, edges, key };
}
