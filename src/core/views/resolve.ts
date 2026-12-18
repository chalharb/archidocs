import type { Bundle, BundleDynamicView, BundleStructuralView, BundleView } from "../../schema/bundle.ts";
import { ancestry, ModelIndex } from "../model-index.ts";
import { shortText } from "../short-text.ts";
import { resolveDynamic, takesPart, type DynamicResolution, type ResolvedDynamicView } from "./dynamic.ts";
import { generatedViewIds, resolveGenerated, summarise } from "./generated.ts";
import { applyLens } from "./lens.ts";
import { resolveSaved, type SavedResolution } from "./saved.ts";
import type { LensChoice, ListedKind, ResolvedView, ResolveOptions, ViewSummary } from "./types.ts";

/** Any View resolved: a Structural View, or a Dynamic View (`kind: "dynamic"`). */
export type AnyView = ResolvedView | ResolvedDynamicView;

/**
 * Resolves any View by its id: a Generated View (`c1`, `c2`, `c2/<system>`,
 * `c3/<service>`, only for a Service with Components, `infrastructure/<env>` or `networking/<env>`)
 * or a Saved View (`project:view-id`), structural or dynamic. The two are
 * told apart by `kind`; the options apply to a Structural View only. Returns
 * undefined for an unknown id.
 */
export function resolveView(bundle: Bundle, id: string, options: ResolveOptions = {}): AnyView | undefined {
  const saved = bundle.views.find((v) => v.id === id);
  if (saved?.kind === "dynamic") return resolveDynamic(bundle, saved).view;
  return resolveStructural(bundle, new ModelIndex(bundle), id, options);
}

/** Resolves a Structural View by id over an index of its Bundle; undefined for an unknown id or a Dynamic View's. */
export function resolveStructural(bundle: Bundle, model: ModelIndex, id: string, options: ResolveOptions = {}): ResolvedView | undefined {
  const lens = options.lens ?? "own";
  const view = unlensed(bundle, model, id, options, lens);
  if (view && typeof lens === "object") applyLens(bundle, model, view, lens);
  return view;
}

/** A Structural View with no Lens, except a Saved View's own when the choice is `"own"`. */
function unlensed(bundle: Bundle, model: ModelIndex, id: string, options: ResolveOptions, lens: LensChoice): ResolvedView | undefined {
  const saved = bundle.views.find((v) => v.id === id);
  if (saved) return saved.kind === "structural" ? resolveSaved(bundle, model, withViewerState(lens === "own" ? saved : { ...saved, lens: null }, options)).view : undefined;
  return resolveGenerated(bundle, model, id, options.expand ?? [], options.collapse ?? []);
}

export function withViewerState(def: BundleStructuralView, { expand = [], collapse = [] }: ResolveOptions): BundleStructuralView {
  return {
    ...def,
    expand: [...new Set([...def.expand.filter((id) => !collapse.includes(id)), ...expand])],
    collapse: [...new Set([...def.collapse.filter((id) => !expand.includes(id)), ...collapse])],
  };
}

/**
 * Resolves one Saved View's definition with what `check` reports about it: a
 * Structural View's `expand` and `collapse` entries that can't apply and its
 * paths that find nothing, or a Dynamic View's Step problems.
 */
export function checkView(bundle: Bundle, def: BundleStructuralView): SavedResolution;
export function checkView(bundle: Bundle, def: BundleDynamicView): DynamicResolution;
export function checkView(bundle: Bundle, def: BundleView): SavedResolution | DynamicResolution {
  return def.kind === "dynamic" ? resolveDynamic(bundle, def) : resolveSaved(bundle, new ModelIndex(bundle), def);
}

/**
 * The picked nodes of a View, laid out again on their own: each pick with the
 * containers it sits in, and the edges among them, Lens marks kept.
 */
export function pickedView(view: ResolvedView, picks: readonly string[]): ResolvedView {
  const parentOf = new Map(view.nodes.map((n) => [n.id, n.parent ?? undefined]));
  const kept = new Set(picks.filter((p) => parentOf.has(p)).flatMap((p) => ancestry(p, (x) => parentOf.get(x))));
  return { ...view, nodes: view.nodes.filter((n) => kept.has(n.id)), edges: view.edges.filter((e) => kept.has(e.from) && kept.has(e.to)) };
}

/**
 * Every Generated View, in the order `c1`, `c2`, then `c2/<system>` and
 * `c3/<service>` by id, then `infrastructure/<env>` and `networking/<env>` by
 * Environment id, then every
 * Saved View by id. `kind` keeps one kind; `element` keeps the Views that
 * show that Element as a node or a Deployment, and the
 * Dynamic Views it takes part in (including as the broker of an event Step).
 */
export function listViews(bundle: Bundle, filter: { kind?: ListedKind; element?: string } = {}): ViewSummary[] {
  const model = new ModelIndex(bundle);
  const ids = generatedViewIds(bundle).filter((id) => filter.kind === undefined || summarise(id, bundle).kind === filter.kind);
  const generated: ViewSummary[] = filter.element === undefined ? ids.map((id) => summarise(id, bundle)) : resolveAll(bundle, model, ids).filter((v) => shows(v, filter.element!)).map(({ id, kind, title }) => ({ id, kind, title }));
  const element = filter.element;
  const saved = bundle.views
    .map((v) => ({ v, kind: v.kind === "dynamic" ? ("dynamic" as const) : v.level }))
    .filter(({ kind }) => filter.kind === undefined || kind === filter.kind)
    .filter(({ v }) => {
      if (element === undefined) return true;
      if (v.kind === "dynamic") return takesPart(resolveDynamic(bundle, v).view, element);
      return shows(resolveSaved(bundle, model, v).view, element);
    })
    .map(({ v, kind }) => {
      const summary = shortText(v);
      return { id: v.id, kind, title: v.title, folder: v.folder, ...(summary === undefined ? {} : { summary }) };
    });
  return [...generated, ...saved];
}

/** Whether a View draws an Element, as a node of its own or as a Deployment of it. */
const shows = (view: ResolvedView, element: string) => view.nodes.some((n) => n.id === element || (n.kind === "deployment" && n.element === element));

/** Every Generated View, resolved, in `listViews` order. */
export function generatedViews(bundle: Bundle): ResolvedView[] {
  return resolveAll(bundle, new ModelIndex(bundle), generatedViewIds(bundle));
}

/** Resolves each id, skipping any that don't resolve (as when a Workspace with errors declares one id twice). */
const resolveAll = (bundle: Bundle, model: ModelIndex, ids: string[]) => ids.map((id) => resolveStructural(bundle, model, id)).filter((v) => v !== undefined);
