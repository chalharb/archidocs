// PROTOTYPE (#231), throwaway: the look and layout engine switches, and the sizes each look needs laid out.
import type { BundleRelationship } from "../../../src/schema/bundle.ts";
import type { ResolvedView, ViewNode } from "../../../src/core/views/index.ts";
import { nodeSize } from "../../../src/render/layout.ts";
import { textWidth } from "../../../src/render/text.ts";
import type { Workspace } from "../workspace.ts";

export const LOOKS = ["control", "shapes", "cards", "everything"] as const;
/** `current` is today's layout and routing (`layoutView`), at the look's box sizes. */
export const ENGINES = ["current", "elk", "dot", "cola"] as const;
export type Look = (typeof LOOKS)[number];
export type Engine = (typeof ENGINES)[number];

const params = new URLSearchParams(window.location.search);
const pick = <T extends string>(list: readonly T[], value: string | null, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);
/** Read once at load; neither param leaves the viewer as it is. */
export const PROTO: { look: Look; engine: Engine } | undefined =
  params.has("look") || params.has("engine") ? { look: pick(LOOKS, params.get("look"), "control"), engine: pick(ENGINES, params.get("engine"), "current") } : undefined;

/** Whether hovering an edge or its label lights it. Off unless `?hover=on`; with the prototype off, today's hover stays. */
export const EDGE_HOVER = !PROTO || params.get("hover") === "on";

export interface Size {
  width: number;
  height: number;
}

/** What the worker needs beyond the View: the engine, every leaf box's size and every edge label's size (by edge index). */
export interface ProtoSizes {
  engine: Engine;
  nodes: Record<string, Size>;
  labels: Size[];
}

export interface LabelLine {
  text: string;
  small: boolean;
}

/** A Relationship's words: its description, else an event's channel, else "uses". */
const words = (r: BundleRelationship) => r.description ?? (r.interaction === "async" ? r.channel : null) ?? "uses";

/** An edge's label lines: the first Relationship with "+N" for the rest, or, on Everything, every one stacked. */
export function labelLines(relationships: readonly BundleRelationship[], look: Look): LabelLine[] {
  if (relationships.length === 0) return [{ text: "uses", small: false }];
  const shown = look === "everything" ? relationships : relationships.slice(0, 1);
  const more = look === "everything" || relationships.length === 1 ? "" : `  +${relationships.length - 1}`;
  return shown.flatMap((r, i) => [...wrap(words(r) + (i === 0 ? more : ""), false), ...(r.technology ? wrap(r.technology, true) : [])]);
}

/** A label is at most this wide; longer words wrap, so a label costs the layout little room along the flow. */
const LABEL_MAX = 112;
const lineWidth = (text: string, small: boolean) => (small ? textWidth(text, 10) : textWidth(text, 11, 700));
function wrap(text: string, small: boolean): LabelLine[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && lineWidth(`${last} ${word}`, small) <= LABEL_MAX) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.map((t) => ({ text: t, small }));
}

export const LABEL_LINE = 13;
export function labelSize(lines: LabelLine[]): Size {
  const width = Math.max(...lines.map((l) => lineWidth(l.text, l.small)));
  return { width: Math.ceil(width) + 10, height: lines.length * LABEL_LINE + 6 };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.ceil(n)));

/** The Service type a node draws as, if not a plain app. */
export function serviceType(workspace: Workspace, node: ViewNode): "datastore" | "broker" | undefined {
  const element = workspace.byId.get(node.element ?? node.id);
  return element?.kind === "service" && element.type !== "app" ? element.type : undefined;
}

function leafSize(node: ViewNode, workspace: Workspace, look: Look): Size {
  const name = textWidth(node.name, 13, 700);
  if (look === "control") return nodeSize(node);
  if (look === "shapes") {
    const type = serviceType(workspace, node);
    if (node.kind === "person") return { width: clamp(name + 24, 120, 300), height: 104 };
    if (type === "datastore") return { width: clamp(name + 32, 140, 300), height: 96 };
    if (type === "broker") return { width: clamp(name + 56, 180, 340), height: 64 };
    return { width: clamp(name + 32, 150, 300), height: 60 };
  }
  if (look === "cards") return { width: clamp(name + 72, 180, 300), height: 80 };
  const element = workspace.byId.get(node.element ?? node.id);
  const description = element?.description ?? "";
  const lines = description ? Math.ceil(textWidth(description, 11) / 270) : 0;
  return { width: 300, height: 118 + lines * 15 + (element?.links?.length ?? 0) * 15 };
}

/** Measures every leaf box and edge label on the main thread, where the Workspace is, for the engine to lay out. */
export function measure(view: ResolvedView, workspace: Workspace, proto: { look: Look; engine: Engine }): ProtoSizes {
  const parents = new Set(view.nodes.map((n) => n.parent));
  const nodes: Record<string, Size> = {};
  for (const n of view.nodes) if (!parents.has(n.id)) nodes[n.id] = leafSize(n, workspace, proto.look);
  return { engine: proto.engine, nodes, labels: view.edges.map((e) => labelSize(labelLines(e.relationships, proto.look))) };
}
