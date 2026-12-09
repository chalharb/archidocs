import type { ResolvedView, ViewEdge } from "./types.ts";

/**
 * The View with each pair of edges that run both ways between the same two
 * nodes drawn as one edge, from the lower id to the higher, carrying the
 * Relationships back in `back`. It works on the derived edges, so a pair
 * splits again when a box opens and its edges no longer join the same two
 * nodes. Lit when a Lens lights either way; `changed` when Compare marks the
 * two ways differently.
 */
export function combineTwoWay(view: ResolvedView): ResolvedView {
  const byKey = new Map(view.edges.map((e) => [`${e.from}>${e.to}`, e]));
  const edges: ViewEdge[] = [];
  for (const e of view.edges) {
    const reverse = byKey.get(`${e.to}>${e.from}`);
    if (!reverse) edges.push(e);
    else if (e.from < e.to) {
      const both: ViewEdge = { ...e, back: reverse.relationships };
      if (e.lit !== undefined) both.lit = e.lit || reverse.lit === true;
      if (e.change !== undefined) both.change = e.change === reverse.change ? e.change : "changed";
      edges.push(both);
    }
  }
  return { ...view, edges };
}
