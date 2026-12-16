import type { ViewNode } from "../../src/core/views/types.ts";
import type { EdgeRef } from "../../src/place/index.ts";

/**
 * Focus (Presentation mode): the boxes to dim for a selection, or none when nothing is selected or the selection isn't drawn.
 * "Connected" is read from the drawn edges, so it matches what the audience sees. Readable: the selection (an edge's two ends),
 * what it holds when open, the boxes its edges reach, and every box that holds any of those.
 */
export function focusDim(nodes: readonly Pick<ViewNode, "id" | "parent">[], edges: readonly { from: string; to: string }[], selected: string | null, selectedEdge: EdgeRef | null): Set<string> | undefined {
  const ids = new Set(nodes.map((n) => n.id));
  const picked = (selectedEdge ? [selectedEdge.from, selectedEdge.to] : selected ? [selected] : []).filter((id) => ids.has(id));
  if (picked.length === 0) return undefined;
  const parent = new Map(nodes.map((n) => [n.id, n.parent ?? null]));
  // Walks the boxes as drawn, which can be held by another box than the model's parent.
  const within = (id: string, of: Set<string>): boolean => {
    for (let at: string | null | undefined = id; at; at = parent.get(at)) if (of.has(at)) return true;
    return false;
  };
  const inside = new Set(picked);
  const keep = new Set<string>();
  for (const n of nodes) if (within(n.id, inside)) keep.add(n.id);
  if (!selectedEdge)
    for (const e of edges) {
      if (within(e.from, inside)) keep.add(e.to);
      if (within(e.to, inside)) keep.add(e.from);
    }
  for (const id of [...keep]) for (let at = parent.get(id); at; at = parent.get(at)) keep.add(at);
  return new Set(nodes.filter((n) => !keep.has(n.id)).map((n) => n.id));
}
