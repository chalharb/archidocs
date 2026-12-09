import type { ViewEdge } from "../core/views/index.ts";
import type { BundleRelationship, TwoWay } from "../schema/bundle.ts";
import { textWidth } from "./text.ts";

export interface Point {
  x: number;
  y: number;
}

/** A polyline's length. */
export const lengthOf = (points: readonly Point[]) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

/** The point halfway along a polyline, the index of the segment it falls on, and how far along that segment. */
function middle(points: readonly Point[]): { at: Point; segment: number } {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]! && lengths[i]! > 0) {
      const t = left / lengths[i]!;
      return { at: { x: points[i]!.x + t * (points[i + 1]!.x - points[i]!.x), y: points[i]!.y + t * (points[i + 1]!.y - points[i]!.y) }, segment: i };
    }
    left -= lengths[i]!;
  }
  return { at: points[0] ?? { x: 0, y: 0 }, segment: 0 };
}

/** The point halfway along a polyline. */
export const midpoint = (points: readonly Point[]): Point => middle(points).at;

/** The polyline cut at its midpoint into two halves that each start there: one back to the start, one on to the end. */
export function halves(points: readonly Point[]): [Point[], Point[]] {
  const { at, segment } = middle(points);
  return [
    [at, ...points.slice(0, segment + 1).reverse()],
    [at, ...points.slice(segment + 1)],
  ];
}

/** The label text's size; a count badge is bold. */
export const LABEL_SIZE = 11;
const LINE = 14;

/**
 * What a combined edge draws at its midpoint: its label's lines and box, and for `marker: mid` the angle of
 * the line there and how far from the middle the two heads sit, clear of the label.
 */
export interface TwoWayMark {
  at: Point;
  /** The line's angle at the midpoint, in degrees. */
  angle: number;
  lines: string[];
  /** The label's box, centred on `at`; 0 by 0 with no label. */
  width: number;
  height: number;
  /** For `marker: mid`: each head's distance from the midpoint. */
  gap: number;
  bold: boolean;
}

/** Lays out the midpoint mark of a combined edge (one with `back`) drawn along `points`. */
export function twoWayMark(edge: ViewEdge, points: readonly Point[], { label }: Pick<TwoWay, "label">): TwoWayMark {
  const { at, segment } = middle(points);
  const [a, b] = [points[segment]!, points[segment + 1] ?? points[segment]!];
  const along = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const [start, end] = [points[0]!, points.at(-1)!];
  const [forth, back] = along ? (end.x >= start.x ? ["→", "←"] : ["←", "→"]) : end.y >= start.y ? ["↓", "↑"] : ["↑", "↓"];
  const count = edge.relationships.length + (edge.back?.length ?? 0);
  const lines =
    label === "stack" ? [`${forth} ${said(edge.relationships)}`, `${back} ${said(edge.back ?? [])}`] : label === "words" ? [`${count} relationships`] : label === "count" ? [String(count)] : [];
  const bold = label === "count";
  const width = lines.length === 0 ? 0 : Math.max(...lines.map((l) => textWidth(l, LABEL_SIZE, bold ? 700 : 400))) + (bold ? 12 : 10);
  const height = lines.length === 0 ? 0 : lines.length * LINE + 4;
  return { at, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, lines, width, height, gap: lines.length === 0 ? 0 : (along ? width : height) / 2 + 2, bold };
}

/** Each text line's baseline offset from the label's centre. */
export const lineOffset = (i: number, lines: number) => (i - (lines - 1) / 2) * LINE;

/** The two heads of `marker: mid`, pointing out from the midpoint, as a path drawn at the origin along the x axis. */
export const midHeads = (gap: number) => `M${gap + 12} 0 L${gap + 2} -5 L${gap + 2} 5Z M${-gap - 12} 0 L${-gap - 2} -5 L${-gap - 2} 5Z`;

/** The first description one way, cut short, with how many more there are. */
function said(relationships: readonly BundleRelationship[]): string {
  const first = relationships[0]?.description ?? `${relationships.length} relationships`;
  const cut = first.length > 34 ? `${first.slice(0, 33)}…` : first;
  return relationships.length > 1 ? `${cut} +${relationships.length - 1}` : cut;
}
