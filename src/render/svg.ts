import { EDGE_STYLE, edgeId, type ResolvedView, type ViewNode } from "../core/views/index.ts";
import type { Bundle } from "../schema/bundle.ts";
import { FONT_FAMILY, FONTS } from "./font.ts";
import { chipWidth, LABEL_DETAIL, LABEL_PAD, LABEL_TITLE, labelHolders, NAME_LINE, NAME_SIZE, namesTwoLines, type Layout, type LaidOutEdge, type LaidOutNode } from "./layout.ts";
import { structuralDrawing, type DrawnBox, type DrawnEdge, type KeyRow } from "./structural.ts";
import type { TeamStyle } from "./teams.ts";
import { cut, fmt, text, textWidth, wrap } from "./text.ts";
import { flatten, PALETTES, QUIET, targetStep, tone, type Palette, type Theme } from "./tokens.ts";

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
/** A card's side padding and its foot band's height. */
const CARD_PAD = 14;
const BAND = 26;
/** The Team swatch beside a code tile's letters. */
const SWATCH = 5;
/** Letter-spacing of a kind word (0.08em at 10px) and of a Team code (0.06em at 10px). */
const KIND_SPACING = 0.8;
const CODE_SPACING = 0.6;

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
    ...opening(width, height, c.ground, `${marker("arrow", c.edge)}${rows.has("bidirectional") ? startMarkers(c, view.lens !== undefined) : ""}${view.lens ? marker("arrow-faint", c["edge-faint"]) + marker("arrow-lit", c.ink) : ""}${stripes("key-broker", flatten(c.stripe, c["k-service"]))}${rows.has("external") ? hatch("key-hatch", flatten(c.hatch, c["k-external"])) : ""}`),
    text(PAD, 34, title, { size: 20, fill: c.ink, weight: 700 }),
    text(PAD, 56, subtitle, { size: 12, fill: c.muted }),
    `<g transform="translate(${PAD},${HEADER})">`,
    ...byDepth.filter((n) => box(n).container).map(drawn),
    ...layout.edges.map((e) => drawEdge(c, e, drawing.edges.get(edgeId(e))!)),
    ...layout.edges.map((e) => {
      const holder = e.labelBox && labelHolders(layout.nodes, e.labelBox).at(-1);
      return drawLabel(c, e, holder ? containerFill(c, drawing.boxes.get(holder)!, groundOf(drawing.boxes.get(holder)!)) : c.ground);
    }),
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

/** A broker's vertical stripes in `colour`, drawn as a band along the box's base. */
const stripes = (id: string, colour: string) => `<pattern id="${id}" width="8" height="9" patternUnits="userSpaceOnUse"><rect x="4" width="4" height="9" fill="${colour}"/></pattern>`;

/** An External card's diagonal hatch in `colour`: 7px stripes at 135 degrees. */
const hatch = (id: string, colour: string) => `<pattern id="${id}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect x="7" width="7" height="14" fill="${colour}"/></pattern>`;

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

/** A Team code tile's width, with a swatch `band` wide. */
const tileWidth = (code: string, band: number) => textWidth(code, 10, 700) + code.length * CODE_SPACING + band + 11;

/** A Team code tile, its right edge at `right`: the Team colour as a leading swatch, the code reversed beside it. */
export function codeTile(c: Palette, team: TeamStyle, right: number, top: number, { bg = c["code-bg"], fg = c["code-fg"], band = 5 } = {}): string {
  const w = tileWidth(team.code, band);
  const x = right - w;
  return [
    `<rect x="${fmt(x)}" y="${fmt(top)}" width="${fmt(w)}" height="16" fill="${bg}"/>`,
    `<rect x="${fmt(x)}" y="${fmt(top)}" width="${band}" height="16" fill="${team.color}"/>`,
    text(x + band + 5, top + 12, team.code, { size: 10, fill: fg, weight: 700, spacing: CODE_SPACING }),
  ].join("");
}

/** How a node's Lens mark changes its panel, text and rings, as the viewer's `.arc-dim`, `.arc-side-*`, `.arc-hit` and `.arc-ringed` do. */
interface Look {
  fill: string;
  /** Name, technology and the Team tile's ground. */
  on: string;
  /** The kind word and the description, quieter than the name. */
  kindWord: string;
  desc: string;
  /** The foot band's tint. */
  band: string;
  stripe: string;
  /** An External card's hatch stripes over its fill. */
  hatch: string | undefined;
  /** A quiet frame on a card a Lens steps back to the ground, which would otherwise vanish. */
  frame: string | undefined;
  /** Rings outside the panel, outermost first, each `d` px out from its edge: a Lens's mark, drawn behind the panel. */
  rings: { d: number; color: string }[];
}

/** A card's colours on `fill`, its text `on`: the kind word and the description quieter (QUIET), the band tint over the fill. */
function paint(c: Palette, fill: string, on: string, band: string): Omit<Look, "stripe" | "hatch" | "frame" | "rings"> {
  return { fill, on, kindWord: tone(on, QUIET.kind, fill), desc: tone(on, QUIET.description, fill), band: flatten(band, fill) };
}

/** A card's panel token by node kind; an External card is `k-external` whatever its kind. */
const PANEL = { person: "k-person", system: "k-system", service: "k-service", deployment: "k-service", component: "k-component", target: "k-component" } as const;

function look(c: Palette, n: ViewNode, team: TeamStyle | undefined, ringLens: boolean): Look {
  const light = n.kind === "component" || n.kind === "target";
  const fill = c[n.external && !light ? "k-external" : PANEL[n.kind]];
  const plain: Look = { ...paint(c, fill, light ? c.ink : c["on-k"], light ? c["band-light"] : c.band), stripe: light ? c.edge : flatten(c.stripe, fill), hatch: n.external ? flatten(c.hatch, fill) : undefined, frame: undefined, rings: [] };
  const mark = n.mark;
  if (!mark) return plain;
  if (!mark.hit) return { ...paint(c, c.ground, c.faint, c["band-light"]), stripe: c["edge-faint"], hatch: undefined, frame: c.line, rings: [] };
  if (ringLens) return { ...plain, rings: [{ d: 4, color: team?.color ?? c.ink }] };
  if (mark.side === "origin") return { ...plain, rings: [{ d: 6, color: c.here }, { d: 2, color: c.ink }] };
  if (mark.side === "upstream") return { ...plain, rings: [{ d: 4, color: c.up }] };
  if (mark.side === "downstream") return { ...plain, rings: [{ d: 6, color: c.down }, { d: 3, color: c.ground }] };
  return { ...plain, rings: [{ d: 4, color: c.path }] };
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

/** A description in at most `max` lines of `room` px, the last one cut with an ellipsis. */
function describe(description: string, max: number, room: number): string[] {
  const out: string[] = [];
  let rest = description;
  while (rest && out.length < max - 1) {
    const [first, more] = wrap(rest, 12, room);
    out.push(first);
    rest = more;
  }
  return rest ? [...out, cut(rest, 12, room)] : out;
}

function drawNode(c: Palette, { node: n, kind, type, team, chip, sublabel, description }: DrawnBox, box: LaidOutNode, ringLens: boolean, clip: string): string {
  const { x, y, width: w, height: h } = box;
  const l = look(c, n, team, ringLens);
  const person = n.kind === "person";
  // A Person is round all over and has no foot band: its description sits at the base. A datastore has a rounded base, which its band follows.
  const radii = (grow: number): [number, number, number, number] => {
    const r = Math.max(0, (person ? 20 : 0) + grow);
    const b = Math.max(0, type === "datastore" ? 16 + grow : r);
    return [r, r, b, b];
  };
  const d = shape(x, y, w, h, radii(0));
  const pad = person ? 15 : CARD_PAD;
  const top = y + (person ? 13 : 12);
  const left = x + pad;
  const right = x + w - pad;
  const room = right - left;
  const bandTop = y + h - BAND;
  const tile = team ? codeTile(c, team, right, top, { bg: l.on, fg: l.fill, band: SWATCH }) : "";
  const tileRoom = team ? tileWidth(team.code, SWATCH) + 8 : 0;
  // The band's technology runs from the card's padding to 8px short of its right edge, less the count chip and a 4px gap.
  const techRoom = w - CARD_PAD - 8 - (chip === undefined ? 0 : chipWidth(chip) + 4);
  const word = cut(kind.toUpperCase(), 10, room - tileRoom - KIND_SPACING * kind.length, 700);
  const two = namesTwoLines(n);
  const [first, rest] = two ? wrap(n.name, NAME_SIZE, room, 700) : [cut(n.name, NAME_SIZE, room, 700), ""];
  const nameTop = top + 24;
  // A card's description is two lines, or one under a two-line name. A Person's sits at the base in three lines, or two under a
  // two-line name, one fewer with a count chip, which takes the base row's right end.
  const lines = describe(description, person ? (two ? 2 : 3) - (chip === undefined ? 0 : 1) : two ? 1 : 2, room);
  const descTop = person ? y + h - 12 - (chip === undefined ? 0 : 18) - 16 * lines.length : nameTop + (two ? 2 * NAME_LINE : NAME_LINE) + 3;
  const band = shape(x, bandTop, w, BAND, [0, 0, ...radii(0).slice(2)] as [number, number, number, number]);
  return [
    `<g>`,
    ...(chip === undefined ? [] : stack(c, l, x, y, w, h)),
    ...l.rings.map((r) => `<path d="${shape(x - r.d, y - r.d, w + 2 * r.d, h + 2 * r.d, radii(r.d))}" fill="${r.color}"/>`),
    `<clipPath id="${clip}"><path d="${d}"/></clipPath>`,
    `<path d="${d}" fill="${l.fill}"/>`,
    ...(l.hatch ? [hatch(`${clip}-hatch`, l.hatch), `<path d="${d}" fill="url(#${clip}-hatch)"/>`] : []),
    ...(type === "broker"
      ? [`<pattern id="${clip}-stripes" width="8" height="8" patternUnits="userSpaceOnUse"><rect x="4" width="4" height="8" fill="${l.stripe}"/></pattern>`, `<path d="${band}" fill="url(#${clip}-stripes)"/>`]
      : person ? [] : [`<path d="${band}" fill="${l.band}"/>`]),
    ...(l.frame ? [`<path d="${shape(x + 0.75, y + 0.75, w - 1.5, h - 1.5, radii(-0.75))}" fill="none" stroke="${l.frame}" stroke-width="${FRAME}"/>`] : []),
    text(left, top + 11, word, { size: 10, fill: l.kindWord, weight: 700, spacing: KIND_SPACING }),
    ...(chip === undefined ? [] : [countChip(l, chip, person ? right : x + w - 8, person ? y + h - 28 : bandTop + 5)]),
    tile,
    text(left, nameTop + 15, first, { size: NAME_SIZE, fill: l.on, weight: 700 }),
    ...(rest ? [text(left, nameTop + 15 + NAME_LINE, cut(rest, NAME_SIZE, room, 700), { size: NAME_SIZE, fill: l.on, weight: 700 })] : []),
    ...lines.map((line, i) => text(left, descTop + 16 * i + 12, line, { size: 12, fill: l.desc })),
    // shortcut: Overpass Mono isn't embedded in the export, so the technology is set in Overpass Regular; embed the mono face if that matters.
    ...(sublabel && !person ? [text(left, y + h - 9, cut(sublabel, 11, techRoom), { size: 11, fill: l.on })] : []),
    ...badge(c, n, box),
    ...(n.mark?.hit && n.collapsed ? [`<rect x="${fmt(x + w - 26)}" y="${fmt(y + h - 18)}" width="10" height="10" fill="${l.on}" stroke="${l.fill}" stroke-width="2"/>`] : []),
    `</g>`,
  ].join("");
}

/** How far each copy behind a scaled Deployment sits from the one in front, down and to the right. */
export const STACK_OFFSET = 5;

/** A scaled Deployment's two copies behind its box, back to front, each a panel edged in the ground so the layers part. */
function stack(c: Palette, l: Look, x: number, y: number, w: number, h: number): string[] {
  return [2, 1].map((i) => `<rect x="${fmt(x + i * STACK_OFFSET)}" y="${fmt(y + i * STACK_OFFSET)}" width="${fmt(w)}" height="${fmt(h)}" fill="${l.fill}" stroke="${c.ground}" stroke-width="${FRAME}"/>`);
}

/** A scaled Deployment's count chip, `×3` or `2–10`, reversed on the panel, its right edge at `right`. */
function countChip(l: Look, chip: string, right: number, top: number): string {
  const w = chipWidth(chip);
  const x = right - w;
  return [
    `<rect x="${fmt(x)}" y="${fmt(top)}" width="${fmt(w)}" height="16" fill="none" stroke="${l.on}" stroke-width="1"/>`,
    text(x + 6, top + 12, chip, { size: 10, fill: l.on, weight: 700 }),
  ].join("");
}

/** A Deployment Target's Target Depth ground; undefined for any other box. */
function targetGround(c: Palette, b: DrawnBox): string | undefined {
  return b.targetDepth === undefined ? undefined : c[`target-${targetStep(b.targetDepth)}`];
}

/** An open box's frame and head label colour, and its wash, by kind; a Deployment Target has neither (its Target Depth ground and a quiet frame instead). */
function openLook(c: Palette, n: ViewNode): { frame: string; wash: string } {
  const key = n.external ? "external" : n.kind === "system" ? "system" : "service";
  return { frame: c[`kl-${key}`], wash: c[`wash-${key}`] };
}

/**
 * An open box: a frame in its kind's colour on a light wash of it (flattened onto `under`,
 * what it sits on), its head row at the top: its name and kind, in the same colour. A
 * Deployment Target is a quiet frame on its Target Depth ground.
 */
function drawContainer(c: Palette, drawn: DrawnBox, box: LaidOutNode, under: string): string {
  const { node: n, team, kind, sublabel } = drawn;
  const { x, y, width: w, height: h } = box;
  const ground = targetGround(c, drawn);
  const dimmed = n.mark && !n.mark.hit;
  const look = openLook(c, n);
  const frame = ground || dimmed ? c.line : look.frame;
  const fill = ground || !dimmed ? containerFill(c, drawn, under) : "none";
  const dash = n.external && !ground ? ` stroke-dasharray="6 4"` : "";
  const tileRoom = team ? tileWidth(team.code, SWATCH) + 8 : 0;
  const left = x + 12;
  const ink = dimmed ? c.faint : ground ? c.ink : look.frame;
  const label = [n.name, [kind, sublabel].filter(Boolean).join(" · ")].join(" · ");
  return [
    `<g>`,
    `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}" stroke="${frame}" stroke-width="${FRAME}"${dash}/>`,
    text(left, y + 22, cut(label, 13, x + w - 10 - left - tileRoom, 700), { size: 13, fill: ink, weight: 700 }),
    ...(team ? [codeTile(c, team, x + w - 10, y + 9, { band: SWATCH })] : []),
    ...badge(c, n, box),
    `</g>`,
  ].join("");
}

/** What an open box shows inside it: its Target Depth ground, its kind's wash flattened onto `under`, or `under` when a Lens misses it. */
function containerFill(c: Palette, drawn: DrawnBox, under: string): string {
  const ground = targetGround(c, drawn);
  if (ground) return ground;
  return drawn.node.mark && !drawn.node.mark.hit ? under : flatten(openLook(c, drawn.node).wash, under);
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

/** An edge's label on a square patch over its line, in `fill`, what the box it sits in shows: the title in ink, the detail muted; both faint when a Lens misses the edge. */
function drawLabel(c: Palette, { labelBox: box, lit }: LaidOutEdge, fill: string): string {
  if (!box) return "";
  const mid = box.x + box.width / 2;
  const top = box.y + LABEL_PAD.y;
  const titleLine = box.title ? LABEL_TITLE.line : 0;
  return [
    `<g>`,
    `<rect x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.width)}" height="${fmt(box.height)}" fill="${fill}"/>`,
    ...(box.title ? [text(mid, top + LABEL_TITLE.baseline, box.title, { size: LABEL_TITLE.size, fill: lit === false ? c.faint : c.ink, anchor: "middle" })] : []),
    ...(box.detail ? [text(mid, top + titleLine + LABEL_DETAIL.baseline, box.detail, { size: LABEL_DETAIL.size, fill: lit === false ? c.faint : c.muted, anchor: "middle" })] : []),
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
      case "team": {
        const tile = codeTile(c, { code: "ABC", color: c.muted }, 0, 4, { band: SWATCH });
        const w = tileWidth("ABC", SWATCH);
        parts.push(`<g transform="translate(${fmt(x + w)},0)">${tile}</g>`);
        x += w + 8;
        return;
      }
      case "external":
        parts.push(`<rect x="${fmt(x)}" y="4" width="28" height="16" fill="${c["k-external"]}"/><rect x="${fmt(x)}" y="4" width="28" height="16" fill="url(#key-hatch)"/>`);
        x += 36;
        return;
      case "broker":
        parts.push(`<rect x="${fmt(x)}" y="4" width="28" height="16" fill="${c["k-service"]}"/><g transform="translate(${fmt(x)},11)"><rect width="28" height="9" fill="url(#key-broker)"/></g>`);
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
        for (const i of [2, 1, 0]) parts.push(`<rect x="${fmt(x + i * 3)}" y="${fmt(1 + i * 3)}" width="22" height="12" fill="${c["k-service"]}" stroke="${c.ground}" stroke-width="${FRAME}"/>`);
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
