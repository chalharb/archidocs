import type { BundleRelationship } from "../../schema/bundle.ts";
import type { ModelIndex } from "../model-index.ts";
import { cmp } from "../sort.ts";
import { edgeId, type EdgeKind, type ResolvedView, type ViewEdge } from "./types.ts";

/** The order Saved and Generated Views open boxes in: shallowest first, so a Service opens once its System has, whatever order they are written in. */
export const shallowestFirst = <T extends { id: string }>(model: ModelIndex, boxes: readonly T[]): T[] => [...boxes].sort((a, b) => model.ancestry(a.id).length - model.ancestry(b.id).length);

const edgeKind = (r: BundleRelationship): EdgeKind => {
  switch (r.interaction) {
    case "bidirectional":
      return "bidirectional";
    case "sync":
    case "async":
      return r.via === null ? "call" : "event";
  }
};

/**
 * Builds a View from the set of Elements it shows: each Relationship's ends
 * are lifted to their nearest shown ancestor-or-self, and the Relationships
 * landing on one pair and kind (call; event when it has a `via`;
 * bidirectional) form one edge. An edge is kept when `keep` accepts the
 * declared Relationship and its ends are two different nodes. It draws left
 * to right.
 */
export function build(
  model: ModelIndex,
  head: Pick<ResolvedView, "id" | "kind" | "title">,
  shown: Set<string>,
  keep: (r: BundleRelationship) => boolean,
): ResolvedView {
  const lift = (id: string) => model.ancestry(id).find((a) => shown.has(a));
  const edges = new Map<string, { edge: ViewEdge; vias: Set<string> }>();
  for (const r of model.relationships) {
    if (!keep(r)) continue;
    const from = lift(r.from);
    const to = lift(r.to);
    if (from === undefined || to === undefined || from === to) continue;
    const kind = edgeKind(r);
    const key = edgeId({ from, to, kind });
    const entry = edges.get(key) ?? edges.set(key, { edge: { from, to, kind, drawn: kind === "event" ? { from: to, to: from } : { from, to }, relationships: [] }, vias: new Set() }).get(key)!;
    entry.edge.relationships.push(r);
    if (r.via !== null) entry.vias.add(`via ${model.byId.get(r.via)?.name ?? r.via}${r.channel === null ? "" : ` · ${r.channel}`}`);
  }
  const nodes = [...shown]
    .map((id) => model.byId.get(id))
    .filter((e) => e !== undefined)
    .map((e) => ({
      id: e.id,
      kind: e.kind,
      name: e.name,
      parent: model.ancestry(e.id).slice(1).find((a) => shown.has(a)) ?? null,
      collapsed: model.children(e.id).some((c) => !shown.has(c.id)),
      external: "external" in e && e.external,
    }))
    .sort((a, b) => cmp(a.id, b.id));
  return { ...head, direction: "LR", nodes, edges: [...edges.values()].map(({ edge, vias }) => (vias.size === 0 ? edge : { ...edge, label: [...vias].join(", ") })).sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.kind, b.kind)) };
}
