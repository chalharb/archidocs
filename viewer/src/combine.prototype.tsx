// PROTOTYPE (#392), throwaway: draws a pair of edges that run both ways as one line.
// Read from the page's query string, before the `#`: `?combine=1&marker=ends|mid&label=none|count|words|stack`.
import type { ResolvedView, ViewEdge } from "../../src/core/views/index.ts";
import type { BundleRelationship } from "../../src/schema/bundle.ts";
import "./styles/combine.prototype.css";

const params = new URLSearchParams(window.location.search);
const pick = <T extends string>(name: string, values: readonly T[]): T => values.find((v) => v === params.get(name)) ?? values[0]!;
const MARKERS = ["ends", "mid"] as const;
const LABELS = ["none", "count", "words", "stack"] as const;
export const COMBINE = params.get("combine") === "1";
export const MARKER = pick("marker", MARKERS);
export const LABEL = pick("label", LABELS);

/** A combined edge's Relationships each way: `from` to `to`, then back. */
export const twoWay = new WeakMap<ViewEdge, { forth: BundleRelationship[]; back: BundleRelationship[] }>();

/** The View with each pair of edges between the same two nodes, one each way, drawn as one edge from the lower id. */
export function combine<V extends ResolvedView | undefined>(view: V): V {
  if (!COMBINE || !view) return view;
  const byKey = new Map(view.edges.map((e) => [`${e.from}>${e.to}`, e]));
  const edges: ViewEdge[] = [];
  for (const e of view.edges) {
    const back = byKey.get(`${e.to}>${e.from}`);
    if (!back) edges.push(e);
    else if (e.from < e.to) {
      const both: ViewEdge = {
        ...e,
        relationships: [...e.relationships, ...back.relationships],
      };
      if (e.lit !== undefined) both.lit = e.lit || back.lit === true;
      if (e.change !== undefined) both.change = e.change === back.change ? e.change : "changed";
      twoWay.set(both, { forth: e.relationships, back: back.relationships });
      edges.push(both);
    }
  }
  return { ...view, edges };
}

/** The bar that switches variants: shown only when the URL names `combine`, so a plain viewer has none. */
export function PrototypeBar() {
  if (!params.has("combine")) return null;
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    next.set(name, value);
    window.location.assign(`?${next}${window.location.hash}`);
  };
  const choice = (name: string, label: string, values: readonly string[], value: string) => (
    <label>
      {label}{" "}
      <select value={value} onChange={(e) => set(name, e.target.value)}>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="arc-proto-bar" role="toolbar" aria-label="Prototype variants">
      <strong>Prototype #392</strong>
      {choice("combine", "combine", ["0", "1"], COMBINE ? "1" : "0")}
      {choice("marker", "marker", MARKERS, MARKER)}
      {choice("label", "label", LABELS, LABEL)}
    </div>
  );
}
