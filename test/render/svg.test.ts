import { describe, expect, it } from "vitest";
import { structuralView } from "../support/views.ts";
import { layoutView, PALETTES, renderSvg, type RenderSource } from "../../src/render/index.ts";
import { flatten } from "../../src/render/tokens.ts";
import { infrastructureWorkspace, bidirectionalWorkspace, landscapeWorkspace, relationshipWorkspace } from "../support/fixtures.ts";
import { loadWorkspace, type Files } from "../support/workspace.ts";

/** The landscape fixture plus an External System, so every part of the key is drawn. */
const workspace: Files = {
  ...landscapeWorkspace,
  "payments/psp.yaml": `systems:
  psp:
    name: Card network
    external: true
`,
  "payments/model.yaml": landscapeWorkspace["payments/model.yaml"]!.replace("        name: Payments API\n", "        name: Payments API\n        technology: Go\n        relationships:\n          - to: psp\n            description: Clears card payments\n"),
};

const source: RenderSource = { workspace: "acme-architecture", commit: "0123456789abcdef0123456789abcdef01234567", date: "2026-11-22T10:30:00+01:00" };

async function render(files: Files, viewId: string) {
  const { bundle } = await loadWorkspace(files);
  const view = structuralView(bundle, viewId)!;
  return renderSvg({ bundle, view, layout: await layoutView(view), source });
}

/** The text a reader sees, one string per `<text>` element, entities decoded. */
const texts = (svg: string) =>
  [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) =>
    m[1]!.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
  );

describe("renderSvg", () => {
  it.each([
    ["c1", "c1.svg"],
    ["c2/shop:checkout", "c2-checkout.svg"],
    ["c3/shop:cart", "c3-cart.svg"],
  ])("draws %s exactly as its golden file", async (viewId, golden) => {
    const svg = await render(workspace, viewId);

    await expect(svg).toMatchFileSnapshot(`golden/${golden}`);
    expect(await render(workspace, viewId)).toBe(svg);
  });

  it("draws an event dotted and apart from the call beside it, and explains the dots in the key", async () => {
    const svg = await render(relationshipWorkspace, "c3/payments:payments-api");

    await expect(svg).toMatchFileSnapshot("golden/events-dotted.svg");
    expect(svg.match(/<path d="[^"]*" fill="none"[^>]*stroke-dasharray="2 4" marker-end/g)).toHaveLength(1);
    expect(texts(svg)).toContain("Dotted: event (points the way it travels)");
    expect(texts(svg)).toContain("via Events · payment.captured");
  });

  it("draws a bidirectional edge solid with an arrowhead at both ends, and explains it in the key", async () => {
    const svg = await render(bidirectionalWorkspace, "c3/payments:payments-api");

    await expect(svg).toMatchFileSnapshot("golden/bidirectional.svg");
    expect(svg.match(/<path d="[^"]*" fill="none"[^>]*marker-end="url\(#arrow\)" marker-start="url\(#arrow-start\)"\/>/g)).toHaveLength(1);
    expect(texts(svg)).toContain("Solid, both ends: two-way connection (from the side that opens it)");
  });

  it("routes a call and a bidirectional edge between one pair apart", async () => {
    const svg = await render(bidirectionalWorkspace, "c3/payments:payments-api");
    const two = svg.match(/<path d="([^"]*)"[^>]*marker-start="url\(#arrow-start\)"\/>/)![1];
    const calls = [...svg.matchAll(/<path d="([^"]*)" fill="none" stroke="[^"]*" stroke-width="1.5" marker-end="url\(#arrow\)"\/>/g)].map((m) => m[1]);

    expect(calls).toHaveLength(2);
    expect(calls).not.toContain(two);
  });

  it("explains the solid call line in the key when the View has a call", async () => {
    expect(texts(await render(workspace, "c3/shop:cart"))).toContain("Solid: call (points to what it calls)");
  });

  it("leaves the call entry out of the key when the View has no call", async () => {
    expect(texts(await render(infrastructureWorkspace, "infrastructure/prod")).join()).not.toContain("Solid: call");
  });

  it("leaves the two-way entry out of the key when the View has none", async () => {
    expect(texts(await render(workspace, "c3/shop:cart")).join()).not.toContain("two-way");
  });

  it("leaves the dotted entry out of the key when the View has no event", async () => {
    expect(texts(await render(workspace, "c3/shop:cart")).join()).not.toContain("Dotted");
  });

  it("titles the picture and gives its source: Workspace, short commit and date", async () => {
    const svg = await render(workspace, "c2/shop:checkout");

    expect(texts(svg).slice(0, 2)).toEqual(["Checkout (C2)", "acme-architecture · 0123456 · 2026-11-22"]);
  });

  it("labels each node with its name, its kind and technology, and its Owner's Team code", async () => {
    const svg = await render(workspace, "c2/shop:checkout");

    const seen = texts(svg);
    expect(seen).toContain("Fraud check");
    expect(seen).toContain("PAY");
    expect(seen).toContain("Cart DB");
    expect(seen).toContain("DATASTORE");
  });

  it("draws no Owner label and no Key row for it with `viewer: owners: false`", async () => {
    const off = { ...workspace, "workspace.yaml": `${workspace["workspace.yaml"]}viewer:\n  owners: false\n` };
    for (const viewId of ["c1", "c2/shop:checkout"]) {
      const seen = texts(await render(off, viewId));
      expect(seen).not.toContain("Swatch and code: owning Team");
      expect(seen.filter((t) => ["STO", "PAY", "ABC"].includes(t))).toEqual([]);
      expect(seen).toContain("Striped band: broker");
    }
  });

  it("orients arrowheads with plain `auto`, which every viewer supports", async () => {
    // Some browsers ignore `auto-start-reverse` and point every head east, half hidden under the box it reaches.
    const svg = await render(workspace, "c2/shop:checkout");

    expect([...svg.matchAll(/<marker [^>]*orient="([^"]+)"/g)].map((m) => m[1])).toEqual(["auto"]);
  });

  it("has a key for the Team stripe and code, External and broker", async () => {
    const svg = await render(workspace, "c1");

    expect(texts(svg)).toEqual(expect.arrayContaining(["Swatch and code: owning Team", "Grey, hatched: External", "Striped band: broker"]));
  });

  it("draws a broker's stripes as the foot band, in translucent white flattened onto its panel", async () => {
    const svg = await render(workspace, "c1");
    const events = svg.split("<g>").find((g) => g.includes(">Events<"))!;

    expect(events).toMatch(/<path d="[^"]*" fill="url\(#clip-\d+-stripes\)"\/>/);
    expect(events).toContain(`fill="${flatten(PALETTES.light.stripe, PALETTES.light["k-service"])}"`);
  });

  it("backs a label with what the box it sits in shows, and one outside any box with the ground", async () => {
    const svg = await render(workspace, "c2");
    const patch = (title: string) => new RegExp(`<g><rect [^>]*fill="([^"]+)"/><text [^>]*>${title}<`).exec(svg)![1];
    const light = PALETTES.light;

    expect(patch("Reads and writes carts")).toBe(flatten(light["wash-system"], light.ground));
    expect(patch("Browses and buys")).toBe(light.ground);
  });

  it("uses the viewer's light tokens by default and its Night shift tokens with the dark theme", async () => {
    const { bundle } = await loadWorkspace(workspace);
    const view = structuralView(bundle, "c2/shop:checkout")!;
    const layout = await layoutView(view);
    const light = renderSvg({ bundle, view, layout, source });
    const dark = renderSvg({ bundle, view, layout, source, theme: "dark" });

    expect(renderSvg({ bundle, view, layout, source, theme: "light" })).toBe(light);
    expect(light).toContain(`<rect width="${/width="(\d+)"/.exec(light)![1]}" height="${/height="(\d+)"/.exec(light)![1]}" fill="${PALETTES.light.ground}"/>`);
    expect(dark).toContain(`fill="${PALETTES.dark.ground}"/>`);
    expect(dark).toContain(`fill="${PALETTES.dark.ink}">Checkout (C2)</text>`);
    expect(dark).not.toContain(PALETTES.light.ink);
  });

  it("replaces the source line with a label", async () => {
    const { bundle } = await loadWorkspace(workspace);
    const view = structuralView(bundle, "c1")!;
    const svg = renderSvg({ bundle, view, layout: await layoutView(view), source, label: "Big Bank · v1.2.0" });

    expect(texts(svg).slice(0, 2)).toEqual(["C1 Landscape", "Big Bank · v1.2.0"]);
  });

  it("sets a name too long for one line on two, cutting only the second with an ellipsis", async () => {
    const long = "An extraordinarily long service name that cannot possibly fit on a single line of any box at all";
    const svg = await render({ ...workspace, "shop/web.yaml": workspace["shop/web.yaml"]!.replace("name: Web", `name: ${long}`) }, "c1");

    const lines = texts(svg);
    const i = lines.findIndex((t) => t.startsWith("An ex"));
    expect(long.startsWith(lines[i]!)).toBe(true);
    expect(lines[i + 1]!.length).toBeGreaterThan(0);
    expect(long.endsWith(lines[i + 1]!) || lines[i + 1]!.endsWith("…")).toBe(true);
    expect(lines[i + 1]).not.toBe(lines[i]);
  });

  it("escapes names, so any text is safe in the SVG", async () => {
    const svg = await render({ ...workspace, "shop/web.yaml": workspace["shop/web.yaml"]!.replace("name: Web", 'name: "<Web & co>"') }, "c1");

    expect(texts(svg)).toContain("<Web & co>");
    expect(svg).not.toContain("<Web &");
  });

  /** A card's description lines, the 12px regular text in the group whose name starts `name`, with each baseline and the card's bottom. */
  const description = (svg: string, name: string) => {
    const card = svg.split("<g>").find((g) => g.includes(` font-weight="700" fill="#ffffff">${name}`))!;
    const top = Number(/<clipPath id="[^"]+"><path d="M[\d.]+,([\d.]+)/.exec(card)![1]);
    const lines = [...card.matchAll(/<text x="[\d.]+" y="([\d.]+)" font-size="12" fill="[^"]+">(.*?)<\/text>/g)];
    return { lines: texts(lines.map((m) => m[0]).join("")), baselines: lines.map((m) => Number(m[1])), bottom: top + 124 };
  };
  const words = "Takes card payments for every shop in the group, settles them nightly with the acquiring bank and keeps the ledger";

  it("wraps a description in two lines under the name, its whitespace folded, ending a longer one in an ellipsis", async () => {
    const svg = await render({ ...workspace, "shop/web.yaml": workspace["shop/web.yaml"]!.replace("    name: Web\n", `    name: Web\n    description: |\n      ${words.replace(" every ", "  every\n      ")}\n`) }, "c1");
    const { lines } = description(svg, "Web");

    expect(lines).toHaveLength(2);
    expect(words.startsWith(lines[0]!)).toBe(true);
    expect(lines[1]!.endsWith("…")).toBe(true);
    expect(words).toContain(lines[1]!.slice(0, -1));
  });

  it("sets a Person's description at the base in three lines, or two under a two-line name", async () => {
    const person = (name: string) => ({ ...workspace, "shop/people.yaml": workspace["shop/people.yaml"]!.replace("    name: Shopper\n", `    name: ${name}\n    description: ${words}\n`) });
    const long = "Shopper with a name too long to fit on one line of the widest card";
    const one = description(await render(person("Shopper"), "c1"), "Shopper");
    const two = description(await render(person(long), "c1"), "Shopper with");

    expect(one.lines).toHaveLength(3);
    expect(one.baselines.at(-1)).toBe(one.bottom - 16);
    expect(two.lines).toHaveLength(2);
    expect(two.baselines.at(-1)).toBe(two.bottom - 16);
  });

  it("escapes a description, so any text is safe in the SVG", async () => {
    const svg = await render({ ...workspace, "shop/web.yaml": workspace["shop/web.yaml"]!.replace("    name: Web\n", `    name: Web\n    description: 'Serves <pages> & "assets"'\n`) }, "c1");

    expect(description(svg, "Web").lines).toEqual(['Serves <pages> & "assets"']);
    expect(svg).toContain("Serves &lt;pages&gt; &amp; &quot;assets&quot;");
  });

  it("embeds Overpass Regular and Bold, so it draws the same without the font installed", async () => {
    const svg = await render(workspace, "c1");

    for (const weight of [400, 700]) expect(svg).toMatch(new RegExp(`@font-face\\{font-family:"Overpass";font-weight:${weight};src:url\\(data:font/ttf;base64,[A-Za-z0-9+/=]+\\)`));
    expect(svg).toContain(`font-family="Overpass, sans-serif"`);
  });
});

describe("renderSvg with a Lens", () => {
  /** The render workspace plus a Saved View with an upstream impact Lens on Cart. */
  const lensed: Files = {
    ...workspace,
    "shop/views.yaml": `views:
  structural:
    cart-impact:
      title: Who needs the cart
      level: c2
      include:
        - { element: cart, upstream: all, downstream: 1 }
      lens: { impact: cart, direction: upstream }
`,
  };

  it("draws a Saved View with its Lens exactly as its golden file", async () => {
    const svg = await render(lensed, "shop:cart-impact");

    await expect(svg).toMatchFileSnapshot("golden/saved-lens.svg");
    expect(await render(lensed, "shop:cart-impact")).toBe(svg);
  });

  it("badges each hit node with its distance and names the Lens in the key", async () => {
    const svg = await render(lensed, "shop:cart-impact");

    expect(texts(svg)).toEqual(expect.arrayContaining(["ORIGIN", "UPSTREAM 1", "UPSTREAM 2", "Lens origin", "Upstream", "Lens: Impact of Cart, upstream"]));
  });

  it("steps back what the Lens misses in solid faint colours, never fading it, and lights what it hits", async () => {
    const svg = await render(lensed, "shop:cart-impact");
    const { line, faint, up } = PALETTES.light;

    expect(svg).not.toMatch(/opacity/);
    // Cart DB and Payments API are not upstream of Cart, nor are the edges to them.
    expect(svg.match(new RegExp(`<path [^>]*fill="none" stroke="${line}"`, "g"))?.length).toBe(2);
    expect(texts(svg.split("<g>").filter((g) => g.includes(`fill="${faint}">`)).join(""))).toEqual(expect.arrayContaining(["Cart DB", "Payments API"]));
    expect(svg.match(/marker-end="url\(#arrow-faint\)"/g)?.length).toBe(2);
    expect(svg).toMatch(/marker-end="url\(#arrow-lit\)"/);
    // A hit keeps its panel and takes a ring in its side's colour, drawn behind it.
    expect(svg).toMatch(new RegExp(`<path d="[^"]*" fill="${up}"/><clipPath`));
  });

  it("rings a Downstream broker in blue, set off by a gap", async () => {
    const downstream: Files = {
      ...workspace,
      "shop/views.yaml": `views:
  structural:
    history-impact:
      title: What order history feeds
      level: c2
      include:
        - { element: order-history, downstream: all }
      lens: { impact: order-history, direction: downstream }
`,
    };
    const svg = await render(downstream, "shop:history-impact");
    const events = svg.split("<g>").find((g) => g.includes(">Events<"))!;

    // Downstream's ring is blue with a ground-coloured gap inside it, both behind the panel.
    expect(events).toMatch(new RegExp(`fill="${PALETTES.light.down}"/><path d="[^"]*" fill="${PALETTES.light.ground}"/><clipPath`));
  });

  it("draws a View without a Lens unchanged", async () => {
    const svg = await render(workspace, "c1");

    expect(svg).not.toContain("arrow-lit");
    expect(texts(svg).some((t) => t.startsWith("Lens:"))).toBe(false);
  });
});

describe("an Infrastructure View", () => {
  async function renderInfrastructure() {
    const { bundle } = await loadWorkspace(infrastructureWorkspace);
    const view = structuralView(bundle, "infrastructure/prod")!;
    return renderSvg({ bundle, view, layout: await layoutView(view, { direction: view.direction }), source });
  }

  it("draws exactly as its golden file", async () => {
    await expect(await renderInfrastructure()).toMatchFileSnapshot("golden/infrastructure-prod.svg");
  });

  it("heads a Hosting Target with its size, OS and scaling after its kind", async () => {
    const sized = { ...infrastructureWorkspace, "platform/targets.yaml": infrastructureWorkspace["platform/targets.yaml"]!.replace("        name: EKS eu\n        kind: cluster\n        category: hosting\n", "        name: EKS eu\n        kind: cluster\n        category: hosting\n        size: m5.large\n        os: linux\n        scaling: { min: 2, max: 10 }\n") };
    expect(texts(await render(sized, "infrastructure/prod"))).toContain("EKS eu · cluster · m5.large · linux · 2–10");
  });

  it("fills each Target with the Target Depth ground of its nesting level, capped at the last step", async () => {
    const files: Files = {
      ...infrastructureWorkspace,
      "platform/targets.yaml": infrastructureWorkspace["platform/targets.yaml"]!.replace(
        "    kind: datacentre\n    category: hosting\n",
        "    kind: dc\n    category: location\n    targets:\n      d2:\n        name: Depth two\n        kind: room\n        category: location\n        targets:\n          d3:\n            name: Depth three\n            kind: rack\n            category: location\n            targets:\n              d4:\n                name: Depth four\n                kind: host\n                category: hosting\n                targets:\n                  d5:\n                    name: Depth five\n                    kind: vm\n                    category: hosting\n",
      ),
      "shop/model.yaml": infrastructureWorkspace["shop/model.yaml"]!.replace("target: platform:dc }", "target: platform:d5 }"),
    };
    const { bundle } = await loadWorkspace(files);
    const view = structuralView(bundle, "infrastructure/prod")!;
    const svg = renderSvg({ bundle, view, layout: await layoutView(view, { direction: view.direction }), source });
    /** The fill of the frame drawn in the same group as the header that starts with `name · `. */
    const fillOf = (name: string) => /^<rect [^>]*fill="(#[0-9a-f]+)"/.exec(svg.split("<g>").find((g) => g.includes(`>${name} · `))!)![1];
    const { "target-1": one, "target-2": two, "target-3": three } = PALETTES.light;

    expect(new Set([one, two, three]).size).toBe(3);
    expect(["Data centre", "Depth two", "Depth three", "Depth four", "Depth five"].map(fillOf)).toEqual([one, two, three, three, three]);
  });

  it("labels Targets with their kind, System boxes as Systems and Deployments by their URL host, else their Target", async () => {
    const t = texts(await renderInfrastructure());

    expect(t[0]).toBe("Production (Infrastructure)");
    expect(t).toEqual(expect.arrayContaining(["AWS eu-west-1 · region", "EKS eu · cluster", "shop namespace · namespace", "Checkout · System", "Web", "shop.example.com", "EKS us"]));
  });
});

describe("a scaled Deployment", () => {
  /** The Infrastructure View fixture with Web fixed at 3 and Cart autoscaling 2–10 in the shop namespace. */
  const scaled: Files = {
    ...infrastructureWorkspace,
    "shop/model.yaml": infrastructureWorkspace["shop/model.yaml"]!
      .replace("target: platform:ns-shop, url: https://shop.example.com }", "target: platform:ns-shop, url: https://shop.example.com, instances: 3 }")
      .replace("{ service: cart, environment: prod, target: platform:ns-shop }", "{ service: cart, environment: prod, target: platform:ns-shop, instances: { min: 2, max: 10 } }"),
  };

  async function renderView(files: Files) {
    const { bundle, issues } = await loadWorkspace(files);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    const view = structuralView(bundle, "infrastructure/prod")!;
    return renderSvg({ bundle, view, layout: await layoutView(view, { direction: view.direction }), source });
  }

  it("draws exactly as its golden file", async () => {
    await expect(await renderView(scaled)).toMatchFileSnapshot("golden/infrastructure-scaled.svg");
  });

  it("draws a count chip, `×3` fixed and `2–10` autoscale, two copies behind each scaled box, and a Key row", async () => {
    const svg = await renderView(scaled);
    const t = texts(svg);

    expect(t.filter((s) => s === "×3" || s === "2–10").sort()).toEqual(["2–10", "×3"]);
    expect(t).toContain("Stacked: scaled (×3 fixed, 2–10 autoscale)");
    expect(svg.split("<g>").filter((g) => /<rect [^>]*width="\d+(\.\d+)?" height="124"/.test(g))).toHaveLength(2);
  });

  it("leaves the chip and the Key row out of a View with no scaled Deployment", async () => {
    const t = texts(await renderView(infrastructureWorkspace));

    expect(t.some((s) => s.startsWith("Stacked"))).toBe(false);
    expect(t.some((s) => s.startsWith("×"))).toBe(false);
  });
});
