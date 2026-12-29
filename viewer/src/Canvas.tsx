import {
  Controls,
  Handle,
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
import { Fragment, memo, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type SVGProps } from "react";
import { shortText } from "../../src/core/short-text.ts";
import { edgeId, type DrawnEnds, type EdgeKind, type CompareMark, type ImpactSide, type NodeMark, type ResolvedView, type ViewEdge, type ViewNode } from "../../src/core/views/index.ts";
import { SERVICE_TYPES, type BundleRelationship } from "../../src/schema/bundle.ts";
import { KIND_NAMES, structuralDrawing, typeLabel, type DrawnBox, type KeyRow } from "../../src/render/structural.ts";
import type { TeamStyle } from "../../src/render/teams.ts";
import type { LaidOut } from "./layout.ts";
import { LABEL_DETAIL, LABEL_PAD, LABEL_TITLE, labelHolders, markPoint, namesTwoLines, type LabelBox } from "../../src/render/layout.ts";
import { isEnvironmentLevel } from "../../src/schema/workspace.ts";
import { targetStep } from "../../src/render/tokens.ts";
import { describe } from "../../src/render/text.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { useMediaQuery, useReducedMotion } from "./motion.ts";
import { PHONE, usePanelWidth } from "./panel-width.tsx";
import type { Workspace } from "./workspace.ts";
import type { EdgeRef } from "../../src/place/index.ts";
import { KeyFrame } from "./KeyFrame.tsx";
import { useMaxFitZoom, usePresent } from "./present.ts";
import { focusDim } from "./focus.ts";
import { CtrlWheelZoom } from "./wheel.tsx";

/** Each kind's pictogram, and a Service's type when it isn't a plain app. */
const KIND_ICON: Record<string, IconName> = { person: "person", system: "system", service: "service", component: "component", deployment: "deployment", target: "target", web: "web", mobile: "mobile", datastore: "datastore", cache: "cache", storage: "storage", search: "search", broker: "broker" };

/** Above this many boxes the overview map earns its corner; below it the whole View already fits on screen. */
const MINIMAP_MIN_NODES = 40;

/** An impact badge's sign and words: the origin, or the side and distance from it. */
const SIDE_LABEL: Record<ImpactSide, string> = { origin: "origin", upstream: "upstream", downstream: "downstream" };
const SIDE_ICON: Record<ImpactSide, IconName> = { origin: "origin", upstream: "up", downstream: "down" };

/** Animated transitions run up to this many nodes, and never with `prefers-reduced-motion`. */
export const ANIMATE_MAX_NODES = 100;
const DURATION = 300;
/** Below this zoom, kind words, descriptions, technologies, Team codes and edge labels hide: a card name is then under 7.2px on screen. */
export const DETAIL_ZOOM = 0.45;
/**
 * A fit never shrinks the drawing below this; a bigger View opens at its start, readable, and pans for the rest. At 0.5 a
 * card's 16px name shows at 8px, the least that still reads, and it stays above DETAIL_ZOOM, so a fitted View always shows
 * its kind words, descriptions and technologies.
 */
export const MIN_FIT_ZOOM = 0.5;
/** The space kept between the drawing and the canvas edges, or the Panel. */
const FIT_PAD = 32;
/** How long a selection waits before panning, so a double-click's second click still lands on the same box. */
const DOUBLE_CLICK_WAIT = 400;

export interface CanvasProps {
  workspace: Workspace;
  laidOut: LaidOut;
  selected: string | null;
  /** The selected edge, shown in the Panel. */
  selectedEdge: Required<EdgeRef> | null;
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
  type: DrawnBox["type"];
  /** The kind word: "System", "External System", "Datastore". */
  kind: string;
  sublabel: string;
  /** The description, wrapped and cut as the export draws it. No description uses WebKit's line clamp, a suspect in an iOS Safari crash (#477). */
  description: string[];
  /** The whole description, as a tooltip, when its lines cut it. */
  fullDescription: string | undefined;
  team: TeamStyle | undefined;
  /** The Owner label, when the Workspace shows them. */
  tile: TeamStyle | undefined;
  /** A scaled Deployment's count chip; set, the box draws its stack. */
  chip: string | undefined;
  container: boolean;
  /** A Deployment Target's Target Depth ground: 1 for an outermost Target, one step more per Target it nests in, capped. */
  targetStep: number | undefined;
  /** The name is too long for the widest box: it takes two lines and the description one. */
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
  /** The edge is the one shown in the Panel. */
  picked: boolean;
  /** Set while a Lens is on: whether it lights this edge. */
  lit: boolean | undefined;
  hovered?: true;
  change: CompareMark | undefined;
  from: string;
  to: string;
  kind: EdgeKind;
  /** The ends the arrow runs between. */
  drawn: DrawnEnds;
  /** What the edge carries, one Relationship a line: its tooltip. */
  tooltip: string;
  /** What the edge says, on its line, as the Layout placed it. */
  labelBox: LabelBox | undefined;
  /** What the label's patch paints, bottom to top, so it shows what the open boxes around it show: a class per box. */
  patch: string[];
  /** A Network Connection has no direction, so no head. */
  head: boolean;
  /** A bidirectional edge has a head at both ends. */
  tail: boolean;
}

/** How long the pointer rests on an edge before it lights, and is off it before it goes out, in ms: a pointer crossing the diagram flashes nothing. */
const HOVER_IN = 100;
const HOVER_OUT = 150;

/** Focus's mark: stepped back like a box a Lens leaves out, with no ring or badge. */
const FOCUS_DIM: NodeMark = { hit: false };

export function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}

function Flow({ workspace, laidOut, selected, selectedEdge, open, fitKey, lensed, picks, ring, onSelect, onSelectEdge, onPick, onToggle, onOpenView, onSettled }: CanvasProps) {
  const { view, layout } = laidOut;
  const { presenting } = usePresent();
  const reducedMotion = useReducedMotion();
  const animate = !reducedMotion && view.nodes.length <= ANIMATE_MAX_NODES;
  const zoomedOut = useViewportStore((s) => s.transform[2] < DETAIL_ZOOM);

  // A Lens or a Compare alone decides what is stepped back: an unchanged box already has the dimmed look.
  const focusing = presenting && !lensed && !view.nodes.some((n) => n.change);
  const dim = useMemo(() => (focusing ? focusDim(view.nodes, layout.edges, selected, selectedEdge) : undefined), [focusing, view, layout, selected, selectedEdge]);
  const marks = useMemo(() => (lensed ? new Map(lensed.nodes.map((n) => [n.id, n.mark])) : new Map([...(dim ?? [])].map((id) => [id, FOCUS_DIM]))), [lensed, dim]);
  const litEdges = useMemo(() => (lensed ? new Map(lensed.edges.map((e) => [edgeId(e), e.lit === true])) : undefined), [lensed]);

  // The hovered edge, while it is still on screen: it lights over any Lens or selection, which return when it is left.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hovered = useMemo(() => layout.edges.find((e) => edgeId(e) === hoveredId), [layout, hoveredId]);
  // Read from what the pointer is over, not each edge's enter and leave, so a missed mouseleave can't keep an edge lit.
  useEffect(() => {
    let aimed: string | null = null;
    let timer: number | undefined;
    const aim = (id: string | null) => {
      if (id === aimed) return;
      aimed = id;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setHoveredId(id), id === null ? HOVER_OUT : HOVER_IN);
    };
    const over = (event: Event) => aim((event.target as Element).closest?.(".react-flow__edge")?.getAttribute("data-id") ?? null);
    const out = () => aim(null);
    document.addEventListener("mouseover", over);
    document.documentElement.addEventListener("mouseleave", out);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mouseover", over);
      document.documentElement.removeEventListener("mouseleave", out);
    };
  }, []);

  // Stacking, bottom to top: open boxes by depth, then every edge, the hovered one last, then the boxes with nothing open inside them.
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

  const drawing = useMemo(() => structuralDrawing(view, workspace.bundle), [view, workspace]);
  // The Lens's own View lends only its Lens, for the Key; the boxes stay this Layout's, so a Lens change rebuilds none.
  const keyRows = useMemo(() => (lensed ? structuralDrawing({ ...view, lens: lensed.lens }, workspace.bundle).key : drawing.key), [view, lensed, workspace, drawing]);

  const boxes = useMemo<Node<BoxData>[]>(() => {
    return layout.nodes.map((box) => {
      const { node, container, kind, sublabel, description, type, team, tile, chip, targetDepth } = drawing.boxes.get(box.id)!;
      const element = workspace.byId.get(node.element ?? box.id);
      const canOpen = view.kind !== "c1" && !isEnvironmentLevel(view.kind) && node.collapsed && (node.kind === "system" || node.kind === "service");
      const wayIn = element && workspace.wayIn(element.id);
      const toggle = canOpen ? "expand" : open.includes(box.id) ? "collapse" : null;
      const wayInTo = wayIn === undefined || wayIn === view.id ? null : view.id === "c1" && element?.kind === "system" ? "landscape" : "own";
      const twoLine = !container && namesTwoLines(node);
      const lines = container ? [] : descLines(node.kind === "person", twoLine, chip !== undefined || toggle !== null || wayInTo !== null, description, box.width);
      return {
        id: box.id,
        type: "box",
        position: { x: box.x, y: box.y },
        width: box.width,
        height: box.height,
        style: { width: box.width, height: box.height },
        // A rebuilt node without `measured` loses its handle bounds, and React Flow hides its edges until it measures it again.
        measured: { width: box.width, height: box.height },
        zIndex: container ? depth.get(box.id)! : edgeZ + 2,
        draggable: false,
        connectable: false,
        data: {
          node,
          type,
          kind,
          sublabel,
          description: lines,
          fullDescription: lines.at(-1)?.endsWith("…") ? description : undefined,
          team,
          tile,
          chip,
          container,
          targetStep: targetDepth === undefined ? undefined : targetStep(targetDepth),
          twoLine,
          toggle,
          onToggle,
          wayIn: wayInTo,
          onOpenView,
          change: node.change,
        },
      };
    });
  }, [view, layout, workspace, drawing, open, onToggle, onOpenView, depth, edgeZ]);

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

  const tooltips = useMemo(() => {
    const names = new Map(view.nodes.map((n) => [n.id, n.name]));
    return layout.edges.map((e) => {
      const { ends } = drawing.edges.get(edgeId(e))!;
      return edgeTooltip(names.get(ends.from) ?? ends.from, names.get(ends.to) ?? ends.to, e.relationships, e.connection);
    });
  }, [view, layout, drawing]);
  const pickedEdge = selectedEdge ? edgeId(selectedEdge) : null;
  const drawn = useMemo<Edge<RouteData>[]>(
    () =>
      layout.edges.map((e, i): Edge<RouteData> => {
        const id = edgeId(e);
        const { kind, ends, head, tail } = drawing.edges.get(id)!;
        return {
          id,
          source: e.from,
          target: e.to,
          type: "route",
          selectable: false,
          zIndex: edgeZ,
          data: {
            points: e.points,
            faded: pickedEdge !== null ? id !== pickedEdge : selected !== null && e.from !== selected && e.to !== selected,
            picked: id === pickedEdge,
            lit: litEdges?.get(id),
            change: e.change,
            from: e.from,
            to: e.to,
            kind,
            drawn: ends,
            tooltip: tooltips[i]!,
            labelBox: e.labelBox,
            patch: e.labelBox ? labelHolders(layout.nodes, e.labelBox).flatMap((id) => patchOf(drawing.boxes.get(id)!, marks.get(id)) ?? []) : [],
            head,
            tail,
          },
        };
      }),
    [layout, drawing, selected, pickedEdge, litEdges, marks, tooltips, edgeZ],
  );
  // The hovered edge draws over the others by z-index, never by its place in the list: that would move its DOM node, and a
  // node moved between a press and its release gets no click.
  const edges = useMemo(() => drawn.map((e) => (e.id === hoveredId ? { ...e, zIndex: edgeZ + 1, data: { ...e.data!, hovered: true as const } } : e)), [drawn, hoveredId, edgeZ]);

  const selectEdge = (edge: Edge<RouteData>) => onSelectEdge({ from: edge.source, to: edge.target, kind: edge.data!.kind });
  // React Flow makes boxes and edges focusable, but its own Enter and Space work only when it holds the selection.
  // A box's buttons keep their keys: there the target is the button.
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key !== "Enter" && e.key !== " ") || e.altKey || e.ctrlKey || e.metaKey) return;
    const focused = e.target as Element;
    const id = focused.getAttribute("data-id");
    const node = focused.matches(".react-flow__node") && nodes.find((n) => n.id === id);
    const edge = focused.matches(".react-flow__edge") && edges.find((x) => x.id === id);
    if (!node && !edge) return;
    e.preventDefault();
    if (e.repeat) return;
    if (edge) selectEdge(edge);
    else if (node) (e.shiftKey ? onPick : onSelect)(node.id);
  };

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
      onEdgeClick={(_, edge) => selectEdge(edge)}
      onKeyDown={onKeyDown}
      onPaneClick={() => onSelect(null)}
    >
      <Panel position="bottom-left" className="arc-key-panel">
        <Key rows={keyRows} icons={keyIcons} />
      </Panel>
      {view.nodes.length > MINIMAP_MIN_NODES && <MiniMap position="top-right" className="arc-minimap" pannable zoomable ariaLabel="Overview" nodeStrokeWidth={0} />}
      <Controls position="bottom-right" showInteractive={false} />
      <Fitter laidOut={laidOut} fitKey={fitKey} selected={selected ?? (selectedEdge ? "edge" : null)} animate={animate} onSettled={onSettled} />
      <KeepBesidePanel selected={presenting ? null : selected} animate={animate} drawingWidth={layout.width} />
      <CtrlWheelZoom />
    </ReactFlow>
  );
}

/** The Key's icon rows, in reading order, each with the kind name it stands for. */
const KEY_ICONS: { kind: string; label: string }[] = [
  { kind: "person", label: KIND_NAMES.person },
  { kind: "system", label: KIND_NAMES.system },
  { kind: "service", label: KIND_NAMES.service },
  ...SERVICE_TYPES.filter((t) => t !== "app").map((t) => ({ kind: t, label: typeLabel(t) })),
  { kind: "component", label: KIND_NAMES.component },
  { kind: "deployment", label: KIND_NAMES.deployment },
  { kind: "target", label: KIND_NAMES.target },
];

/** The icon rows for the kinds a View actually draws, so a C1 Key lists no datastore or Target. */
function iconsOn(kinds: string[]): { icon: IconName; label: string }[] {
  const drawn = new Set(kinds);
  return KEY_ICONS.filter((k) => drawn.has(k.kind)).map((k) => ({ icon: KIND_ICON[k.kind]!, label: k.label }));
}

/** Each Key row's swatch class; a Lens's own row has none. */
const SWATCH: Record<KeyRow["row"], string | undefined> = {
  team: "arc-key-team",
  external: "arc-key-external",
  broker: "arc-key-broker",
  call: "arc-key-call",
  event: "arc-key-event",
  bidirectional: "arc-key-bidirectional",
  scaled: "arc-key-stacked",
  origin: "arc-key-origin",
  upstream: "arc-key-up",
  downstream: "arc-key-down",
  lens: undefined,
};

/**
 * The map key: what every mark and icon on the canvas means, and the canvas's gestures.
 * It starts folded so it never covers the drawing; a visitor's own toggle is remembered.
 */
function Key({ rows, icons }: { rows: KeyRow[]; icons: { icon: IconName; label: string }[] }) {
  return (
    <KeyFrame>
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
        {rows.map((r) => (
          <Fragment key={r.row}>
            {r.row === "external" && (
              <li>
                <span className="arc-key-swatch arc-key-way-in" aria-hidden="true" />
                Arrow tile: goes a level down
              </li>
            )}
            <li data-testid={`key-${r.row}`}>
              {SWATCH[r.row] && (
                <span className={`arc-key-swatch ${SWATCH[r.row]}`} aria-hidden="true">
                  {r.row === "team" && <span>COR</span>}
                </span>
              )}
              {r.label}
            </li>
          </Fragment>
        ))}
      </ul>
      <p className="arc-key-gestures">+ shows what is inside, here · the arrow tile (or a double-click) goes a level down · Shift-click picks for export · / finds</p>
    </KeyFrame>
  );
}

/** The canvas width the Panel leaves free, or the whole width on a canvas too narrow to spare it. */
function besidePanel(width: number, panel: number): number {
  return width - panel >= width / 2 ? width - panel : width;
}

/**
 * Fits the drawing to the screen when a new Layout arrives for a new fitKey, then reports it settled once any
 * transition has finished. A new Layout under the same fitKey (a new Bundle swapped in by `archidocs dev`) keeps
 * the camera where the reader left it.
 * The fit uses the whole canvas unless something is selected (the Panel then takes the right edge), never
 * zooms past 1:1, and never below MIN_FIT_ZOOM, where card names are still about 8px on screen: a View too big for
 * that opens on its selected box, or else at its start, and pans for the rest.
 */
function Fitter({ laidOut, fitKey, selected, animate, onSettled }: { laidOut: LaidOut; fitKey: string; selected: string | null; animate: boolean; onSettled: (laidOut: LaidOut) => void }) {
  const { setViewport } = useReactFlow();
  const width = useViewportStore((s) => s.width);
  const panel = usePanelWidth();
  const storeHeight = useViewportStore((s) => s.height);
  const { presenting } = usePresent();
  const maxZoom = useMaxFitZoom();
  const first = useRef(true);
  const fitted = useRef<string>(undefined);
  const sized = width > 0 && storeHeight > 0;

  // A new fitKey refits; a resize or a new selection alone keeps the drawing where it is,
  // so the effect reads width, height and selected without watching them.
  const fit = useEffectEvent(() => {
    const { layout } = laidOut;
    // Same place, new Bundle: the camera stays where the reader left it.
    const refit = fitted.current !== fitKey;
    fitted.current = fitKey;
    let duration = 0;
    if (refit) {
      // Measured now, not from the store: a Tour's board or the chrome presenting hides changes the canvas in the same render that changes fitKey.
      const canvas = document.querySelector<HTMLElement>("[data-canvas]");
      const height = canvas?.clientHeight || storeHeight;
      const across = canvas?.clientWidth || width;
      // The Panel stays hidden while presenting, so nothing takes the canvas's right edge.
      const room = selected === null || presenting ? across : besidePanel(across, panel);
      const fit = Math.min(maxZoom, (room - 2 * FIT_PAD) / Math.max(layout.width, 1), (height - 2 * FIT_PAD) / Math.max(layout.height, 1));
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
 * When a selection opens the Panel over the drawing, pans just enough to bring the whole drawing out
 * beside it when there is room for that, so the Panel covers no box; otherwise the selected box alone.
 * On a phone the Panel is a sheet over the lower half, so the box moves up instead.
 */
function KeepBesidePanel({ selected, animate, drawingWidth }: { selected: string | null; animate: boolean; drawingWidth: number }) {
  const { getInternalNode, getViewport, setViewport } = useReactFlow();
  const width = useViewportStore((s) => s.width);
  const height = useViewportStore((s) => s.height);
  const panel = usePanelWidth();
  const phone = useMediaQuery(PHONE);
  // Only a new selection pans; the canvas size is read, not watched.
  const pan = useEffectEvent(() => {
    if (selected === null || width === 0) return;
    // Wait out a double-click first: panning between its two clicks would move the box from under the second one.
    const timer = window.setTimeout(() => {
      const node = getInternalNode(selected);
      if (!node) return;
      const { x, y, zoom } = getViewport();
      if (phone) {
        // The sheet covers the canvas's lower half: move up by the overlap, but never push the box's top off the canvas.
        const top = node.internals.positionAbsolute.y * zoom + y;
        const bottom = top + (node.measured.height ?? node.height ?? 0) * zoom;
        const shift = Math.min(bottom - (height / 2 - FIT_PAD), Math.max(0, top - FIT_PAD));
        if (shift > 0) void setViewport({ x, y: y - shift, zoom }, { duration: animate ? DURATION : 0 });
        return;
      }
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

/** A card's description lines: two, or one under a two-line name; a Person's three at the base, one fewer under a two-line name or beside a count, toggle or way-in. */
function descLines(person: boolean, twoLine: boolean, footItem: boolean, description: string, width: number): string[] {
  const max = person ? (twoLine ? 2 : 3) - (footItem ? 1 : 0) : twoLine ? 1 : 2;
  // 2px spare, for a browser that draws the face a little wider than the embedded metrics.
  return describe(description, max, width - 2 * (person ? 15 : 14) - 2);
}

const Box = memo(function Box({ data, selected }: NodeProps<Node<BoxData>>) {
  const { node, type, kind, sublabel, description, fullDescription, team, tile, chip, container, targetStep, twoLine, toggle, onToggle, wayIn, onOpenView, mark: lensMark, ring, picked, change, hover } = data;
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
  const headLabel = [kind, sublabel].filter(Boolean).join(" · ");
  const instances = chip !== undefined && (
    <span className="arc-instances" data-testid="instances" title={typeof node.instances === "number" ? `${node.instances} instances` : `Autoscales from ${chip.replace("–", " to ")} instances`}>
      {chip}
    </span>
  );
  const teamTile = tile && (
    <span className="arc-team" data-testid="team" title={`Owner: ${tile.code}`}>
      {tile.code}
    </span>
  );
  const classes = [
    "arc-box",
    "arc-card",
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
  const faint = (mark !== undefined && !mark.hit) || change === "unchanged" || change === "removed";
  return (
    <>
      {/* A scaled Deployment: two framed copies behind the box, and its count chip beside the Team code. */}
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
        {container ? (
          <div className="arc-box-head">
            {toggleButton}
            <Icon name={KIND_ICON[type ?? node.kind]!} className="arc-kind-glyph" />
            <span className="arc-name" data-testid="name">
              {node.name}
            </span>
            {/* An open box's kind sits in its head row, after the name, and gives way to it when space runs out. */}
            <span className="arc-sublabel arc-csub" data-testid="sublabel" title={headLabel}>
              {headLabel}
            </span>
            {chip !== undefined && instances}
            {teamTile}
            {wayInButton}
          </div>
        ) : (
          <>
            {/* A card: kind glyph and word with the Team tile, the name, the description, then a foot band with the technology, the scaled count, the toggle and the way in. */}
            <div className="arc-box-top">
              <Icon name={KIND_ICON[type ?? node.kind]!} className="arc-kind-glyph" />
              <span className="arc-kind-word" data-testid="kind">
                {kind}
              </span>
              {teamTile}
            </div>
            <span className="arc-name" data-testid="name">
              {node.name}
            </span>
            <p className="arc-desc" data-testid="description" title={fullDescription}>
              {/* A space between lines, so the text reads as one sentence. */}
              {description.map((line, i) => (
                <Fragment key={i}>
                  {i > 0 && " "}
                  <span>{line}</span>
                </Fragment>
              ))}
            </p>
            <div className="arc-box-foot">
              <div className="arc-sublabel" data-testid="sublabel" title={sublabel}>
                {sublabel}
              </div>
              {chip !== undefined && instances}
              {toggleButton}
              {wayInButton}
            </div>
          </>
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

function Route({ data }: EdgeProps<Edge<RouteData>>) {
  const d = data!.points.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join(" ");
  const { faded, picked, lit, hovered, change, tooltip, kind } = data!;
  // While a Lens is on it decides which edges stand out; selection fades edges only without one. A picked edge always stands out.
  const dim = !picked && (lit === undefined ? faded : !lit);
  const classes = ["arc-edge", kind === "event" ? "arc-edge-event" : "", dim ? "arc-faded" : "", lit ? "arc-lit" : "", hovered ? "arc-hovered" : "", picked ? "arc-edge-picked" : "", change ? `arc-${change}` : ""];
  const path = (
    <EdgeLine
      className={classes.filter(Boolean).join(" ")}
      head={data!.head}
      tail={data!.tail}
      d={d}
      data-edge-from={data!.from}
      data-edge-to={data!.to}
      data-edge-kind={kind}
      data-drawn-from={data!.drawn.from}
      data-drawn-to={data!.drawn.to}
      data-lit={lit === undefined ? undefined : String(lit)}
      data-change={change}
    />
  );
  // A wide, unseen stroke over the line, so a 1.5px edge is easy to hover.
  const hit = (
    <path className="arc-edge-hit" d={d} data-edge-hit={edgeId(data!)}>
      <title>{tooltip}</title>
    </path>
  );
  const box = data!.labelBox;
  const mid = markPoint(data!.points, box);
  // Drawn as `drawLabel` in src/render/svg.ts draws it.
  const label = box && (
    <g className={["arc-edge-label", dim ? "arc-label-faded" : "", hovered || picked ? "arc-label-held" : ""].filter(Boolean).join(" ")} aria-hidden="true">
      <title>{tooltip}</title>
      <rect x={box.x} y={box.y} width={box.width} height={box.height} />
      {data!.patch.map((c, i) => (
        <rect key={i} className={c} x={box.x} y={box.y} width={box.width} height={box.height} />
      ))}
      {box.title && (
        <text x={box.x + box.width / 2} y={box.y + LABEL_PAD.y + LABEL_TITLE.baseline} fontSize={LABEL_TITLE.size} textAnchor="middle">
          {box.title}
        </text>
      )}
      {box.detail && (
        <text className="arc-edge-detail" x={box.x + box.width / 2} y={box.y + LABEL_PAD.y + (box.title ? LABEL_TITLE.line : 0) + LABEL_DETAIL.baseline} fontSize={LABEL_DETAIL.size} textAnchor="middle">
          {box.detail}
        </text>
      )}
    </g>
  );
  if (change !== "added" && change !== "changed")
    return (
      <>
        {path}
        {label}
        {hit}
      </>
    );
  return (
    <>
      {path}
      {label}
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

/**
 * The class of the layer an open box adds under a label inside it, as its own background in canvas.css and lens.css;
 * none when it is see-through. shortcut: ignores the hover fade of open boxes, while the label's text fades anyway.
 */
function patchOf({ node, targetDepth }: DrawnBox, mark: NodeMark | undefined): string | undefined {
  if ((mark && !mark.hit) || node.change === "unchanged") return undefined;
  if (node.change === "removed") return "arc-on-paper";
  if (mark?.hit) return "arc-on-path";
  if (targetDepth !== undefined) return `arc-on-target-${targetStep(targetDepth)}`;
  return node.external ? "arc-on-external" : node.kind === "system" ? "arc-on-system" : "arc-on-service";
}

/** A marker takes its colour from its own ancestors, not from the line using it. */
export function EdgeLine({ className, head = true, tail = false, ...line }: { className: string; head?: boolean; tail?: boolean } & SVGProps<SVGPathElement>) {
  const id = useId();
  return (
    <g className={className}>
      {head && (
        <marker id={id} viewBox="-10 -10 20 20" markerWidth={16} markerHeight={16} orient="auto-start-reverse">
          <polyline points="-5,-4 0,0 -5,4 -5,-4" fill="currentColor" stroke="currentColor" strokeWidth={1} strokeDasharray="none" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      )}
      <path {...line} fill="none" markerEnd={head ? `url(#${id})` : undefined} markerStart={head && tail ? `url(#${id})` : undefined} />
    </g>
  );
}

/** An edge's tooltip: what each of its Relationships says and runs on, else just which two boxes it joins. */
function edgeTooltip(from: string, to: string, relationships: readonly BundleRelationship[], connection?: ViewEdge["connection"]): string {
  if (connection) return [`${from} — ${to}`, [connection.kind, connection.description].filter(Boolean).join(": ")].join("\n");
  const lines = relationships.map((r) => [shortText(r), r.technology && `[${r.technology}]`].filter(Boolean).join(" ")).filter(Boolean);
  return [`${from} → ${to}`, ...lines].join("\n");
}

const round = (n: number) => Math.round(n * 100) / 100;
const nodeTypes = { box: Box };
const edgeTypes = { route: Route };
