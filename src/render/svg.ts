import { EDGE_STYLE, edgeId, type ResolvedView, type ViewNode } from "../core/views/index.ts";
import type { Bundle } from "../schema/bundle.ts";
import { FONT_FAMILY, FONTS } from "./font.ts";
import { chipWidth, LABEL_DETAIL, LABEL_PAD, LABEL_TITLE, NAME_LINE, namesTwoLines, type Layout, type LaidOutEdge, type LaidOutNode } from "./layout.ts";
import { structuralDrawing, type DrawnBox, type DrawnEdge, type KeyRow } from "./structural.ts";
import type { TeamStyle } from "./teams.ts";
import { cut, fmt, text, textWidth, wrap } from "./text.ts";
import { flatten, PALETTES, targetStep, type Palette, type Theme } from "./tokens.ts";

/** Where a picture comes from, for its source line: the Workspace's name, the commit and its date (both null before the first commit). */
export interface RenderSource {
  workspace: string;
  commit: string | null;
  date: string | null;
}

export interface RenderInput {
  /** The Bundle the View was resolved from: it gives each node's Owner, Team and technology. */
  bundle: Bundle;
  view: ResolvedView;
  layout: Layout;
  source: RenderSource;
  /** The palette: the viewer's light tokens (the default) or its Night shift dark ones. */
  theme?: Theme;
  /** Replaces the source line under the title, such as `Big Bank · v1.2.0`. */
  label?: string;
}

const PAD = 24;
const HEADER = 72;
const KEY = 44;
/** Every frame, as the viewer draws it. */
const FRAME = 1.5;
/** A node's Team-coloured left edge. */
const EDGE = 6;

/** The line under a picture's title: the label if given, else the Workspace, short commit and date. */
export const sourceLine = (source: RenderSource, label?: string) =>
  label ?? [source.workspace, source.commit?.slice(0, 7) ?? "uncommitted", ...(source.date ? [source.date.slice(0, 10)] : [])].join(" · ");

/** The `<svg>` open tag, embedded fonts and background every picture starts with. */
export const opening = (width: number, height: number, ground: string, defs: string) => [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT_FAMILY}, sans-serif">`,
  `<style>${FONTS.map((f) => `@font-face{font-family:"${FONT_FAMILY}";font-weight:${f.weight};src:url(data:font/ttf;base64,${f.base64}) format("truetype")}`).join("")}</style>`,
  `<defs>${defs}</defs>`,
  `<rect width="${width}" height="${height}" fill="${ground}"/>`,
];

/**
 * Draws a laid-out View as one SVG document in the viewer's Wayfinding Plate
 * look: the title and source line, the nodes and edges, and a key. It is a
 * pure function of its input, so the same View at the same commit always
 * gives the same bytes; it needs no DOM, and runs in Node and the browser alike.
 * Nothing in it is faded: what a Lens leaves out steps back to solid faint colours.
 */
export function renderSvg({ bundle, view, layout, source, theme = "light", label }: RenderInput): string {
  const c = PALETTES[theme];
  const drawing = structuralDrawing(view, bundle);
  const boxes = new Map(layout.nodes.map((n) => [n.id, n]));
  const box = (n: ViewNode) => drawing.boxes.get(n.id)!;
  const rows = new Set(drawing.key.map((r) => r.row));

  const title = view.title;
  const subtitle = sourceLine(source, label);
  const key = drawKey(c, drawing.key);
  const width = Math.ceil(Math.max(layout.width, key.width, textWidth(title, 20, 700), textWidth(subtitle, 12)) + 2 * PAD);
  const height = Math.ceil(HEADER + layout.height + PAD + KEY);

  const depth = (n: ViewNode): number => (n.parent === null ? 0 : 1 + depth(view.nodes.find((p) => p.id === n.parent)!));
  const byDepth = view.nodes.map((n) => ({ n, d: depth(n) })).sort((a, b) => a.d - b.d).map(({ n }) => n);
  const ring = view.lens !== undefined && "team" in view.lens;
  /** What a box is drawn on: its nearest enclosing Target's Target Depth ground, else the canvas. */
  const groundOf = (b: DrawnBox): string => {
    const parent = b.node.parent === null ? undefined : drawing.boxes.get(b.node.parent)!;
    return parent === undefined ? c.ground : (targetGround(c, parent) ?? groundOf(parent));
  };
  let clips = 0;
  const drawn = (n: ViewNode) => (box(n).container ? drawContainer(c, box(n), boxes.get(n.id)!, groundOf(box(n))) : drawNode(c, box(n), boxes.get(n.id)!, ring, `clip-${clips++}`));

  return [
    ...opening(width, height, c.ground, `${marker("arrow", c.edge)}${rows.has("bidirectional") ? startMarkers(c, view.lens !== undefined) : ""}${view.lens ? marker("arrow-faint", c["edge-faint"]) + marker("arrow-lit", c.ink) : ""}${brokerPattern(c)}`),
    text(PAD, 34, title, { size: 20, fill: c.ink, weight: 700 }),
    text(PAD, 56, subtitle, { size: 12, fill: c.muted }),
    `<g transform="translate(${PAD},${HEADER})">`,
    ...byDepth.filter((n) => box(n).container).map(drawn),
    ...layout.edges.map((e) => drawEdge(c, e, drawing.edges.get(edgeId(e))!)),
    ...layout.edges.map((e) => drawLabel(c, e)),
    ...byDepth.filter((n) => !box(n).container).map(drawn),
    `</g>`,
    `<g transform="translate(${PAD},${fmt(HEADER + layout.height + PAD)})">`,
    ...key.parts,
    `</g>`,
    `</svg>`,
    "",
  ].join("\n");
}

const startMarkers = (c: Palette, lens: boolean) =>
  marker("arrow-start", c.edge, "auto-start-reverse") + (lens ? marker("arrow-faint-start", c["edge-faint"], "auto-start-reverse") + marker("arrow-lit-start", c.ink, "auto-start-reverse") : "");

const marker = (id: string, fill: string, orient = "auto") =>
  `<marker id="${id}" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="${orient}"><path d="M0,0 L10,5 L0,10 z" fill="${fill}"/></marker>`;

/** A broker's vertical stripes, drawn as a band along the box's base. */
const brokerPattern = (c: Palette) => `<pattern id="broker" width="8" height="9" patternUnits="userSpaceOnUse"><rect x="4" width="4" height="9" fill="${c.edge}"/></pattern>`;

/** A rectangle with its own radius per corner (top-left, top-right, bottom-right, bottom-left), as a path. */
function shape(x: number, y: number, w: number, h: number, [tl, tr, br, bl]: [number, number, number, number]): string {
  const arc = (r: number, x2: number, y2: number) => (r ? `A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(x2)},${fmt(y2)} ` : "");
  return (
    `M${fmt(x + tl)},${fmt(y)} L${fmt(x + w - tr)},${fmt(y)} ${arc(tr, x + w, y + tr)}` +
    `L${fmt(x + w)},${fmt(y + h - br)} ${arc(br, x + w - br, y + h)}` +
    `L${fmt(x + bl)},${fmt(y + h)} ${arc(bl, x, y + h - bl)}` +
    `L${fmt(x)},${fmt(y + tl)} ${arc(tl, x + tl, y)}Z`
  );
}

/** A reversed Team code tile with the Team colour as its leading band, its right edge at `right`. */
export function codeTile(c: Palette, team: TeamStyle, right: number, top: number): string {
  const w = textWidth(team.code, 10, 700) + 16;
  const x = right - w;
  return [
    `<rect x="${fmt(x)}" y="${fmt(top)}" width="${fmt(w)}" height="16" fill="${c["code-bg"]}"/>`,
    `<rect x="${fmt(x)}" y="${fmt(top)}" width="5" height="16" fill="${team.color}"/>`,
    text(x + 10, top + 12, team.code, { size: 10, fill: c["code-fg"], weight: 700 }),
  ].join("");
}

/** How a node's Lens mark changes its frame, fill and text, as the viewer's `.arc-dim`, `.arc-side-*`, `.arc-hit` and `.arc-ringed` do. */
interface Look {
  frame: string;
  fill: string;
  name: string;
  sub: string;
  /** The left edge's colour: the Team's, unless the mark recolours the whole frame. */
  edge: string | undefined;
  /** A ring outside the frame: the lens origin's yellow, or the Team lens's Team colour. */
  ring?: string;
  /** Downstream's double frame. */
  double?: boolean;
}

function look(c: Palette, n: ViewNode, fill: string, team: TeamStyle | undefined, ringLens: boolean): Look {
  const plain: Look = { frame: c.ink, fill, name: c.ink, sub: c.muted, edge: team?.color ?? c.ink };
  const mark = n.mark;
  if (!mark) return plain;
  if (!mark.hit) return { frame: c.line, fill: c.ground, name: c.faint, sub: c.faint, edge: c.line };
  if (ringLens) return { ...plain, fill: c.paper, ring: team?.color ?? c.ink };
  if (mark.side === "origin") return { ...plain, fill: c.herebg, edge: c.ink, ring: c.here };
  if (mark.side === "upstream") return { ...plain, frame: c.up, fill: c.upbg, edge: c.up };
  if (mark.side === "downstream") return { ...plain, frame: c.down, fill: c.downbg, edge: c.down, double: true };
  return { ...plain, frame: c.path, fill: c.pathbg, edge: c.path };
}

/** An impact badge on a node's top edge: the origin, or the side and distance from it; a bare distance on a path lens. */
function badge(c: Palette, n: ViewNode, box: LaidOutNode): string[] {
  const mark = n.mark;
  if (mark?.distance === undefined) return [];
  const words = mark.side === "origin" ? "ORIGIN" : mark.side ? `${mark.side.toUpperCase()} ${mark.distance}` : String(mark.distance);
  const w = textWidth(words, 10, 700) + 12;
  const x = box.x + box.width - 36 - w;
  const y = box.y - 10;
  const [fill, ink, frame] = mark.side === "origin" ? [c.here, c["on-here"], c.ink] : mark.side === "upstream" ? [c.up, c.paper, undefined] : mark.side === "downstream" ? [c.down, c.paper, undefined] : [c.paper, c.ink, c.ink];
  return [
    `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="16" fill="${fill}"${frame ? ` stroke="${frame}" stroke-width="${FRAME}"` : ""}/>`,
    text(x + 6, y + 12, words, { size: 10, fill: ink, weight: 700 }),
  ];
}

function drawNode(c: Palette, { node: n, type, team, chip, sublabel }: DrawnBox, box: LaidOutNode, ringLens: boolean, clip: string): string {
  const { x, y, width: w, height: h } = box;
  const system = n.kind === "system";
  const l = look(c, n, system ? c.tint : c.paper, team, ringLens);
  const r = n.kind === "person" ? Math.min(36, h / 2) : 0;
  const d = shape(x, y, w, h, n.kind === "person" ? [r, r, r, r] : type === "datastore" ? [0, 0, 12, 12] : [0, 0, 0, 0]);
  const dash = n.external ? ` stroke-dasharray="6 4"` : "";
  const frameWidth = system ? 2 : FRAME;
  const tileWidth = team ? textWidth(team.code, 10, 700) + 16 + 8 : 0;
  const chipRoom = chip === undefined ? 0 : chipWidth(chip) + 8;
  const left = x + EDGE + (n.kind === "person" ? 12 : 8);
  const right = n.kind === "person" ? x + w - 16 : x + w - 10;
  const room = right - left - tileWidth - chipRoom;
  const [first, rest] = namesTwoLines(n) ? wrap(n.name, 13, room, 700) : [cut(n.name, 13, room, 700), ""];
  const shift = rest ? NAME_LINE : 0;
  const mid = y + (h - shift) / 2;
  return [
    `<g>`,
    ...(chip === undefined ? [] : stack(l, x, y, w, h)),
    ...(l.ring ? [`<path d="${shape(x - 4, y - 4, w + 8, h + 8, r ? [r + 4, r + 4, r + 4, r + 4] : type === "datastore" ? [0, 0, 16, 16] : [0, 0, 0, 0])}" fill="${l.ring}"/>`] : []),
    `<clipPath id="${clip}"><path d="${d}"/></clipPath>`,
    `<path d="${d}" fill="${l.fill}"/>`,
    ...(type === "broker" ? [`<rect x="${fmt(x)}" y="${fmt(y + h - 9 - (l.double ? 3 : 0))}" width="${fmt(w)}" height="9" fill="url(#broker)" clip-path="url(#${clip})"/>`] : []),
    `<path d="${d}" fill="none" stroke="${l.frame}" stroke-width="${frameWidth}"${dash}/>`,
    ...(l.double ? [`<path d="${shape(x + 3, y + 3, w - 6, h - 6, [0, 0, type === "datastore" ? 9 : 0, type === "datastore" ? 9 : 0])}" fill="none" stroke="${l.frame}" stroke-width="${FRAME}"/>`] : []),
    `<rect x="${fmt(x - 1)}" y="${fmt(y - 1)}" width="${EDGE + 1}" height="${fmt(h + 2)}" fill="${l.edge}" clip-path="url(#${clip})"/>`,
    text(left, mid - 4, first, { size: 13, fill: l.name, weight: 700 }),
    ...(rest ? [text(left, mid - 4 + NAME_LINE, cut(rest, 13, room, 700), { size: 13, fill: l.name, weight: 700 })] : []),
    text(left, mid + 13 + shift, cut(sublabel, 11, right - left), { size: 11, fill: l.sub }),
    ...(team ? [codeTile(c, team, right, y + 8)] : []),
    ...(chip === undefined ? [] : [countChip(c, l, chip, right - tileWidth, y + 8)]),
    ...badge(c, n, box),
    ...(n.mark?.hit && n.collapsed ? [`<rect x="${fmt(x + w - 42)}" y="${fmt(y + h - 18)}" width="10" height="10" fill="${c.ink}" stroke="${c.paper}" stroke-width="2"/>`] : []),
    `</g>`,
  ].join("");
}

/** How far each copy behind a scaled Deployment sits from the one in front, down and to the right. */
export const STACK_OFFSET = 5;

/** A scaled Deployment's two copies behind its box, back to front, each framed like the box. */
function stack(l: Look, x: number, y: number, w: number, h: number): string[] {
  return [2, 1].map((i) => `<rect x="${fmt(x + i * STACK_OFFSET)}" y="${fmt(y + i * STACK_OFFSET)}" width="${fmt(w)}" height="${fmt(h)}" fill="${l.fill}" stroke="${l.frame}" stroke-width="${FRAME}"/>`);
}

/** A scaled Deployment's count chip, `×3` or `2–10`, framed in ink, its right edge at `right`. */
function countChip(c: Palette, l: Look, chip: string, right: number, top: number): string {
  const w = chipWidth(chip);
  const x = right - w;
  return [
    `<rect x="${fmt(x)}" y="${fmt(top)}" width="${fmt(w)}" height="16" fill="${c.paper}" stroke="${l.frame}" stroke-width="1"/>`,
    text(x + 6, top + 12, chip, { size: 10, fill: l.name, weight: 700 }),
  ].join("");
}

/** A Deployment Target's Target Depth ground; undefined for any other box. */
function targetGround(c: Palette, b: DrawnBox): string | undefined {
  return b.targetDepth === undefined ? undefined : c[`target-${targetStep(b.targetDepth)}`];
}

/**
 * An open box: a quiet line frame on the open-box tint (flattened onto `under`,
 * what it sits on), its head row at the top: its name and sub-label. A
 * Deployment Target is a quiet frame on its Target Depth ground.
 */
function drawContainer(c: Palette, drawn: DrawnBox, box: LaidOutNode, under: string): string {
  const { node: n, team, sublabel, targetDepth } = drawn;
  const { x, y, width: w, height: h } = box;
  const target = targetDepth !== undefined;
  const ground = targetGround(c, drawn);
  const dimmed = n.mark && !n.mark.hit;
  const frame = n.external ? c.ink : c.line;
  const fill = ground ?? (dimmed ? "none" : flatten(c.container, under));
  const dash = n.external ? ` stroke-dasharray="6 4"` : "";
  const tileWidth = team ? textWidth(team.code, 10, 700) + 16 + 8 : 0;
  const left = x + (target ? 12 : EDGE + 10);
  return [
    `<g>`,
    `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}" stroke="${frame}" stroke-width="${FRAME}"${dash}/>`,
    ...(target ? [] : [`<rect x="${fmt(x - FRAME / 2)}" y="${fmt(y - FRAME / 2)}" width="${EDGE}" height="${fmt(h + FRAME)}" fill="${frame}"/>`]),
    text(left, y + 22, cut(`${n.name} · ${sublabel}`, 13, x + w - 10 - left - tileWidth, 700), { size: 13, fill: dimmed ? c.faint : c.ink, weight: 700 }),
    ...(team ? [codeTile(c, team, x + w - 10, y + 9)] : []),
    ...badge(c, n, box),
    `</g>`,
  ].join("");
}

/** A Relationship line, or a Network Connection (a plain line): lit in ink by a Lens, stepped back to a solid fainter stroke when the Lens misses it. */
function drawEdge(c: Palette, edge: LaidOutEdge, { kind, head, tail }: DrawnEdge): string {
  const { points } = edge;
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${fmt(p.x)},${fmt(p.y)}`).join(" ");
  if (!head) return `<path d="${d}" fill="none" stroke="${c.edge}" stroke-width="${FRAME}"/>`;
  const dash = kind === "event" ? ` stroke-dasharray="${EDGE_STYLE.event.dash}"` : "";
  const markers = (id: string) => ` marker-end="url(#${id})"${tail ? ` marker-start="url(#${id}-start)"` : ""}`;
  if (edge.lit) return `<path d="${d}" fill="none" stroke="${c.ink}" stroke-width="2.5"${dash}${markers("arrow-lit")}/>`;
  if (edge.lit === false) return `<path d="${d}" fill="none" stroke="${c["edge-faint"]}" stroke-width="${FRAME}"${dash}${markers("arrow-faint")}/>`;
  return `<path d="${d}" fill="none" stroke="${c.edge}" stroke-width="${FRAME}"${dash}${markers("arrow")}/>`;
}

/** An edge's label on a square patch of ground over its line: the title in ink, the detail muted; both faint when a Lens misses the edge. */
function drawLabel(c: Palette, { labelBox: box, lit }: LaidOutEdge): string {
  if (!box) return "";
  const mid = box.x + box.width / 2;
  const top = box.y + LABEL_PAD.y;
  const titleLine = box.title ? LABEL_TITLE.line : 0;
  return [
    `<g>`,
    `<rect x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.width)}" height="${fmt(box.height)}" fill="${c.ground}"/>`,
    ...(box.title ? [text(mid, top + 11, box.title, { size: LABEL_TITLE.size, fill: lit === false ? c.faint : c.ink, anchor: "middle" })] : []),
    ...(box.detail ? [text(mid, top + titleLine + 9.5, box.detail, { size: LABEL_DETAIL.size, fill: lit === false ? c.faint : c.muted, anchor: "middle" })] : []),
    `</g>`,
  ].join("");
}

/** The key: a swatch and its words for each of the View's Key rows. */
function drawKey(c: Palette, rows: KeyRow[]): { parts: string[]; width: number } {
  const parts: string[] = [];
  let x = 0;
  const label = (s: string) => {
    parts.push(text(x, 16, s, { size: 11, fill: c.muted }));
    x += textWidth(s, 11) + 24;
  };
  const swatch = (attrs: string) => {
    parts.push(`<rect x="${fmt(x)}" y="4" width="28" height="16" ${attrs}/>`);
    x += 36;
  };
  const draw = (r: KeyRow) => {
    switch (r.row) {
      case "team":
        parts.push(codeTile(c, { code: "ABC", color: c.muted }, x + textWidth("ABC", 10, 700) + 16, 4));
        x += textWidth("ABC", 10, 700) + 24;
        return;
      case "external":
        return swatch(`fill="${c.paper}" stroke="${c.ink}" stroke-width="${FRAME}" stroke-dasharray="6 4"`);
      case "broker":
        parts.push(`<rect x="${fmt(x)}" y="4" width="28" height="16" fill="${c.paper}"/><rect x="${fmt(x)}" y="15" width="28" height="5" fill="url(#broker)"/><rect x="${fmt(x)}" y="4" width="28" height="16" fill="none" stroke="${c.ink}" stroke-width="${FRAME}"/>`);
        x += 36;
        return;
      case "call":
        parts.push(`<path d="M${fmt(x)},12 H${fmt(x + 22)}" stroke="${c.edge}" stroke-width="${FRAME}" marker-end="url(#arrow)"/>`);
        x += 36;
        return;
      case "event":
        parts.push(`<path d="M${fmt(x)},12 H${fmt(x + 28)}" stroke="${c.edge}" stroke-width="${FRAME}" stroke-dasharray="${EDGE_STYLE.event.dash}"/>`);
        x += 36;
        return;
      case "bidirectional":
        parts.push(`<path d="M${fmt(x + 6)},12 H${fmt(x + 22)}" stroke="${c.edge}" stroke-width="${FRAME}" marker-start="url(#arrow-start)" marker-end="url(#arrow)"/>`);
        x += 36;
        return;
      case "scaled":
        for (const i of [2, 1, 0]) parts.push(`<rect x="${fmt(x + i * 3)}" y="${fmt(1 + i * 3)}" width="22" height="12" fill="${c.paper}" stroke="${c.ink}" stroke-width="${FRAME}"/>`);
        x += 36;
        return;
      case "origin":
        return swatch(`fill="${c.herebg}" stroke="${c.here}" stroke-width="2.5"`);
      case "upstream":
        return swatch(`fill="${c.up}"`);
      case "downstream":
        return swatch(`fill="${c.down}"`);
      case "lens":
        // An impact Lens's swatches are its own rows, just before.
        if ("team" in r.lens) swatch(`fill="${c.paper}" stroke="${c.muted}" stroke-width="3"`);
        else if ("path" in r.lens) swatch(`fill="${c.pathbg}" stroke="${c.path}" stroke-width="${FRAME}"`);
    }
  };
  for (const r of rows) {
    draw(r);
    label(r.label);
  }
  return { parts, width: x - 24 };
}
