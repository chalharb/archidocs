import { deploymentNodeId, formatViewId, ownViewId, type ResolvedStep, type ResolvedView, type ViewNode } from "../../src/core/views/index.ts";
import { isEnvironmentLevel } from "../../src/schema/workspace.ts";
import { elementPlace, parsePlace, viewPlace, type Lens, type Place } from "../../src/place/index.ts";
import type { BundleTour } from "../../src/schema/bundle.ts";
import { structuralView, type Workspace } from "./workspace.ts";

/**
 * The open and closed boxes that show `id` in the current View: those already
 * open plus each ancestor the View shows collapsed on the way down (on the C2
 * Landscape a closed System opens by leaving `closed`); undefined when the
 * View can't show it.
 */
export function opening(workspace: Workspace, place: Place, id: string): Pick<Place, "open" | "closed"> | undefined {
  const open = [...place.open];
  let closed = [...place.closed];
  for (const a of [...workspace.ancestors(id), id]) {
    const nodes = structuralView(workspace.bundle, place.view, { expand: open, collapse: closed, lens: "none" })?.nodes ?? [];
    if (nodes.some((n) => n.id === id)) return { open, closed };
    if (a === id || !nodes.some((n) => n.id === a)) continue;
    if (closed.includes(a)) closed = closed.filter((c) => c !== a);
    else if (!open.includes(a)) open.push(a);
  }
  return undefined;
}

/** Whether a box is a System on the C2 Landscape, which opens it unless it is in `closed`. */
const landscapeSystem = (workspace: Workspace, view: string, id: string) => view === "c2" && workspace.byId.get(id)?.kind === "system";

/** Whether a box the View draws open closes through `closed`: a System on the C2 Landscape, or any box of a Saved View. */
export const closesIntoClosed = (workspace: Workspace, view: string, id: string) => landscapeSystem(workspace, view, id) || workspace.bundle.views.some((v) => v.id === view);

/** Turns a Lens on, off or to another; a path Lens picks the nodes on its paths. */
export function lensTo(workspace: Workspace, place: Place, lens: Lens | null): Place {
  const picks = lens && "path" in lens ? (structuralView(workspace.bundle, place.view, { expand: place.open, collapse: place.closed, lens })?.nodes.filter((n) => n.mark?.hit).map((n) => n.id) ?? []) : place.picks;
  return { ...place, lens, picks };
}

/** Closes boxes and everything opened inside them; a box the View itself opens (a System on the C2 Landscape, or one a Saved View expands) closes into `closed`. */
export function collapseBoxes(workspace: Workspace, place: Place, ids: string[]): Place {
  const closing = (other: string) => ids.some((id) => other === id || workspace.ancestors(other).includes(id));
  const selectedHidden = place.selected !== null && workspace.ancestors(place.selected).some((a) => ids.includes(a));
  const open = place.open.filter((o) => !closing(o));
  // A Saved View's box is the View's own to open only if it is still drawn open once the viewer's `open` no longer opens it.
  const stillOpen = workspace.bundle.views.some((v) => v.id === place.view) ? new Set(structuralView(workspace.bundle, place.view, { expand: open, collapse: place.closed, lens: "none" })?.nodes.filter((n) => !n.collapsed).map((n) => n.id)) : undefined;
  const systems = ids.filter((id) => (landscapeSystem(workspace, place.view, id) || stillOpen?.has(id)) && !place.closed.includes(id));
  return { ...place, open, closed: [...place.closed, ...systems], selected: selectedHidden ? null : place.selected };
}

/** Opens a box; a box in `closed` opens by leaving it. */
export const openBox = (workspace: Workspace, place: Place, id: string): Place =>
  landscapeSystem(workspace, place.view, id) || place.closed.includes(id) ? { ...place, closed: place.closed.filter((c) => c !== id) } : { ...place, open: [...place.open, id] };

/** Where a node's own View is: a Deployment or a Target's System box opens the View of the Element it draws; undefined when it has none, or it is the View on screen. */
export function viewOf(workspace: Workspace, place: Place, view: Pick<ResolvedView, "nodes"> | undefined, node: string): Place | undefined {
  const id = view?.nodes.find((n) => n.id === node)?.element ?? node;
  // Down one rung at a time: a System on the C1 Landscape opens the C2 Landscape, there selected.
  if (place.view === "c1" && workspace.byId.get(id)?.kind === "system") return viewPlace("c2", id, place.lens, place);
  const target = ownViewId(workspace.bundle, id);
  return target !== undefined && target !== place.view ? viewPlace(target, null, place.lens, place) : undefined;
}

/** Focuses an Element, closing any ADR: in the current View when opening its boxes shows it there (`replace`: no new history entry when no box changed), else in its own View. */
export function focusOn(workspace: Workspace, place: Place, id: string): { place: Place; replace: boolean } {
  const boxes = opening(workspace, place, id);
  if (boxes) return { place: { ...place, ...boxes, selected: id, edge: null, adr: null }, replace: boxes.open.length === place.open.length && boxes.closed.length === place.closed.length };
  return { place: elementPlace(workspace.bundle, id, place.lens, place), replace: false };
}

/** Opens a View from the rail: a Saved View with its own Lens, any other keeping the current Lens. */
export const viewFromRail = (workspace: Workspace, place: Place, view: string): Place => viewPlace(view, null, structuralView(workspace.bundle, view, { lens: "own" })?.lens ?? place.lens, place);

/** Opens a Generated View from a Step: the boxes that show both ends of its Relationship open, its consumer (or what shows it) selected. */
export function stepViewPlace(workspace: Workspace, place: Place, target: string, step: ResolvedStep): Place {
  const ends = [step.relationship.from, step.relationship.to];
  let boxes: Pick<Place, "open" | "closed"> = { open: [], closed: [] };
  for (const id of ends) boxes = opening(workspace, { ...viewPlace(target), ...boxes }, id) ?? boxes;
  const shown = new Set(structuralView(workspace.bundle, target, { expand: boxes.open, collapse: boxes.closed, lens: "none" })?.nodes.map((n) => n.id) ?? []);
  const selected = [ends[0]!, ...workspace.ancestors(ends[0]!).reverse()].find((id) => shown.has(id)) ?? null;
  return { ...viewPlace(target, null, null, place), ...boxes, selected };
}

/** The place Stop `n` (from 1) of a Tour opens, the Tour playing on it; `at` and `vs` carry over unless the Stop sets its own. */
export function stopPlace(tour: BundleTour, n: number, from: Pick<Place, "at" | "vs">): Place {
  const place = parsePlace(tour.stops[n - 1]!.place);
  return { ...place, at: place.at ?? from.at, vs: place.vs ?? from.vs, tour: { id: tour.id, stop: n } };
}

/** Picks a node for export, or unpicks it. */
export const togglePick = (place: Place, id: string): Place => ({ ...place, picks: place.picks.includes(id) ? place.picks.filter((p) => p !== id) : [...place.picks, id] });

/** The three ways of looking at the architecture. */
export const VIEW_SWITCHES = ["logical", "networking", "infrastructure"] as const;
export type ViewSwitch = (typeof VIEW_SWITCHES)[number];

/** Which way the View on screen looks. */
export function switchOf(workspace: Workspace, view: string): ViewSwitch {
  const kind = structuralView(workspace.bundle, view, { lens: "none" })?.kind;
  return isEnvironmentLevel(kind) ? kind : "logical";
}

/**
 * Where the switch goes: Logical opens `c1`; Networking and Infrastructure open
 * the Environment on screen, else `last` (the last one used), else the first.
 * Picks carry over to the nodes that draw the same Deployment (or share an id);
 * a Lens other than Team stays behind in Logical Views. Undefined with no Environment.
 */
export function switchTo(workspace: Workspace, place: Place, to: ViewSwitch, environment: string | undefined, last: string | undefined): Place | undefined {
  const lens = to === "logical" || (place.lens && "team" in place.lens) ? place.lens : null;
  if (to === "logical") return viewPlace("c1", null, lens, place);
  const env = environment ?? last ?? workspace.bundle.environments[0]?.id;
  if (env === undefined) return undefined;
  const view = formatViewId({ form: to, environment: env });
  const from = (structuralView(workspace.bundle, place.view, { lens: "none" })?.nodes ?? []).filter((n) => place.picks.includes(n.id));
  const deployment = (n: ViewNode) => deploymentNodeId(n.element!, n.target!);
  const drawn = new Set(from.filter((n) => n.kind === "deployment").map(deployment));
  const picks = (structuralView(workspace.bundle, view, { lens: "none" })?.nodes ?? []).filter((n) => (n.kind === "deployment" ? drawn.has(deployment(n)) : from.some((f) => f.id === n.id))).map((n) => n.id);
  return { ...viewPlace(view, null, lens, place), picks };
}
