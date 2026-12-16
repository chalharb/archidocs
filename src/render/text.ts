import { FONTS, UNITS_PER_EM, type FontWeight } from "./font.ts";

const ADVANCES = new Map(FONTS.map((f) => [f.weight, f.advances]));

/** A string's width in the embedded font at `size` px and `weight` (Regular by default). */
export function textWidth(s: string, size: number, weight: FontWeight = 400): number {
  const advances = ADVANCES.get(weight)!;
  let units = 0;
  for (const ch of s) units += advances[ch.codePointAt(0)!] ?? advances[77]!;
  return (units * size) / UNITS_PER_EM;
}

/** `s` if it fits in `max` px, else as much of it as fits followed by an ellipsis. */
export function cut(s: string, size: number, max: number, weight: FontWeight = 400): string {
  if (textWidth(s, size, weight) <= max) return s;
  const chars = [...s];
  while (chars.length > 0 && textWidth(chars.join("").trimEnd() + "…", size, weight) > max) chars.pop();
  return chars.join("").trimEnd() + "…";
}

/** A name's first line, as many whole words as fit in `max` (or as many characters, for one long word), and the rest. */
export function wrap(s: string, size: number, max: number, weight: FontWeight = 400): [string, string] {
  if (textWidth(s, size, weight) <= max) return [s, ""];
  const words = s.split(" ");
  let n = words.length;
  while (n > 1 && textWidth(words.slice(0, n).join(" "), size, weight) > max) n--;
  if (n === 1 && textWidth(words[0]!, size, weight) > max) {
    const chars = [...s];
    let k = chars.length;
    while (k > 1 && textWidth(chars.slice(0, k).join(""), size, weight) > max) k--;
    return [chars.slice(0, k).join(""), chars.slice(k).join("").trimStart()];
  }
  return [words.slice(0, n).join(" "), words.slice(n).join(" ")];
}

/** One `<text>` element. */
export function text(x: number, y: number, s: string, { size, fill, anchor, weight = 400, spacing }: { size: number; fill: string; anchor?: "end" | "middle"; weight?: FontWeight; spacing?: number }): string {
  return `<text x="${fmt(x)}" y="${fmt(y)}" font-size="${size}"${weight === 400 ? "" : ` font-weight="${weight}"`}${spacing ? ` letter-spacing="${spacing}"` : ""} fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ""}>${escape(s)}</text>`;
}

export const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A coordinate to at most two decimals, so output doesn't depend on float noise. */
export function fmt(n: number): string {
  const r = Math.round(n * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

/** A description in at most `max` lines of `room` px, the last one cut with an ellipsis. */
export function describe(description: string, max: number, room: number): string[] {
  const out: string[] = [];
  let rest = description;
  while (rest && out.length < max - 1) {
    const [first, more] = wrap(rest, 12, room);
    out.push(first);
    rest = more;
  }
  return rest ? [...out, cut(rest, 12, room)] : out;
}
