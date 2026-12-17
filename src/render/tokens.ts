/**
 * The diagram palette: the Wayfinding Plate tokens (DESIGN.md) that a drawn
 * View uses, in light and in "Night shift" dark. This is the one source for
 * `renderSvg` and `renderSequenceSvg`; the viewer's CSS custom properties of
 * the same names in `viewer/src/styles/tokens.css` are checked against it by
 * `test/render/tokens.test.ts`, so the export and the viewer can't drift.
 */
export const themes = ["light", "dark"] as const;
export type Theme = (typeof themes)[number];

/** Each token by its CSS custom property name, without the leading `--`. */
export interface Palette {
  /** The canvas: the pale stone ground the map sits on. */
  ground: string;
  /** Nodes, headers, the key. */
  paper: string;
  /** Station Slate: text and every 1.5px frame. */
  ink: string;
  muted: string;
  faint: string;
  /** Quiet frames: Deployment Targets and stepped-back nodes. */
  line: string;
  /** Hairlines. */
  rule: string;
  /** A collapsed System's fill, activation bars. */
  tint: string;
  /** Wayfinding Yellow: the lens origin ring, and nothing decorative. */
  here: string;
  /** Text on the yellow. */
  "on-here": string;
  herebg: string;
  "code-bg": string;
  "code-fg": string;
  /** Upstream Rust and Downstream Blue: the Impact lens sides. */
  up: string;
  upbg: string;
  down: string;
  downbg: string;
  /** Path Violet: a path lens. */
  path: string;
  pathbg: string;
  /** Relationship lines and the broker band. */
  edge: string;
  /** A stepped-back edge: solid, fainter, never faded or dashed. */
  "edge-faint": string;
  /** The guide-sign panels (DESIGN.md Cards): a collapsed Element's fill by kind; Component is the one light panel, with ink text. */
  "k-person": string;
  "k-system": string;
  "k-service": string;
  "k-component": string;
  "k-external": string;
  /** Text and the Team code tile on a filled panel. */
  "on-k": string;
  /** An open box's frame and head label by kind: the panel colour in light, a brighter step of it in dark so it holds 3:1 on the ground. */
  "kl-system": string;
  "kl-service": string;
  "kl-external": string;
  /** An open box's translucent wash by kind, as the viewer's CSS writes it. */
  "wash-system": string;
  "wash-service": string;
  "wash-external": string;
  /** A broker's stripes on a filled panel, translucent white. */
  stripe: string;
  /** A card's foot band over its panel: black on the dark panels, ink on the light ones. */
  band: string;
  "band-light": string;
  /** An External card's hatch stripes, translucent white. */
  hatch: string;
  /** Target Depth grounds: a Deployment Target's fill, one step off its parent's per nesting level (see `targetStep`). */
  "target-1": string;
  "target-2": string;
  "target-3": string;
}

/** How many Target Depth grounds there are; Targets nested deeper reuse the last. */
export const TARGET_STEPS = 3;

/** The Target Depth ground a Deployment Target at `depth` (1 for an outermost Target) draws on: 1 to `TARGET_STEPS`. */
export function targetStep(depth: number): 1 | 2 | 3 {
  return Math.min(Math.max(depth, 1), TARGET_STEPS) as 1 | 2 | 3;
}

export const PALETTES: Record<Theme, Palette> = {
  light: {
    ground: "#f3f4f1",
    paper: "#ffffff",
    ink: "#1c2633",
    muted: "#4f5966",
    faint: "#616a76",
    line: "#c4c9c1",
    rule: "#e2e4df",
    tint: "#e8eae5",
    here: "#ffc629",
    "on-here": "#1c2633",
    herebg: "#fff4cc",
    "code-bg": "#1c2633",
    "code-fg": "#ffffff",
    up: "#a4461a",
    upbg: "#fbeee6",
    down: "#1d5fa8",
    downbg: "#e8f0fa",
    path: "#5b3aa8",
    pathbg: "#efeaf9",
    edge: "#5b6573",
    "edge-faint": "#80878f",
    "k-person": "#1c2633",
    "k-system": "#14674b",
    "k-service": "#1f5aa6",
    "k-component": "#a9c6ec",
    "k-external": "#5d6670",
    "on-k": "#ffffff",
    "kl-system": "#14674b",
    "kl-service": "#1f5aa6",
    "kl-external": "#59626c",
    "wash-system": "rgba(20, 103, 75, 0.08)",
    "wash-service": "rgba(31, 90, 166, 0.08)",
    "wash-external": "rgba(104, 113, 123, 0.1)",
    stripe: "rgba(255, 255, 255, 0.28)",
    band: "rgba(0, 0, 0, 0.18)",
    "band-light": "rgba(28, 38, 51, 0.07)",
    hatch: "rgba(255, 255, 255, 0.05)",
    "target-1": "#ebede8",
    "target-2": "#e2e5df",
    "target-3": "#d9ddd6",
  },
  dark: {
    ground: "#10151c",
    paper: "#18202a",
    ink: "#e6eaef",
    muted: "#a9b2bd",
    faint: "#8f99a5",
    line: "#36414f",
    rule: "#252e3a",
    tint: "#232c38",
    here: "#ffc629",
    "on-here": "#10151c",
    herebg: "#3a3216",
    "code-bg": "#e6eaef",
    "code-fg": "#10151c",
    up: "#f0925f",
    upbg: "#3a2419",
    down: "#78aef5",
    downbg: "#172a45",
    path: "#b79cff",
    pathbg: "#2a2142",
    edge: "#8f99a5",
    "edge-faint": "#646d78",
    "k-person": "#2a3a52",
    "k-system": "#1b7a59",
    "k-service": "#2c67b5",
    "k-component": "#385374",
    "k-external": "#4a5360",
    "on-k": "#ffffff",
    "kl-system": "#4fc194",
    "kl-service": "#78aef5",
    "kl-external": "#a9b2bd",
    "wash-system": "rgba(79, 193, 148, 0.14)",
    "wash-service": "rgba(120, 174, 245, 0.14)",
    "wash-external": "rgba(169, 178, 189, 0.14)",
    stripe: "rgba(255, 255, 255, 0.28)",
    band: "rgba(0, 0, 0, 0.18)",
    "band-light": "rgba(230, 234, 239, 0.07)",
    hatch: "rgba(255, 255, 255, 0.05)",
    "target-1": "#0d1117",
    "target-2": "#0a0d12",
    "target-3": "#06080c",
  },
};

/**
 * `rgba(r, g, b, a)` painted over a solid hex colour, as one solid hex. The
 * export flattens the open-box tint onto the ground this way, so no element
 * in it carries an opacity below 1.
 */
export function flatten(rgba: string, under: string): string {
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(rgba);
  if (!m) return rgba;
  const alpha = Number(m[4]);
  const base = [1, 3, 5].map((i) => parseInt(under.slice(i, i + 2), 16));
  return `#${[m[1], m[2], m[3]].map((c, i) => Math.round(Number(c) * alpha + base[i]! * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

/** `colour` (a hex) at `alpha` over the solid hex `under`, as one solid hex: a card's quieter text, flattened for the export. */
export function tone(colour: string, alpha: number, under: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  return flatten(`rgba(${r}, ${g}, ${b}, ${alpha})`, under);
}

/** The opacity of a card's kind word and description over its panel; `.arc-kind-word` and `.arc-desc` in the viewer's canvas.css match. */
export const QUIET = { kind: 0.9, description: 0.94 };
