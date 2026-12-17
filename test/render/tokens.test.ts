import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load, nodeFileSystem, resolveView } from "../../src/core/index.ts";
import { layoutView, PALETTES, renderSequenceSvg, renderSvg, teamStyles, themes, type Theme } from "../../src/render/index.ts";
import { flatten, QUIET, tone } from "../../src/render/tokens.ts";

const css = await readFile(new URL("../../viewer/src/styles/tokens.css", import.meta.url), "utf8");
const canvasCss = await readFile(new URL("../../viewer/src/styles/canvas.css", import.meta.url), "utf8");

/** The custom properties a CSS block sets directly to a colour, by name. */
function declared(block: string): Map<string, string> {
  return new Map([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))\s*;/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}

/** The viewer's light tokens (the first `:root`) and its Night shift dark ones (`:root[data-theme="dark"]`). */
const viewer: Record<Theme, Map<string, string>> = {
  light: declared(/:root\s*\{([\s\S]*?)\n\}/.exec(css)![1]!),
  dark: declared(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/.exec(css)![1]!),
};

describe("the shared diagram palette", () => {
  it.each(themes)("matches the viewer's %s tokens, one for one", (theme) => {
    for (const [name, value] of Object.entries(PALETTES[theme])) expect([name, viewer[theme].get(name)]).toEqual([name, value.toLowerCase()]);
  });
});

/** WCAG contrast ratio of two solid hex colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("card text", () => {
  it("dims the kind word and description by the same opacities in the viewer as in the export", () => {
    const opacity = (selector: string) => Number(new RegExp(`\\n${selector.replace(".", "\\.")} \\{[^}]*?opacity: ([\\d.]+)`).exec(canvasCss)?.[1]);
    expect([opacity(".arc-kind-word"), opacity(".arc-desc")]).toEqual([QUIET.kind, QUIET.description]);
  });

  // A Lens's stepped-back card (faint on the ground) is left out: it is meant to recede.
  it.each(themes)("holds 4.5:1 for every text on every card fill in %s", (theme) => {
    const p = PALETTES[theme];
    const failures: string[] = [];
    const check = (what: string, text: string, under: string) => {
      const ratio = contrast(text, under);
      if (ratio < 4.5) failures.push(`${what}: ${ratio.toFixed(2)}`);
    };
    for (const k of ["k-person", "k-system", "k-service", "k-external", "k-component"] as const) {
      const fill = p[k];
      const light = k === "k-component";
      const on = light ? p.ink : p["on-k"];
      // An External card's text also sits on its lighter hatch stripes.
      for (const under of k === "k-external" ? [fill, flatten(p.hatch, fill)] : [fill]) {
        check(`${k} name`, on, under);
        check(`${k} kind word`, tone(on, QUIET.kind, under), under);
        check(`${k} description`, tone(on, QUIET.description, under), under);
      }
      // The Team tile and the toggle and way-in buttons are the panel colour on the text colour.
      check(`${k} Team tile and buttons`, fill, on);
      // The technology and the count chip sit on the foot band.
      check(`${k} technology on the band`, on, flatten(light ? p["band-light"] : p.band, fill));
    }
    expect(failures).toEqual([]);
  });
});

describe("the Component card", () => {
  // 1.25:1 is a step the eye catches on a flat panel; at 1.05:1 the card vanished into its Service (#530).
  it.each(themes)("holds 1.25:1 against every ground it can sit on in %s", (theme) => {
    const p = PALETTES[theme];
    const grounds = [p.ground, p["target-1"], p["target-2"], p["target-3"]];
    const open = [p["wash-system"], p["wash-service"], p["wash-external"]].map((w) => flatten(w, p.ground));
    const nested = [flatten(p["wash-service"], flatten(p["wash-system"], p.ground))];
    const failures = [...grounds, ...open, ...nested].filter((g) => contrast(p["k-component"], g) < 1.25);
    expect(failures).toEqual([]);
  });
});

/** Every Saved View of each example Workspace, drawn in both themes. */
describe.each(["big-bank", "kitchen-sink"])("exports of examples/%s", async (example) => {
  const root = join(import.meta.dirname, "../../examples", example, "archidocs");
  const { bundle } = await load({ fs: nodeFileSystem(), root, repoRoot: join(root, "..") });
  const source = { workspace: example, commit: null, date: null };
  const draw = async (id: string, theme: Theme) => {
    const view = resolveView(bundle, id)!;
    if (view.kind === "dynamic") return renderSequenceSvg({ bundle, view, source, theme });
    return renderSvg({ bundle, view, layout: await layoutView(view, view.direction ? { direction: view.direction } : {}), source, theme });
  };
  const teamColours = [...teamStyles(bundle).values()].map((t) => t.color);

  it("has Saved Views to draw", () => {
    expect(bundle.views.length).toBeGreaterThan(0);
  });

  it.each(themes)("draws every Saved View in %s with no element below full opacity, and only the theme's colours", async (theme) => {
    const p = PALETTES[theme];
    const grounds = [p.ground, p["target-1"], p["target-2"], p["target-3"]];
    const washes = [p["wash-system"], p["wash-service"], p["wash-external"]].flatMap((w) => grounds.map((g) => flatten(w, g)));
    const stripes = [p["k-person"], p["k-system"], p["k-service"], p["k-external"], p["k-component"]].map((k) => flatten(p.stripe, k));
    // A card's quieter text and foot band, flattened over each fill it can have: its kind's, or the ground a Lens steps it back to.
    const cards = [p["k-person"], p["k-system"], p["k-service"], p["k-external"], p["k-component"], p.ground].flatMap((fill) => [
      ...[p["on-k"], p.ink, p.faint].flatMap((on) => [tone(on, QUIET.kind, fill), tone(on, QUIET.description, fill)]),
      flatten(p.band, fill),
      flatten(p["band-light"], fill),
      flatten(p.hatch, fill),
    ]);
    const allowed = new Set([...Object.values(p), ...washes, ...stripes, ...cards, ...teamColours, "none"].map((c) => c.toLowerCase()));
    for (const { id } of bundle.views) {
      const svg = await draw(id, theme);
      const opacities = [...svg.matchAll(/(?:^|[\s"])(?:fill-|stroke-)?opacity[=:]\s*"?([\d.]+)/g)].map((m) => Number(m[1]));
      expect([id, opacities.filter((o) => o < 1)]).toEqual([id, []]);
      expect([id, svg.match(/rgba\(/g)]).toEqual([id, null]);
      const colours = [...svg.matchAll(/(?:fill|stroke)="(#[0-9a-f]+|none)"/gi)].map((m) => m[1]!.toLowerCase());
      expect([id, colours.filter((c) => !allowed.has(c))]).toEqual([id, []]);
    }
  });
});
