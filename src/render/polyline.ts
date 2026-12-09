/** Geometry of an edge's polyline, shared by the viewer and the SVG export. */
export interface Point {
  x: number;
  y: number;
}

const segments = (points: readonly Point[]) => points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));

export const lengthOf = (points: readonly Point[]) => segments(points).reduce((a, b) => a + b, 0);

/** The point halfway along a polyline, and the index of the segment it falls on. */
export function middle(points: readonly Point[]): { at: Point; segment: number } {
  const lengths = segments(points);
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

export const midpoint = (points: readonly Point[]): Point => middle(points).at;

/** The polyline cut at its midpoint into two halves that each start there: one back to the start, one on to the end. */
export function halves(points: readonly Point[]): [Point[], Point[]] {
  const { at, segment } = middle(points);
  return [
    [at, ...points.slice(0, segment + 1).reverse()],
    [at, ...points.slice(segment + 1)],
  ];
}
