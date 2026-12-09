import {
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewportStore,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { memo, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { instancesChip, type CompareMark, type ImpactSide, type NodeMark, type ResolvedView, type ViewNode } from "../../src/core/views/index.ts";
import type { BundleDeployment, BundleElement, BundleRelationship } from "../../src/schema/bundle.ts";
import type { TeamStyle } from "../../src/render/teams.ts";
import type { LaidOut } from "./layout.ts";
import { NODE_SIZES } from "../../src/render/layout.ts";
import { targetStep } from "../../src/render/tokens.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { useReducedMotion } from "./motion.ts";
import { usePanelWidth } from "./panel-width.tsx";
import type { Workspace } from "./workspace.ts";
import type { EdgeRef } from "./place.ts";
import { CtrlWheelZoom } from "./wheel.tsx";
import { FlowDash, LABEL, MARKER, relayPlan, twoWay, type RelayLeg } from "./combine.prototype.tsx";

/** The sub-label under a box's name, as the Variant D prototype writes it: "System · 4 Services", "datastore · Postgres", "External System". */
function describe(node: ViewNode, element: BundleElement | undefined, technology: string | null, holds: string | undefined, deployedAt: string | undefined): string {
  const ext = node.external ? "EXT · " : "";
  if (node.kind === "deployment" && deployedAt) return deployedAt;
  if (node.kind === "system") return node.external ? `${ext}External System` : ["System", holds].filter(Boolean).join(" · ");
  if (node.kind === "service" || node.kind === "deployment") {
    const type = element?.kind === "service" && element.type !== "app" ? element.type : KIND_LABEL[node.kind];
    return ext + [`${node.external ? "External " : ""}${type}`, technology].filter(Boolean).join(" · ");
  }
  return [KIND_LABEL[node.kind], technology].filter(Boolean).join(" · ");
}

const deploymentKey = (service?: string, target?: string) => `${service}>${target}`;

/** A Deployment's sub-label, as the prototype writes it: its URL's host and path, else the Deployment Target it runs on. */
function deployedAt(workspace: Workspace, deployment: BundleDeployment | undefined, node: ViewNode): string | undefined {
  if (deployment?.url) return deployment.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return node.target === undefined ? undefined : workspace.targets.get(node.target)?.name;
}

/** Each kind's pictogram, and a Service's type when it isn't a plain app. */
const KIND_ICON: Record<string, IconName> = { person: "person", system: "system", service: "service", component: "component", deployment: "deployment", target: "target", datastore: "datastore", broker: "broker" };

/** Above this many boxes the overview map earns its corner; below it the whole View already fits on screen. */
const MINIMAP_MIN_NODES = 40;

/** An impact badge's sign and words: the origin, or the side and distance from it. */
const SIDE_LABEL: Record<ImpactSide, string> = { origin: "origin", upstream: "upstream", downstream: "downstream" };
const SIDE_ICON: Record<ImpactSide, IconName> = { origin: "origin", upstream: "up", downstream: "down" };

/** What a collapsed box holds, as the prototype shows it: "4 Services", "1 Component". */
function countInside(workspace: Workspace, id: string | undefined): string | undefined {
  if (id === undefined) return undefined;
  const kids = workspace.children(id);
  if (kids.length === 0) return undefined;
  const noun = kids[0]!.kind === "service" ? "Service" : kids[0]!.kind === "component" ? "Component" : "Element";
  return `${kids.length} ${noun}${kids.length === 1 ? "" : "s"}`;
}

/** Animated transitions run up to this many nodes, and never with `prefers-reduced-motion`. */
export const ANIMATE_MAX_NODES = 100;
const DURATION = 300;
/** Below this zoom, sub-labels and Team codes hide. */
export const DETAIL_ZOOM = 0.45;
/** A fit never shrinks the drawing below this; a bigger View opens at its start, readable, and pans for the rest. */
export const MIN_FIT_ZOOM = 0.6;
/** The space kept between the drawing and the canvas edges, or the Element panel. */
const FIT_PAD = 32;
/** How long a selection waits before panning, so a double-click's second click still lands on the same box. */
const DOUBLE_CLICK_WAIT = 400;

export interface CanvasProps {
  workspace: Workspace;
  laidOut: LaidOut;
  selected: string | null;
  /** The selected edge, shown in the Relationship panel. */
  selectedEdge: EdgeRef | null;
  open: readonly string[];
  /** Changes when the screen should fit the drawing again, such as a new View or direction. */
  fitKey: string;
  /** The same View resolved with the Lens, when one is on: its node marks and lit edges are drawn over this Layout. */
  lensed?: ResolvedView;
  /** Picked node ids. */
  picks: readonly string[];
  /** Ringed rather than badged: a Team Lens. */
  ring: boolean;
  onSelect: (id: string | null) => void;
  onSelectEdge: (edge: EdgeRef) => void;
  /** Shift-click: picks or unpicks a node. */
  onPick: (id: string) => void;
  onToggle: (id: string, open: boolean) => void;
  onOpenView: (id: string) => void;
  /** Called once a Layout is fitted to the screen and any transition has finished. */
  onSettled: (laidOut: LaidOut) => void;
}

interface BoxData extends Record<string, unknown> {
  node: ViewNode;
  /** A Service's (or its Deployment's) type, when not a plain app: drawn as its own shape and glyph. */
  type: "datastore" | "broker" | undefined;
  sublabel: string;
  team: TeamStyle | undefined;
  container: boolean;
  /** A Deployment Target's Target Depth ground: 1 for an outermost Target, one step more per Target it nests in, capped. */
  targetStep: number | undefined;
  /** The box was laid out a line taller, for a name too long for the widest box. */
  twoLine: boolean;
  /** `+` when collapsed with children to show, `−` when opened by the viewer or an open System on the C2 Landscape, else neither. */
  toggle: "expand" | "collapse" | null;
  onToggle: (id: string, open: boolean) => void;
  /**
   * Where the box's arrow tile goes, a level down, when it has one: `own`, its own View, other than the one on
   * screen; `landscape`, the C2 Landscape, for a System on the C1 Landscape.
   */
  wayIn: "own" | "landscape" | null;
  onOpenView: (id: string) => void;
  mark?: NodeMark;
  ring?: boolean;
  picked?: boolean;
  /** Set while Comparing: how this node changed between the two Revisions. */
  change: CompareMark | undefined;
  hover?: "end";
}

interface RouteData extends Record<string, unknown> {
  points: { x: number; y: number }[];
  faded: boolean;
  /** The edge is the one shown in the Relationship panel. */
  picked: boolean;
  /** Set while a Lens is on: whether it lights this edge. */
  lit: boolean | undefined;
  hovered?: true;
  change: CompareMark | undefined;
  from: string;
  to: string;
  /** What the edge carries, one Relationship a line: its tooltip. */
  tooltip: string;
  /** PROTOTYPE (#392): both ends are picked, so the edge is on the picked route and flows. */
  route: boolean;
  /** PROTOTYPE (#392): this edge's leg of the relay over the picked route. */
  relay?: RelayLeg;
  /** PROTOTYPE (#392): a combined two-way edge's Relationships each way. */
  pair?: { forth: readonly BundleRelationship[]; back: readonly BundleRelationship[] };
}

const KIND_LABEL: Record<ViewNode["kind"], string> = { person: "Person", system: "System", service: "Service", component: "Component", target: "Deployment Target", deployment: "Deployment" };

export function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}

function Flow({ workspace, laidOut, selected, selectedEdge, open, fitKey, lensed, picks, ring, onSelect, onSelectEdge, onPick, onToggle, onOpenView, onSettled }: CanvasProps) {
  const { view, layout } = laidOut;
  const reducedMotion = useReducedMotion();
  const animate = !reducedMotion && view.nodes.length <= ANIMATE_MAX_NODES;
  const zoomedOut = useViewportStore((s) => s.transform[2] < DETAIL_ZOOM);

  const marks = useMemo(() => new Map(lensed?.nodes.map((n) => [n.id, n.mark]) ?? []), [lensed]);
  const litEdges = useMemo(() => (lensed ? new Map(lensed.edges.map((e) => [`${e.from}>${e.to}`, e.lit === true])) : undefined), [lensed]);

  // The hovered edge, while it is still on screen: it lights over any Lens or selection, which return when it is left.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hovered = useMemo(() => layout.edges.find((e) => `${e.from}>${e.to}` === hoveredId), [layout, hoveredId]);
  // Read from what the pointer is over, not each edge's enter and leave: the hovered edge moves to draw last, and a pointer
  // that leaves before the browser re-hits it gets no mouseleave, so the edge would stay lit.
  useEffect(() => {
    const over = (event: Event) => setHoveredId((event.target as Element).closest?.(".arc-edge-hit")?.getAttribute("data-edge-hit") ?? null);
    const out = () => setHoveredId(null);
    document.addEventListener("mouseover", over);
    document.documentElement.addEventListener("mouseleave", out);
    return () => {
      document.removeEventListener("mouseover", over);
      document.documentElement.removeEventListener("mouseleave", out);
    };
  }, []);

  // Stacking, bottom to top: open boxes by depth, then every edge, then the boxes with nothing open inside them.
  // Edges sit over the open boxes they cross, so those never take the pointer from an edge's hover target.
  const { depth, edgeZ } = useMemo(() => {
    const byId = new Map(view.nodes.map((n) => [n.id, n]));
    const depthOf = (id: string): number => {
      const parent = byId.get(id)?.parent ?? null;
      return parent === null ? 0 : 1 + depthOf(parent);
    };
    const depth = new Map(view.nodes.map((n) => [n.id, depthOf(n.id)]));
    return { depth, edgeZ: 1 + Math.max(0, ...depth.values()) };
  }, [view]);

  const boxes = useMemo<Node<BoxData>[]>(() => {
    const byId = new Map(view.nodes.map((n) => [n.id, n]));
    const containers = new Set(view.nodes.map((n) => n.parent).filter((p) => p !== null));
    const deployments = new Map(workspace.bundle.deployments.filter((d) => d.environment === view.environment).map((d) => [deploymentKey(d.service, d.target), d]));
    const targetDepth = (id: string): number => {
      const node = byId.get(id);
      return node?.kind !== "target" ? 0 : 1 + (node.parent === null ? 0 : targetDepth(node.parent));
    };
    return layout.nodes.map((box) => {
      const node = byId.get(box.id)!;
      const element = workspace.byId.get(node.element ?? box.id);
      const target = node.kind === "target" ? workspace.targets.get(box.id) : undefined;
      const technology = element && "technology" in element ? element.technology : null;
      const canOpen = view.kind !== "c1" && view.kind !== "deployment" && node.collapsed && (node.kind === "system" || node.kind === "service");
      const wayIn = element && workspace.wayIn(element.id);
      return {
        id: box.id,
        type: "box",
        position: { x: box.x, y: box.y },
        width: box.width,
        height: box.height,
        style: { width: box.width, height: box.height },
        // A rebuilt node without `measured` loses its handle bounds, and React Flow hides its edges until it measures it again.
        measured: { width: box.width, height: box.height },
        zIndex: containers.has(box.id) ? depth.get(box.id)! : edgeZ + 1,
        draggable: false,
        connectable: false,
        data: {
          node,
          type: element?.kind === "service" && element.type !== "app" ? element.type : undefined,
          sublabel: target
            ? target.kind
            : describe(node, element, technology, containers.has(box.id) ? undefined : countInside(workspace, element?.id), node.kind === "deployment" ? deployedAt(workspace, deployments.get(deploymentKey(node.element, node.target)), node) : undefined),
          team: workspace.teams.get(element?.owner ?? target?.owner ?? ""),
          container: containers.has(box.id),
          targetStep: node.kind === "target" ? targetStep(targetDepth(box.id)) : undefined,
          twoLine: !containers.has(box.id) && box.height > NODE_SIZES[node.kind].height,
          toggle: canOpen ? "expand" : open.includes(box.id) ? "collapse" : null,
          onToggle,
          wayIn: wayIn === undefined || wayIn === view.id ? null : view.id === "c1" && element?.kind === "system" ? "landscape" : "own",
          onOpenView,
          change: node.change,
        },
      };
    });
  }, [view, layout, workspace, open, onToggle, onOpenView, depth, edgeZ]);

  const marked = useMemo(
    () =>
      boxes.map((n) => {
        const mark = marks.get(n.id);
        const picked = picks.includes(n.id);
        return n.id === selected || mark || picked ? { ...n, selected: n.id === selected, data: { ...n.data, mark, ring, picked } } : n;
      }),
    [boxes, selected, marks, ring, picks],
  );
  const nodes = useMemo(
    () => (hovered ? marked.map((n) => (n.id === hovered.from || n.id === hovered.to ? { ...n, data: { ...n.data, hover: "end" as const } } : n)) : marked),
    [marked, hovered],
  );

  const keyIcons = useMemo(() => iconsOn(nodes.map((n) => n.data.type ?? n.data.node.kind)), [nodes]);

  const edgeChanges = useMemo(() => new Map(view.edges.map((e) => [`${e.from}>${e.to}`, e.change])), [view]);
  const tooltips = useMemo(() => {
    const names = new Map(view.nodes.map((n) => [n.id, n.name]));
    return new Map(
      view.edges.map((e) => {
        const [from, to, pair] = [names.get(e.from) ?? e.from, names.get(e.to) ?? e.to, twoWay.get(e)];
        return [`${e.from}>${e.to}`, pair ? `${edgeTooltip(from, to, pair.forth)}\n${edgeTooltip(to, from, pair.back)}` : edgeTooltip(from, to, e.relationships)];
      }),
    );
  }, [view]);
  const pairs = useMemo(() => new Map(view.edges.flatMap((e) => (twoWay.has(e) ? [[`${e.from}>${e.to}`, twoWay.get(e)!] as const] : []))), [view]);
  const relay = useMemo(() => relayPlan(layout.edges.filter((e) => picks.includes(e.from) && picks.includes(e.to)), (k) => pairs.has(k), picks), [layout, picks, pairs]);
  const pickedEdge = selectedEdge ? `${selectedEdge.from}>${selectedEdge.to}` : null;
  const drawn = useMemo<Edge<RouteData>[]>(
    () =>
      layout.edges.map((e): Edge<RouteData> => {
        const pair = pairs.get(`${e.from}>${e.to}`);
        const arrow = { type: MarkerType.ArrowClosed, width: 16, height: 16 };
        return {
          id: `${e.from}>${e.to}`,
          source: e.from,
          target: e.to,
          type: "route",
          markerEnd: pair && MARKER === "mid" ? undefined : { ...arrow, orient: "auto" },
          markerStart: pair && MARKER === "ends" ? { ...arrow, orient: "auto-start-reverse" } : undefined,
          selectable: false,
          zIndex: edgeZ,
          data: {
            points: e.points,
            faded: pickedEdge !== null ? `${e.from}>${e.to}` !== pickedEdge : selected !== null && e.from !== selected && e.to !== selected,
            picked: `${e.from}>${e.to}` === pickedEdge,
            route: picks.includes(e.from) && picks.includes(e.to),
            relay: relay?.get(`${e.from}>${e.to}`),
            lit: litEdges?.get(`${e.from}>${e.to}`),
            change: edgeChanges.get(`${e.from}>${e.to}`),
            from: e.from,
            to: e.to,
            tooltip: tooltips.get(`${e.from}>${e.to}`) ?? "",
            pair,
          },
        };
      }),
    [layout, selected, pickedEdge, litEdges, edgeChanges, tooltips, edgeZ, pairs, picks, relay],
  );
  // The hovered edge draws last, over the others.
  const edges = useMemo(() => {
    const at = drawn.findIndex((e) => e.id === hoveredId);
    return at < 0 ? drawn : [...drawn.slice(0, at), ...drawn.slice(at + 1), { ...drawn[at]!, data: { ...drawn[at]!.data!, hovered: true as const } }];
  }, [drawn, hoveredId]);

  return (
    <ReactFlow
      className={["arc-flow", animate ? "arc-animate" : "", zoomedOut ? "arc-zoomed-out" : "", hovered ? "arc-hovering" : ""].filter(Boolean).join(" ")}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      minZoom={0.05}
      maxZoom={2}
      zoomOnDoubleClick={false}
      // Figma's pattern, for mouse and trackpad alike: scroll pans 1:1 (Shift turns a mouse wheel sideways),
      // pinch or ⌘/Ctrl with the wheel zooms, and a left- or middle-button drag on the background pans.
      panOnScroll
      panOnScrollSpeed={1}
      panOnDrag={[0, 1]}
      // A selected box stays at its own depth, so a selected container never covers the boxes inside it.
      elevateNodesOnSelect={false}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      proOptions={{ hideAttribution: true }}
      onNodeClick={(event, node) => (event.shiftKey ? onPick(node.id) : onSelect(node.id))}
      onNodeDoubleClick={(_, node) => onOpenView(node.id)}
      onEdgeClick={(_, edge) => onSelectEdge({ from: edge.source, to: edge.target })}
      onPaneClick={() => onSelect(null)}
    >
      <Panel position="bottom-left" className="arc-key-panel">
        <Key lens={lensed !== undefined} icons={keyIcons} scaled={view.nodes.some((n) => n.instances !== undefined)} />
      </Panel>
      {view.nodes.length > MINIMAP_MIN_NODES && <MiniMap position="top-right" className="arc-minimap" pannable zoomable ariaLabel="Overview" nodeStrokeWidth={0} />}
      <Controls position="bottom-right" showInteractive={false} />
      <Fitter laidOut={laidOut} fitKey={fitKey} selected={selected ?? (selectedEdge ? "edge" : null)} animate={animate} onSettled={onSettled} />
      <KeepBesidePanel selected={selected} animate={animate} drawingWidth={layout.width} />
      <CtrlWheelZoom />
    </ReactFlow>
  );
}

/** The Key's icon rows, in reading order, each with the kind name it stands for. */
const KEY_ICONS: { kind: string; label: string }[] = [
  { kind: "person", label: KIND_LABEL.person },
  { kind: "system", label: KIND_LABEL.system },
  { kind: "service", label: KIND_LABEL.service },
  { kind: "datastore", label: "Datastore" },
  { kind: "broker", label: "Broker" },
  { kind: "component", label: KIND_LABEL.component },
  { kind: "deployment", label: KIND_LABEL.deployment },
  { kind: "target", label: KIND_LABEL.target },
];

/** The icon rows for the kinds a View actually draws, so a C1 Key lists no datastore or Target. */
function iconsOn(kinds: string[]): { icon: IconName; label: string }[] {
  const drawn = new Set(kinds);
  return KEY_ICONS.filter((k) => drawn.has(k.kind)).map((k) => ({ icon: KIND_ICON[k.kind]!, label: k.label }));
}

/**
 * The map key: what every mark and icon on the canvas means, and the canvas's gestures.
 * It starts folded so it never covers the drawing; a visitor's own toggle is remembered.
 */
function Key({ lens, icons, scaled }: { lens: boolean; icons: { icon: IconName; label: string }[]; scaled: boolean }) {
  const [open, setOpen] = useState(() => readKeyOpen());
  return (
    <details
      className="arc-key"
      open={open}
      onToggle={(e) => {
        // The element also fires toggle when it first renders open; only a visitor's own toggle is remembered.
        const next = (e.currentTarget as HTMLDetailsElement).open;
        if (next === open) return;
        setOpen(next);
        writeKeyOpen(next);
      }}
    >
      <summary
        onClick={(e) => {
          // Remembered here, as the click lands: the toggle event comes a task later, and a reload can beat it.
          writeKeyOpen(!(e.currentTarget.parentElement as HTMLDetailsElement).open);
        }}
      >
        Key
      </summary>
      {icons.length > 0 && (
        <ul className="arc-key-icons" aria-label="Icons">
          {icons.map(({ icon, label }) => (
            <li key={icon} data-key-icon={icon}>
              <Icon name={icon} />
              {label}
            </li>
          ))}
        </ul>
      )}
      <ul>
        <li>
          <span className="arc-key-swatch arc-key-team" aria-hidden="true">
            <span>COR</span>
          </span>
          Left edge and code: owning Team
        </li>
        <li>
          <span className="arc-key-swatch arc-key-way-in" aria-hidden="true" />
          Arrow tile: goes a level down
        </li>
        <li>
          <span className="arc-key-swatch arc-key-external" aria-hidden="true" />
          Dashed: External
        </li>
        <li>
          <span className="arc-key-swatch arc-key-broker" aria-hidden="true" />
          Striped: broker
        </li>
        {scaled && (
          <li data-testid="key-scaled">
            <span className="arc-key-swatch arc-key-stacked" aria-hidden="true" />
            Stacked: scaled (×3 fixed, 2–10 autoscale)
          </li>
        )}
        {lens && (
          <>
            <li>
              <span className="arc-key-swatch arc-key-origin" aria-hidden="true" />
              Lens origin
            </li>
            <li>
              <span className="arc-key-swatch arc-key-up" aria-hidden="true" />
              Upstream
              <span className="arc-key-swatch arc-key-down" aria-hidden="true" />
              Downstream
            </li>
          </>
        )}
      </ul>
      <p className="arc-key-gestures">+ shows what is inside, here · the arrow tile (or a double-click) goes a level down · Shift-click picks for export · / finds</p>
    </details>
  );
}

/** Folded by default on every screen; afterwards it stays as the visitor left it. */
function readKeyOpen(): boolean {
  try {
    return window.localStorage.getItem("archidocs.key") === "open";
  } catch {
    return false;
  }
}

function writeKeyOpen(open: boolean) {
  try {
    window.localStorage.setItem("archidocs.key", open ? "open" : "closed");
  } catch {
    // The key simply starts folded again next time.
  }
}

/** The canvas width the Element panel leaves free, or the whole width on a canvas too narrow to spare it. */
function besidePanel(width: number, panel: number): number {
  return width - panel >= width / 2 ? width - panel : width;
}

/**
 * Fits the drawing to the screen when a new Layout arrives for a new fitKey, then reports it settled once any
 * transition has finished. A new Layout under the same fitKey (a new Bundle swapped in by `archidocs dev`) keeps
 * the camera where the reader left it.
 * The fit uses the whole canvas unless something is selected (the Element panel then takes the right edge), never
 * zooms past 1:1, and never below MIN_FIT_ZOOM: a View too big for that opens on its selected box, or else at its
 * start, and pans for the rest.
 */
function Fitter({ laidOut, fitKey, selected, animate, onSettled }: { laidOut: LaidOut; fitKey: string; selected: string | null; animate: boolean; onSettled: (laidOut: LaidOut) => void }) {
  const { setViewport } = useReactFlow();
  const width = useViewportStore((s) => s.width);
  const panel = usePanelWidth();
  const height = useViewportStore((s) => s.height);
  const first = useRef(true);
  const fitted = useRef<string>(undefined);
  const sized = width > 0 && height > 0;

  // A new fitKey refits; a resize or a new selection alone keeps the drawing where it is,
  // so the effect reads width, height and selected without watching them.
  const fit = useEffectEvent(() => {
    const { layout } = laidOut;
    // Same place, new Bundle: the camera stays where the reader left it.
    const refit = fitted.current !== fitKey;
    fitted.current = fitKey;
    let duration = 0;
    if (refit) {
      const room = selected === null ? width : besidePanel(width, panel);
      const fit = Math.min(1, (room - 2 * FIT_PAD) / Math.max(layout.width, 1), (height - 2 * FIT_PAD) / Math.max(layout.height, 1));
      const zoom = Math.max(MIN_FIT_ZOOM, fit);
      // Centred when the whole drawing fits; otherwise on the selected box, or else from the drawing's top-left corner,
      // where a View starts reading. The drawing's edges never come in past the padding.
      const box = selected === null ? undefined : layout.nodes.find((n) => n.id === selected);
      const along = (span: number, size: number, at: number | undefined, boxSize: number) => {
        if (size * zoom <= span - 2 * FIT_PAD) return (span - size * zoom) / 2;
        if (at === undefined) return FIT_PAD;
        return Math.min(FIT_PAD, Math.max(span - FIT_PAD - size * zoom, span / 2 - (at + boxSize / 2) * zoom));
      };
      const x = along(room, layout.width, box?.x, box?.width ?? 0);
      const y = along(height, layout.height, box?.y, box?.height ?? 0);
      duration = animate && !first.current ? DURATION : 0;
      first.current = false;
      void setViewport({ x, y, zoom }, { duration });
    }
    // React Flow draws an edge only once both its nodes are measured, so wait for every edge too.
    let frame = 0;
    const whenDrawn = () => {
      if (document.querySelectorAll("path[data-edge-from]").length >= layout.edges.length) onSettled(laidOut);
      else frame = window.requestAnimationFrame(whenDrawn);
    };
    const timer = window.setTimeout(whenDrawn, duration + (animate ? DURATION : 0) + 20);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
    };
  });
  useEffect(() => {
    if (sized) return fit();
  }, [laidOut, fitKey, sized]);
  return null;
}

/**
 * When a selection opens the Element panel over the drawing, pans just enough to bring the whole drawing out
 * beside it when there is room for that, so the panel covers no box; otherwise the selected box alone.
 */
function KeepBesidePanel({ selected, animate, drawingWidth }: { selected: string | null; animate: boolean; drawingWidth: number }) {
  const { getInternalNode, getViewport, setViewport } = useReactFlow();
  const width = useViewportStore((s) => s.width);
  const panel = usePanelWidth();
  // Only a new selection pans; the canvas size is read, not watched.
  const pan = useEffectEvent(() => {
    if (selected === null || width === 0) return;
    // Wait out a double-click first: panning between its two clicks would move the box from under the second one.
    const timer = window.setTimeout(() => {
      const node = getInternalNode(selected);
      if (!node) return;
      const { x, y, zoom } = getViewport();
      const left = node.internals.positionAbsolute.x * zoom + x;
      const right = left + (node.measured.width ?? node.width ?? 0) * zoom;
      const edge = besidePanel(width, panel) - FIT_PAD;
      // The whole drawing, when moving it clear of the panel keeps its own left edge on the canvas.
      const over = x + drawingWidth * zoom - edge;
      if (over > 0 && x - over >= FIT_PAD / 2) return void setViewport({ x: x - over, y, zoom }, { duration: animate ? DURATION : 0 });
      if (right <= edge) return;
      // Move left by the overlap, but never push the box's own left edge off the canvas.
      const shift = Math.min(right - edge, Math.max(0, left - FIT_PAD));
      if (shift > 0) void setViewport({ x: x - shift, y, zoom }, { duration: animate ? DURATION : 0 });
    }, DOUBLE_CLICK_WAIT);
    return () => window.clearTimeout(timer);
  });
  useEffect(() => pan(), [selected]);
  return null;
}

const Box = memo(function Box({ data, selected }: NodeProps<Node<BoxData>>) {
  const { node, type, sublabel, team, container, targetStep, twoLine, toggle, onToggle, wayIn, onOpenView, mark: lensMark, ring, picked, change, hover } = data;
  // A hovered edge's ends light, and everything else fades, over a Lens's marks.
  const mark = hover ? undefined : lensMark;
  const stop = (e: MouseEvent) => e.stopPropagation();
  const toggleButton = toggle && (
    <button
      type="button"
      className="arc-toggle nodrag nopan"
      aria-label={`${toggle === "expand" ? "Expand" : "Collapse"} ${node.name}`}
      title={toggle === "expand" ? `Show what is inside ${node.name}, here` : `Close ${node.name}`}
      onClick={(e) => {
        stop(e);
        onToggle(node.id, toggle === "expand");
      }}
      onDoubleClick={stop}
    >
      <Icon name={toggle === "expand" ? "plus" : "minus"} />
    </button>
  );
  // The way in: a reversed arrow tile, so going down a level never depends on knowing the double-click.
  const wayInButton = wayIn && (
    <button
      type="button"
      className="arc-way-in nodrag nopan"
      aria-label={wayIn === "landscape" ? `Open ${node.name} on the C2 Landscape` : `Open ${node.name}'s View`}
      title={wayIn === "landscape" ? `Open the C2 Landscape at ${node.name}` : `Open ${node.name}'s own View`}
      onClick={(e) => {
        stop(e);
        onOpenView(node.id);
      }}
      onDoubleClick={stop}
    >
      <Icon name="arrow" />
    </button>
  );
  const classes = [
    "arc-box",
    `arc-${node.kind}`,
    type ? `arc-t-${type}` : "",
    container ? "arc-container" : "",
    targetStep ? `arc-target-step-${targetStep}` : "",
    twoLine ? "arc-two-line" : "",
    node.external ? "arc-external" : "",
    selected ? "arc-selected" : "",
    mark ? (mark.hit ? "arc-hit" : "arc-dim") : "",
    mark?.hit && ring ? "arc-ringed" : "",
    mark?.hit && mark.side && !(container && !node.collapsed) ? `arc-side-${mark.side}` : "",
    picked ? "arc-picked" : "",
    change ? `arc-${change}` : "",
    hover ? "arc-hover-end" : "",
  ];
  // A scaled Deployment: two framed copies behind the box, and its count chip beside the Team code.
  const chip = node.instances === undefined ? undefined : instancesChip(node.instances);
  const faint = (mark !== undefined && !mark.hit) || change === "unchanged" || change === "removed";
  return (
    <>
      {chip !== undefined && <div className={["arc-stack", faint ? "arc-stack-faint" : ""].filter(Boolean).join(" ")} data-testid="stack" aria-hidden="true" />}
      <div
        className={classes.filter(Boolean).join(" ")}
        style={team ? ({ "--team": team.color } as CSSProperties) : undefined}
        data-node={node.id}
        data-parent={node.parent ?? ""}
        data-hit={mark ? String(mark.hit) : undefined}
        data-distance={mark?.distance}
        data-picked={picked ? "true" : undefined}
        data-change={change}
        data-hover={hover}
        aria-selected={selected ? "true" : "false"}
        title={change && change !== "unchanged" ? `${node.name}: ${change === "changed" && node.collapsed ? "changed, or something inside changed" : change}` : mark?.hit && node.collapsed ? `${node.name}: something inside is hit` : node.name}
      >
        <Handle type="target" position={Position.Left} isConnectable={false} className="arc-handle" />
        <Handle type="source" position={Position.Right} isConnectable={false} className="arc-handle" />
        {/* As the Variant D prototype draws it: [+] glyph Name TEAM on one row, the sub-label under it. */}
        <div className="arc-box-head">
          {toggleButton}
          <Icon name={KIND_ICON[type ?? node.kind]!} className="arc-kind-glyph" />
          <span className="arc-name" data-testid="name">
            {node.name}
          </span>
          {/* An open box's sub-label sits in its head row, after the name, and gives way to it when space runs out. */}
          {container && (
            <span className="arc-sublabel arc-csub" data-testid="sublabel" title={sublabel}>
              {sublabel}
            </span>
          )}
          {chip !== undefined && (
            <span className="arc-instances" data-testid="instances" title={typeof node.instances === "number" ? `${node.instances} instances` : `Autoscales from ${chip.replace("–", " to ")} instances`}>
              {chip}
            </span>
          )}
          {team && (
            <span className="arc-team" data-testid="team" title={`Owner: ${team.code}`}>
              {team.code}
            </span>
          )}
          {container && wayInButton}
        </div>
        {!container && (
          <div className="arc-box-foot">
            <div className="arc-sublabel" data-testid="sublabel" title={sublabel}>
              {sublabel}
            </div>
            {wayInButton}
          </div>
        )}
        {mark?.distance !== undefined && !(container && !node.collapsed) && (
          <span className={`arc-badge arc-badge-${mark.side ?? "distance"}`}>
            {mark.side && <Icon name={SIDE_ICON[mark.side]} className="arc-badge-icon" />}
            {mark.side && mark.side !== "origin" && `${SIDE_LABEL[mark.side]} `}
            {mark.side === "origin" && SIDE_LABEL.origin}
            <span className={mark.side === "origin" ? "arc-visually-hidden" : undefined} data-testid="distance" aria-label={`distance ${mark.distance}`}>
              {mark.distance}
            </span>
          </span>
        )}
        {change === "added" && (
          <span className="arc-added-mark" data-testid="added" aria-label="added">
            +
          </span>
        )}
        {change === "changed" && <span className="arc-changed-mark" data-testid="changed" aria-label="changed" />}
      </div>
    </>
  );
});

function Route({ data, markerEnd, markerStart }: EdgeProps<Edge<RouteData>>) {
  const d = data!.points.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join(" ");
  const { faded, picked, lit, hovered, change, from, to, tooltip, pair, route } = data!;
  // While a Lens is on it decides which edges stand out; selection fades edges only without one. A picked edge always stands out.
  const classes = ["arc-edge", !picked && (lit === undefined ? faded : !lit) ? "arc-faded" : "", lit ? "arc-lit" : "", hovered ? "arc-hovered" : "", picked ? "arc-edge-picked" : "", change ? `arc-${change}` : "", route ? "arc-route" : ""];
  const path = (
    <path
      className={classes.filter(Boolean).join(" ")}
      d={d}
      markerEnd={markerEnd}
      markerStart={markerStart}
      fill="none"
      data-edge-from={data!.from}
      data-edge-to={data!.to}
      data-lit={lit === undefined ? undefined : String(lit)}
      data-change={change}
    />
  );
  // A wide, unseen stroke over the line, so a 1.5px edge is easy to hover.
  const hit = (
    <>
      <FlowDash points={data!.points} both={pair !== undefined} relay={data!.relay} />
      <path className="arc-edge-hit" d={d} data-edge-hit={`${from}>${to}`}>
        <title>{tooltip}</title>
      </path>
    </>
  );
  if (pair)
    return (
      <>
        {path}
        {hit}
        <TwoWayMark points={data!.points} pair={pair} />
      </>
    );
  if (change !== "added" && change !== "changed")
    return (
      <>
        {path}
        {hit}
      </>
    );
  const mid = midpoint(data!.points);
  return (
    <>
      {path}
      {hit}
      {change === "added" ? (
        <text className="arc-edge-added" x={mid.x} y={mid.y} dy="0.35em" textAnchor="middle" aria-hidden="true">
          +
        </text>
      ) : (
        <circle className="arc-edge-changed" cx={mid.x} cy={mid.y} r={4} aria-hidden="true" />
      )}
    </>
  );
}

/** PROTOTYPE (#392): a combined edge's label at its midpoint (`?label=`), between the heads of `?marker=mid`. */
function TwoWayMark({ points, pair }: { points: { x: number; y: number }[]; pair: NonNullable<RouteData["pair"]> }) {
  const mid = midpoint(points);
  const [a, b] = midSegment(points);
  const along = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const [start, end] = [points[0]!, points.at(-1)!];
  const [fore, aft] = along ? (end.x >= start.x ? ["→", "←"] : ["←", "→"]) : end.y >= start.y ? ["↓", "↑"] : ["↑", "↓"];
  const count = pair.forth.length + pair.back.length;
  const said = (rs: readonly BundleRelationship[]) => {
    const first = rs[0]?.description ?? `${rs.length} relationships`;
    const cut = first.length > 34 ? `${first.slice(0, 33)}…` : first;
    return rs.length > 1 ? `${cut} +${rs.length - 1}` : cut;
  };
  const lines = LABEL === "stack" ? [`${fore} ${said(pair.forth)}`, `${aft} ${said(pair.back)}`] : LABEL === "words" ? [`${count} relationships`] : LABEL === "count" ? [String(count)] : [];
  // Rough text extent at 11px, so the marker's heads sit clear of the label.
  const w = Math.max(0, ...lines.map((l) => l.length * 6.2)) + (LABEL === "count" ? 12 : 10);
  const h = lines.length * 14 + 4;
  const gap = lines.length === 0 ? 0 : (along ? w : h) / 2 + 2;
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return (
    <g className="arc-two-way-mark" aria-hidden="true">
      {MARKER === "mid" && <path transform={`translate(${round(mid.x)} ${round(mid.y)}) rotate(${round(angle)})`} d={`M${gap + 12} 0 L${gap + 2} -5 L${gap + 2} 5Z M${-gap - 12} 0 L${-gap - 2} -5 L${-gap - 2} 5Z`} />}
      {lines.length > 0 && <rect className={`arc-two-way-${LABEL}`} x={mid.x - w / 2} y={mid.y - h / 2} width={w} height={h} rx={LABEL === "count" ? h / 2 : 0} />}
      {lines.map((l, i) => (
        <text key={l} x={mid.x} y={mid.y + (i - (lines.length - 1) / 2) * 14} dy="0.35em" textAnchor="middle">
          {l}
        </text>
      ))}
    </g>
  );
}

/** The segment a polyline's midpoint falls on. */
function midSegment(points: { x: number; y: number }[]): [{ x: number; y: number }, { x: number; y: number }] {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]! && lengths[i]! > 0) return [points[i]!, points[i + 1]!];
    left -= lengths[i]!;
  }
  return [points[0]!, points.at(-1)!];
}

/** An edge's tooltip: what each of its Relationships says and runs on, else just which two boxes it joins. */
function edgeTooltip(from: string, to: string, relationships: readonly BundleRelationship[]): string {
  const lines = relationships.map((r) => [r.description, r.technology && `[${r.technology}]`].filter(Boolean).join(" ")).filter(Boolean);
  return [`${from} → ${to}`, ...lines].join("\n");
}

/** The point halfway along a polyline. */
function midpoint(points: { x: number; y: number }[]): { x: number; y: number } {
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

const round = (n: number) => Math.round(n * 100) / 100;
const nodeTypes = { box: Box };
const edgeTypes = { route: Route };
