import { stringify } from "yaml";
import type { Bundle, BundleLens, BundleSelector, BundleStructuralView } from "../../schema/bundle.ts";
import { ModelIndex } from "../model-index.ts";
import { parseViewId } from "./ids.ts";
import { pickedView, resolveStructural, withViewerState } from "./resolve.ts";
import { resolveSaved } from "./saved.ts";
import type { ViewDirection, ViewKind } from "./types.ts";

/** What the viewer shows, as its URL holds it: the View, its open and closed boxes, the Lens, the picks and a turned direction. */
export interface Screen {
  view: string;
  open: readonly string[];
  /** Systems closed on the C2 Landscape, which opens every other System, or boxes a Saved View opens that the reader closed. */
  closed: readonly string[];
  lens: BundleLens | null;
  picks: readonly string[];
  /** The direction the viewer turned the View to; null keeps the View's own. */
  direction: ViewDirection | null;
}

/** A Saved View definition as written under `views: structural: <id>:`, every id qualified. */
export type SavedViewDefinition = Record<string, unknown> & { title: string; level: string };

export interface SavedScreen {
  definition: SavedViewDefinition;
  /** The definition as Project YAML, under `views: structural:`. */
  yaml: string;
  /** The `upsert_view` MCP call that writes the same definition. */
  call: { tool: "upsert_view"; arguments: { project: string; id: string; definition: SavedViewDefinition } };
}

type Level = Exclude<ViewKind, "deployment" | "infrastructure" | "networking">;
const kindLevel: Record<string, Level> = { person: "c1", system: "c1", service: "c2", component: "c3" };
const levelDepth: Record<Level, number> = { c1: 1, c2: 2, c3: 3 };

/**
 * Save as View: turns the screen into a Saved View definition that the core
 * engine resolves to the same nodes. The whole C2 Landscape, with no picks or
 * Lens, is `level: c2` with no `include`, its closed Systems as `collapse`
 * and its open boxes as `expand`. Otherwise the picks (with their open
 * containers), or else every node, become ids; open boxes (on the C2
 * Landscape, every System not closed too) whose children are all kept
 * become `expand`; the Lens becomes an include selector (an Impact Lens
 * `upstream`/`downstream: all`, a Team Lens `{team}`, Connect to… a path
 * selector) and is kept as `lens:`. Nodes the Lens selector would add beyond
 * the screen are excluded. A Saved View with no picks keeps its own selectors, with the boxes the reader opened or closed.
 * A Deployment View is saved whole, over its Environment, its Lens as `lens:`.
 */
export function saveAsView(bundle: Bundle, screen: Screen, target: { project: string; id: string; title: string }): SavedScreen {
  const model = new ModelIndex(bundle);
  const view = resolveStructural(bundle, model, screen.view, { expand: screen.open, collapse: screen.closed });
  if (!view) throw new Error(`No View ${screen.view} to save.`);
  const own = bundle.views.find((v): v is BundleStructuralView => v.id === screen.view && v.kind === "structural");
  const direction = screen.direction ?? own?.direction ?? null;
  const lens = screen.lens ? { lens: writtenLens(screen.lens) } : {};

  let body: Record<string, unknown>;
  const environmental = view.kind === "deployment" || view.kind === "infrastructure" || view.kind === "networking";
  if (environmental && screen.picks.length > 0) throw new Error(`Save as View keeps a whole ${{ deployment: "Deployment", infrastructure: "Infrastructure", networking: "Networking" }[view.kind as string]} View; clear the picks first.`);
  if (environmental && !own) {
    const ref = parseViewId(screen.view);
    body = { level: view.kind, environment: ref?.form === view.kind ? ref.environment : "" };
  } else if (own && screen.picks.length === 0) {
    const { expand, collapse } = withViewerState(own, { expand: screen.open, collapse: screen.closed });
    body = {
      level: own.level,
      ...(own.include === null ? {} : { include: own.include }),
      ...nonEmpty({ exclude: own.exclude, expand, collapse, targets: own.targets }),
      ...(own.environment === null ? {} : { environment: own.environment }),
    };
  } else {
    const kept = new Set((screen.picks.length === 0 ? view : pickedView(view, screen.picks)).nodes.map((n) => n.id));

    const opens = (id: string) => kept.has(id) && model.children(id).length > 0 && model.children(id).every((c) => kept.has(c.id));
    // On the C2 Landscape every System is open unless closed, as `resolveGenerated` opens them.
    const landscape = !own && view.id === "c2";
    const systems = landscape ? model.elements.filter((e) => e.kind === "system" && !screen.closed.includes(e.id)).map((e) => e.id) : [];
    const expand = [...new Set([...systems, ...screen.open])].filter(opens);
    const byExpand = new Set(expand.flatMap((id) => model.children(id).map((c) => c.id)));
    const ids = [...kept].filter((id) => !byExpand.has(id)).sort();
    const deepest = ids.reduce((d, id) => Math.max(d, levelDepth[kindLevel[model.byId.get(id)!.kind]!]), levelDepth[view.kind as Level]);
    const level = (Object.keys(levelDepth) as Level[]).find((l) => levelDepth[l] === deepest)!;

    const plain = { level, include: ids, ...nonEmpty({ expand }) };
    const selector = screen.lens ? lensSelector(screen.lens) : undefined;
    body = plain;
    if (landscape && screen.picks.length === 0 && !selector) {
      // The whole Landscape: every Element at `c2`, which opens every System, less those closed.
      const collapse = screen.closed.filter((id) => kept.has(id) && model.children(id).length > 0 && !screen.open.includes(id));
      body = { level: "c2", ...nonEmpty({ expand: expand.filter((id) => !systems.includes(id)), collapse }) };
    }
    if (selector) {
      const reached = nodesOf(bundle, model, { level, include: [selector] });
      const include = [selector, ...ids.filter((id) => !reached.has(id))];
      const extra = [...nodesOf(bundle, model, { level, include, expand })].filter((id) => !kept.has(id)).sort();
      const withLens = { level, include, ...nonEmpty({ exclude: extra, expand }) };
      if (sameSet(nodesOf(bundle, model, withLens), kept)) body = withLens;
    }
  }

  const definition = localise({ title: target.title, ...body, ...(direction === null ? {} : { direction }), ...lens }, target.project) as SavedViewDefinition;
  return {
    definition,
    yaml: stringify({ views: { structural: { [target.id]: definition } } }, { flowCollectionPadding: true }),
    call: { tool: "upsert_view", arguments: { project: target.project, id: target.id, definition } },
  };
}

// The fields of `BundleStructuralView` (src/schema/bundle.ts) that hold ids; a new one there belongs here too.
const idKeys = new Set(["include", "exclude", "element", "from", "to", "impact", "expand", "collapse", "targets"]);

/** Writes the target Project's own ids bare, as Load wants them inside that Project. Only fields that hold ids are touched; tags, teams and the rest are copied as written. */
function localise(value: unknown, project: string, isId = false): unknown {
  if (typeof value === "string") return isId && value.startsWith(`${project}:`) ? value.slice(project.length + 1) : value;
  if (Array.isArray(value)) return value.map((v) => localise(v, project, isId));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localise(v, project, idKeys.has(k))]));
  return value;
}

const nonEmpty = (lists: Record<string, readonly unknown[]>) => Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length > 0));

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/** The Lens as an include selector: the Elements it reaches. */
function lensSelector(lens: BundleLens): BundleSelector {
  if ("team" in lens) return { team: lens.team };
  if ("path" in lens) return { from: lens.path.from, to: lens.path.to, paths: lens.path.paths ?? "shortest" };
  const ways = lens.direction === "both" ? (["upstream", "downstream"] as const) : [lens.direction];
  return { element: lens.impact, ...Object.fromEntries(ways.map((w) => [w, "all"])) };
}

function writtenLens(lens: BundleLens): Record<string, unknown> {
  if ("path" in lens) return { path: { from: lens.path.from, to: lens.path.to, paths: lens.path.paths ?? "shortest" } };
  return { ...lens };
}

/** The node ids the core engine resolves a definition to. */
function nodesOf(bundle: Bundle, model: ModelIndex, def: { level: Level; include: BundleSelector[]; exclude?: BundleSelector[]; expand?: string[] }): Set<string> {
  const resolved = resolveSaved(bundle, model, {
    id: "screen:saved",
    project: "screen",
    kind: "structural",
    title: "",
    folder: null,
    description: null,
    tags: [],
    level: def.level,
    include: def.include,
    exclude: def.exclude ?? [],
    expand: def.expand ?? [],
    collapse: [],
    direction: null,
    lens: null,
    environment: null,
    targets: [],
    source: { file: "", line: 0 },
  });
  return new Set(resolved?.view.nodes.map((n) => n.id) ?? []);
}
