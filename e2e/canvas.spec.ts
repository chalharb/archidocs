import { expect, test, type Page } from "@playwright/test";
import { layoutProblems } from "../test/render/geometry.ts";
import { PORT, SITES } from "./sites.ts";
import { entered, expectDirection, hash, node, nodeIds, open, openOption, renderedGeometry, settled } from "./support.ts";

test.describe("expand and collapse", () => {
  test("the C2 Landscape opens every System; − closes one into closed=, which a reload keeps, and + opens it again", async ({ page }) => {
    await open(page, "#/view/c2");
    for (const id of ["shop:cart", "shop:cart-db", "shop:fraud-check", "shop:order-history"]) await expect(node(page, id)).toHaveAttribute("data-parent", "shop:checkout");
    await expect(node(page, "payments:payments-api")).toHaveAttribute("data-parent", "payments:payments");

    await page.getByRole("button", { name: "Collapse Checkout" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2?closed=shop:checkout");
    await expect(node(page, "shop:cart")).toHaveCount(0);
    await expect(node(page, "payments:payments-api")).toHaveCount(1);

    await page.reload();
    await settled(page);
    await expect(node(page, "shop:cart")).toHaveCount(0);

    await page.getByRole("button", { name: "Expand Checkout" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2");
    await expect(node(page, "shop:cart")).toHaveAttribute("data-parent", "shop:checkout");
  });

  test("an old link that opens a System on the C2 Landscape still shows it open", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await expect(node(page, "shop:cart")).toHaveAttribute("data-parent", "shop:checkout");
  });

  test("a Service with Components opens inside an open System", async ({ page }) => {
    await open(page, "#/view/c2");
    await page.getByRole("button", { name: "Expand Cart" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2?open=shop:cart");
    await expect(node(page, "shop:checkout-ui")).toHaveAttribute("data-parent", "shop:cart");
  });

  test("the focus of a C2 or C3 View can't be collapsed, and boxes without children have no +", async ({ page }) => {
    await open(page, "#/view/c2/shop:checkout");
    await expect(page.getByRole("button", { name: "Collapse Checkout" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expand Cart DB" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expand Cart" })).toBeVisible();
  });
});

test.describe("the way in", () => {
  test("a System's arrow tile goes down one level: C1 to the C2 Landscape, there to its own View", async ({ page }) => {
    await open(page, "#/view/c1");
    await expect(node(page, "shop:shopper").getByRole("button", { name: /^Open / })).toHaveCount(0);
    await node(page, "shop:checkout").getByRole("button", { name: "Open Checkout on the C2 Landscape" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2?sel=shop:checkout");
    await expect(node(page, "shop:checkout")).toHaveClass(/arc-selected/);
    await expect(node(page, "shop:checkout")).toBeInViewport();

    await node(page, "shop:checkout").getByRole("button", { name: "Open Checkout's View" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2/shop:checkout");
    // On its own View the System is the open box, so it offers no way in to itself; a Person never does.
    await expect(node(page, "shop:checkout").getByRole("button", { name: "Open Checkout's View" })).toHaveCount(0);
    await expect(node(page, "shop:shopper").getByRole("button", { name: /Open .* View/ })).toHaveCount(0);
  });

  test("Go deeper on the plate lists the Views one level down", async ({ page }) => {
    await open(page, "#/view/c1");
    await page.getByRole("button", { name: "Go deeper" }).click();
    await page.getByRole("menu", { name: "Go deeper" }).getByRole("menuitem", { name: "C2 Landscape" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2");

    await page.getByRole("button", { name: "Go deeper" }).click();
    await page.getByRole("menu", { name: "Go deeper" }).getByRole("menuitem", { name: "Checkout" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2/shop:checkout");
  });
});

test.describe("double-click", () => {
  test("opens a System on C1 in the C2 Landscape, selected, and on the C2 Landscape in its own View", async ({ page }) => {
    await open(page, "#/view/c1");
    await node(page, "shop:checkout").dblclick();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2?sel=shop:checkout");

    await node(page, "shop:checkout").getByTestId("name").dblclick();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2/shop:checkout");
  });

  test("opens a Service with Components in its C3 View, and one without in its System's C2 View", async ({ page }) => {
    await open(page, "#/view/c2");
    await node(page, "payments:payments-api").dblclick();
    await settled(page);
    expect(hash(page)).toBe("#/view/c3/payments:payments-api");

    await open(page, "#/view/c2/payments:payments");
    await node(page, "shop:checkout").dblclick();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2/shop:checkout");
    await node(page, "shop:cart-db").dblclick();
    await page.waitForTimeout(300);
    expect(hash(page)).toBe("#/view/c2/shop:checkout?sel=shop:cart-db");
  });
});

test.describe("selection", () => {
  test("fades the edges that don't touch the selected node; clicking the background clears it", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    expect(hash(page)).toBe("#/view/c2?open=shop:checkout&sel=shop:cart");

    const edges = page.locator("path[data-edge-from]");
    await expect(async () => {
      // A faded edge steps back to a fainter stroke; it stays fully drawn, so it never vanishes.
      const styles = await edges.evaluateAll((paths) =>
        paths.map((p) => {
          const style = getComputedStyle(p);
          return { touches: [p.getAttribute("data-edge-from"), p.getAttribute("data-edge-to")].includes("shop:cart"), stroke: style.stroke, opacity: Number(style.opacity) };
        }),
      );
      const touching = styles.filter((e) => e.touches);
      const others = styles.filter((e) => !e.touches);
      expect(touching.length).toBeGreaterThan(0);
      expect(others.length).toBeGreaterThan(0);
      for (const e of styles) expect(e.opacity).toBe(1);
      for (const e of others) expect(e.stroke).not.toBe(touching[0]!.stroke);
      expect(new Set(touching.map((e) => e.stroke)).size).toBe(1);
    }).toPass();

    await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
    expect(hash(page)).toBe("#/view/c2?open=shop:checkout");
    await expect(node(page, "shop:cart")).toHaveAttribute("aria-selected", "false");
  });
});

test.describe("edge hover", () => {
  /** The faded box ground and edge stroke, as the canvas resolves them. */
  const faintColors = (page: Page) =>
    page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--ground)";
      probe.style.color = "var(--edge-faint)";
      document.querySelector(".arc-flow")!.append(probe);
      const { backgroundColor, color } = getComputedStyle(probe);
      probe.remove();
      return { ground: backgroundColor, edge: color };
    });

  test("lights the hovered edge and its two ends, fades the rest, and restores the selection on leave", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    // The Panel opens a moment later and can cover the edge the test is about to hover.
    const panel = page.getByRole("complementary", { name: "Panel" });
    await expect(panel).toBeVisible();
    await entered(panel);
    const edges = page.locator("path[data-edge-from]");
    const before = await edges.evaluateAll((paths) => paths.map((p) => `${p.getAttribute("data-edge-from")}>${p.getAttribute("data-edge-to")} ${p.parentElement!.getAttribute("class")}`).sort());

    const order = () => edges.evaluateAll((paths) => paths.map((p) => p.closest("svg")!.querySelector("[data-edge-hit]")!.getAttribute("data-edge-hit")));
    const drawnOrder = await order();

    // An edge that doesn't touch the selected Cart, hovered at a point along its line that nothing covers.
    const spot = await page.locator(".arc-edge-hit:not([data-edge-hit*='shop:cart'])").evaluateAll((paths) => {
      for (const p of paths as SVGPathElement[]) {
        const at = p.getPointAtLength(p.getTotalLength() / 2);
        const { x, y } = new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
        if (document.elementFromPoint(x, y) === p) return { id: p.getAttribute("data-edge-hit")!, x, y };
      }
      return null;
    });
    expect(spot).not.toBeNull();
    const [from, to, kind] = spot!.id.split(">") as [string, string, string];
    await page.mouse.move(spot!.x, spot!.y);

    const hovered = page.locator(`path[data-edge-from="${from}"][data-edge-to="${to}"][data-edge-kind="${kind}"]`);
    await expect(hovered.locator("..")).toHaveClass(/arc-hovered/);
    await expect(node(page, from)).toHaveAttribute("data-hover", "end");
    await expect(node(page, to)).toHaveAttribute("data-hover", "end");
    await expect(page.locator(".arc-flow")).toHaveClass(/arc-hovering/);
    const faint = await faintColors(page);
    await expect(node(page, "shop:cart")).toHaveCSS("background-color", faint.ground);
    const others = await edges.evaluateAll((paths, id) => paths.filter((p) => `${p.getAttribute("data-edge-from")}>${p.getAttribute("data-edge-to")}` !== id).map((p) => getComputedStyle(p).stroke), `${from}>${to}`);
    expect(others.length).toBeGreaterThan(0);
    for (const stroke of others) expect(stroke).toBe(faint.edge);
    // The lit edge draws over the others, and under the cards. React Flow raises the selected Cart's own edges above both.
    const z = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((el) => Number(getComputedStyle(el.closest("svg, .react-flow__node")!).zIndex)));
    const [lit] = await z(`.arc-edge-hit[data-edge-hit="${spot!.id}"]`);
    expect(lit).toBeGreaterThan(Math.max(...(await z(`.arc-edge-hit:not([data-edge-hit="${spot!.id}"], [data-edge-hit*="shop:cart"])`))));
    expect(lit).toBeLessThan((await z('[data-node="shop:cart"]'))[0]!);
    // It keeps its place in the page: moving it between a press and its release loses the click.
    expect(await order()).toEqual(drawnOrder);

    await page.mouse.move(2, 2);
    await expect(node(page, from)).not.toHaveAttribute("data-hover", /.*/);
    await expect(async () => {
      const after = await edges.evaluateAll((paths) => paths.map((p) => `${p.getAttribute("data-edge-from")}>${p.getAttribute("data-edge-to")} ${p.parentElement!.getAttribute("class")}`).sort());
      expect(after).toEqual(before);
    }).toPass();
    await expect(node(page, "shop:cart")).toHaveAttribute("aria-selected", "true");
  });

  test("an edge's whole label is part of the edge: it lights it, names it and opens its Relationships", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    // The corner of a two-line label, clear of the hit stroke on the line.
    const spot = await page.locator(".arc-edge-label:has(.arc-edge-detail)").evaluateAll((labels) => {
      for (const label of labels) {
        const { left, top } = label.querySelector("rect")!.getBoundingClientRect();
        const [x, y] = [left + 2, top + 2];
        if (document.elementFromPoint(x, y)?.closest(".arc-edge-label") === label) return { id: label.closest(".react-flow__edge")!.getAttribute("data-id")!, x, y, title: label.querySelector("title")!.textContent };
      }
      return null;
    });
    expect(spot).not.toBeNull();
    const [from, to] = spot!.id.split(">") as [string, string];
    expect(spot!.title).toMatch(/.+ → .+/);

    await page.mouse.move(spot!.x, spot!.y);
    await expect(node(page, from)).toHaveAttribute("data-hover", "end");
    await expect(node(page, to)).toHaveAttribute("data-hover", "end");
    await page.mouse.click(spot!.x, spot!.y);
    await expect(page.locator(".arc-edge-picked path[data-edge-from]")).toHaveAttribute("data-edge-from", from);
    await expect(page.locator(".arc-edge-picked path[data-edge-from]")).toHaveAttribute("data-edge-to", to);
  });

  test("an edge lights and goes out after a moment, so a pointer that passes over changes nothing", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    const flow = page.locator(".arc-flow");
    const spot = await page.locator('.arc-edge-hit[data-edge-hit="shop:shopper>shop:web>call"]').evaluate((p: SVGPathElement) => {
      const at = p.getPointAtLength(p.getTotalLength() / 2);
      return new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
    });
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    const on = () => page.mouse.move(spot.x, spot.y);
    const off = () => page.mouse.move(2, 2);

    await on();
    await page.clock.runFor(60);
    await off();
    await page.clock.runFor(1000);
    await expect(flow).not.toHaveClass(/arc-hovering/);

    await on();
    await page.clock.runFor(60);
    await expect(flow).not.toHaveClass(/arc-hovering/);
    await page.clock.runFor(60);
    await expect(flow).toHaveClass(/arc-hovering/);

    await off();
    await page.clock.runFor(60);
    await on();
    await page.clock.runFor(1000);
    await expect(flow).toHaveClass(/arc-hovering/);
    await off();
    await page.clock.runFor(60);
    await expect(flow).toHaveClass(/arc-hovering/);
    await page.clock.runFor(120);
    await expect(flow).not.toHaveClass(/arc-hovering/);
  });

  test("a hovered edge lights over a Lens: its marks fade with the rest and return on leave", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout&sel=shop:cart&impact=shop:cart&way=both");
    const cartDb = node(page, "shop:cart-db");
    const badge = cartDb.locator(".arc-badge");
    await expect(badge).toBeVisible();
    const spot = await page.locator('.arc-edge-hit[data-edge-hit="shop:shopper>shop:web>call"]').evaluate((p: SVGPathElement) => {
      const at = p.getPointAtLength(p.getTotalLength() / 2);
      return new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
    });
    await page.mouse.move(spot.x, spot.y);

    await expect(node(page, "shop:web")).toHaveAttribute("data-hover", "end");
    await expect(cartDb).toHaveCSS("background-color", (await faintColors(page)).ground);
    await expect(badge).toBeHidden();

    await page.mouse.move(2, 2);
    await expect(badge).toBeVisible();
    await expect(cartDb).not.toHaveCSS("background-color", (await faintColors(page)).ground);
  });

  test("the Key names the Lens, and only an impact Lens adds its origin, upstream and downstream rows", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout&sel=shop:cart&impact=shop:cart&way=both");
    await page.locator(".arc-key summary").click();
    await expect(page.getByTestId("key-lens")).toHaveText(/^Lens: /);
    for (const row of ["origin", "upstream", "downstream"]) await expect(page.getByTestId(`key-${row}`)).toHaveCount(1);

    await open(page, "#/view/c2?team=payments-team");
    await expect(page.getByTestId("key-lens")).toHaveText(/^Lens: /);
    for (const row of ["origin", "upstream", "downstream"]) await expect(page.getByTestId(`key-${row}`)).toHaveCount(0);
  });

  test("an edge inside open boxes can be hovered: they never cover it", async ({ page }) => {
    await open(page, "#/view/c2/shop:checkout");
    // Every edge has a point along its line where the pointer finds its hover target, not a box drawn over it.
    const reachable = await page.locator(".arc-edge-hit").evaluateAll((paths) =>
      (paths as SVGPathElement[]).map((p) => {
        const length = p.getTotalLength();
        const found = [0.2, 0.35, 0.5, 0.65, 0.8].some((f) => {
          const at = p.getPointAtLength(length * f);
          const { x, y } = new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
          return x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y) === p;
        });
        return { id: p.getAttribute("data-edge-hit")!, inside: document.querySelector(`[data-node="${p.getAttribute("data-edge-hit")!.split(">")[0]}"]`)?.getAttribute("data-parent") !== "", found };
      }),
    );
    expect(reachable.filter((e) => e.inside).length).toBeGreaterThan(0);
    expect(reachable.filter((e) => !e.found).map((e) => e.id)).toEqual([]);
  });

  test("the tooltip names the two ends and what the Relationship says", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    const titles = await page.locator(".arc-edge-hit title").allTextContents();
    expect(titles.length).toBeGreaterThan(0);
    for (const t of titles) expect(t).toMatch(/.+ → .+/);
    expect(titles.some((t) => t.includes("\n"))).toBe(true);
  });
});

test.describe("bidirectional edges", () => {
  test("a two-way connection is its own edge with an arrowhead at both ends, and the Key explains it", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2?open=shop:checkout`);
    await settled(page);
    const edge = page.locator("path[data-edge-kind='bidirectional']");
    await expect(edge).toHaveCount(1);
    await expect(edge).toHaveAttribute("marker-start", /.+/);
    await expect(edge).toHaveAttribute("marker-end", /.+/);

    await page.locator(".arc-key summary").click();
    await expect(page.getByTestId("key-bidirectional")).toHaveText("Solid, both ends: two-way connection (from the side that opens it)");
    const heads = await page.locator(".arc-key-bidirectional").evaluate((s) => [getComputedStyle(s, "::before").content, getComputedStyle(s, "::after").content]);
    expect(heads).toEqual(['""', '""']);
    await expect(page.getByTestId("key-call")).toHaveText("Solid: call (points to what it calls)");
  });

  test("the Panel names a two-way connection's interaction bidirectional", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2?open=shop:checkout`);
    await settled(page);
    const ref = await page.locator("path[data-edge-kind='bidirectional']").evaluate((p) => `${p.getAttribute("data-edge-from")},${p.getAttribute("data-edge-to")},bidirectional`);
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2?open=shop:checkout&rel=${ref}`);
    await settled(page);
    await expect(page.locator(".arc-facts dt", { hasText: "Interaction" }).locator("+ dd")).toHaveText("Bidirectional");
  });

  test("the Key leaves the two-way and call entries out of a View with neither", async ({ page }) => {
    await open(page, "#/view/infrastructure/prod");
    await expect(page.getByTestId("key-bidirectional")).toHaveCount(0);
    await expect(page.getByTestId("key-call")).toHaveCount(0);
  });
});

test.describe("event edges", () => {
  test("an event is drawn dotted beside the solid call between the same two boxes, and the Key explains the dots", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2`);
    await settled(page);
    const dashes = await page.locator("path[data-edge-from]").evaluateAll((paths) =>
      paths.map((p) => ({ pair: `${p.getAttribute("data-edge-from")}>${p.getAttribute("data-edge-to")}`, kind: p.getAttribute("data-edge-kind"), dash: getComputedStyle(p).strokeDasharray })),
    );
    const events = dashes.filter((d) => d.kind === "event");
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(e.dash).toBe("2px, 4px");
    for (const d of dashes.filter((d) => d.kind === "call")) expect(d.dash).toBe("none");
    expect(events.some((e) => dashes.some((d) => d.kind === "call" && d.pair === e.pair))).toBe(true);
    await expect(page.locator(".arc-edge-label").filter({ hasText: /via / }).first()).toBeVisible();

    await page.locator(".arc-key summary").click();
    await expect(page.getByTestId("key-event")).toHaveText("Dotted: event (points the way it travels)");
  });

  test("the Key leaves the dotted entry out of a View with no event", async ({ page }) => {
    await open(page, "#/view/infrastructure/prod");
    await expect(page.locator("path[data-edge-kind='event']")).toHaveCount(0);
    await expect(page.getByTestId("key-event")).toHaveCount(0);
  });

  test("selecting an event edge keeps it apart from the call beside it, in the URL too", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2`);
    await settled(page);
    const ref = await page.locator("path[data-edge-kind='event']").first().evaluate((p) => `${p.getAttribute("data-edge-from")},${p.getAttribute("data-edge-to")},event`);
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2?rel=${ref}`);
    await settled(page);
    await expect(page.locator(".arc-edge-picked > path")).toHaveCount(1);
    await expect(page.locator(".arc-edge-picked > path")).toHaveAttribute("data-edge-kind", "event");
  });
});

test.describe("direction", () => {
  test("defaults to LR and redraws the View in the direction picked", async ({ page }) => {
    await open(page, "#/view/c1");
    await expectDirection(page, "Layout direction: Left → right");
    const lr = await node(page, "shop:shopper").boundingBox();
    const lrWeb = await node(page, "shop:web").boundingBox();
    expect(lrWeb!.x).toBeGreaterThan(lr!.x + lr!.width);

    await openOption(page, /^Layout direction/);
    await page.getByRole("menuitemradio", { name: "Top → bottom" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c1?dir=TB");
    const tb = await node(page, "shop:shopper").boundingBox();
    const tbWeb = await node(page, "shop:web").boundingBox();
    expect(tbWeb!.y).toBeGreaterThan(tb!.y + tb!.height);
  });
});

test.describe("rendered geometry meets the layout rules", () => {
  test.use({ reducedMotion: "reduce" });
  const places = ["#/view/c1", "#/view/c2", "#/view/c2?closed=shop:checkout", "#/view/c2?open=shop:checkout,payments:payments,shop:cart", "#/view/c2/shop:checkout?open=shop:cart", "#/view/c3/shop:cart", "#/view/c2?open=shop:checkout&dir=TB", "#/view/c2/shop:checkout?dir=RL", "#/view/c3/shop:cart?dir=BT"];
  for (const place of places)
    test(place, async ({ page }) => {
      await open(page, place);
      const geometry = await renderedGeometry(page);
      expect(geometry.nodes.length).toBeGreaterThan(1);
      expect(geometry.edges.length).toBeGreaterThan(0);
      expect(geometry.edges.filter((e) => e.labelBox)).not.toEqual([]);
      expect(layoutProblems(geometry)).toEqual({ overlaps: [], throughNodes: [], diagonal: [], detached: [], labels: [] });
    });
});

test.describe("animated transitions", () => {
  const transition = (page: import("@playwright/test").Page, id: string) => node(page, id).evaluate((el) => getComputedStyle(el.closest(".react-flow__node")!).transitionDuration);

  test("animate nodes to new positions in a View of up to 100 nodes", async ({ page }) => {
    await open(page, "#/view/c2");
    expect(await transition(page, "shop:checkout")).not.toBe("0s");
  });

  test("are off above 100 nodes", async ({ page }) => {
    const systems = ["a", "b", "c", "d", "e", "f"].map((s) => `land:sys-${s}`).join(",");
    await page.goto(`${SITES.big}#/view/c2?open=${systems}`);
    await settled(page);
    expect((await nodeIds(page)).length).toBeGreaterThan(100);
    expect(await transition(page, "land:sys-a")).toBe("0s");
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("are off", async ({ page }) => {
      await open(page, "#/view/c2");
      expect(await transition(page, "shop:checkout")).toBe("0s");
    });
  });
});

test.describe("Teams and zoom", () => {
  test("each node carries its Team's stripe and code, coloured per Team", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    const team = (id: string) => node(page, id).getByTestId("team");
    await expect(team("shop:cart")).toHaveText("STO");
    await expect(team("shop:fraud-check")).toHaveText("PAY");
    // The Team colour is the swatch at the left of the code tile, and no card has a coloured left edge.
    const swatch = (id: string) => team(id).evaluate((el) => getComputedStyle(el).backgroundImage.match(/rgb\([^)]*\)/)![0]);
    expect(await swatch("shop:cart")).toBe(await swatch("shop:cart-db"));
    expect(await swatch("shop:cart")).not.toBe(await swatch("shop:fraud-check"));
    expect(await node(page, "shop:cart").evaluate((el) => getComputedStyle(el).borderLeftWidth)).toBe("0px");
  });

  test("below 45% zoom, kind words, Team codes and edge labels hide", async ({ page }) => {
    await open(page, "#/view/c2");
    const subLabel = node(page, "shop:web").getByTestId("kind");
    const team = node(page, "shop:web").getByTestId("team");
    const edgeLabel = page.locator(".arc-edge-label").first();
    await expect(subLabel).toBeVisible();
    await expect(team).toBeVisible();
    await expect(edgeLabel).toBeVisible();

    const zoomOut = page.getByRole("button", { name: "Zoom Out" });
    for (let i = 0; i < 6; i++) await zoomOut.click();
    await expect(subLabel).toBeHidden();
    await expect(team).toBeHidden();
    await expect(edgeLabel).toBeHidden();
    await expect(node(page, "shop:web")).toContainText("Web");
  });
});

test.describe("the Key", () => {
  test("starts folded on a roomy screen and remembers a visitor's own toggle", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, "#/view/c1");
    const key = page.locator(".arc-key");
    await expect(key).not.toHaveAttribute("open");

    await key.locator("summary").click();
    await expect(key).toHaveAttribute("open");
    await page.reload();
    await settled(page);
    await expect(page.locator(".arc-key")).toHaveAttribute("open");
  });

  test("lists the icons the View draws: a Person and a System on C1, no Deployment Target", async ({ page }) => {
    await open(page, "#/view/c1");
    await page.locator(".arc-key summary").click();
    const icons = page.getByRole("list", { name: "Icons" });
    await expect(icons.getByRole("listitem").filter({ hasText: "Person" })).toBeVisible();
    await expect(icons.getByRole("listitem").filter({ hasText: /^System$/ })).toBeVisible();
    await expect(icons.locator('[data-key-icon="target"]')).toHaveCount(0);
  });

  test("an Infrastructure View's Key lists the Deployment Target icon", async ({ page }) => {
    await open(page, "#/view/infrastructure/prod");
    await page.locator(".arc-key summary").click();
    await expect(page.getByRole("list", { name: "Icons" }).locator('[data-key-icon="target"]')).toHaveText("Deployment Target");
  });
});

test.describe("fast navigation", () => {
  test("Views passed while a Layout runs are never laid out, and the last one draws", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { layouts: number; held: (() => void)[] | undefined };
      w.layouts = 0;
      window.Worker = class extends Worker {
        postMessage(message: unknown) {
          w.layouts++;
          super.postMessage(message);
        }
        set onmessage(handler: (event: MessageEvent) => void) {
          super.onmessage = (event) => (w.held ? w.held.push(() => handler(event)) : handler(event));
        }
      };
    });
    await open(page, "#/view/c1");
    const before = await page.evaluate(() => (window as unknown as { layouts: number }).layouts);
    await page.evaluate(() => ((window as unknown as { held: unknown[] }).held = []));
    for (const place of ["#/view/c2", "#/view/c2?closed=shop:checkout", "#/view/c2/payments:payments", "#/view/c2/shop:checkout"]) {
      await page.evaluate((h) => (location.hash = h), place);
      await expect(page.locator("[data-canvas]")).toHaveAttribute("data-state", "busy");
    }
    await page.evaluate(() => {
      const w = window as unknown as { held: (() => void)[] | undefined };
      const held = w.held!;
      w.held = undefined;
      for (const reply of held) reply();
    });
    await settled(page);
    await expect(node(page, "shop:cart")).toHaveAttribute("data-parent", "shop:checkout");
    await expect(node(page, "payments:payments")).toHaveCount(1);
    const firstAndNewest = 2;
    expect(await page.evaluate(() => (window as unknown as { layouts: number }).layouts)).toBe(before + firstAndNewest);
  });
});

test.describe("a Saved View that opens a box", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.decisions}` });

  test("− closes it into closed=, which a reload keeps, and + opens it again", async ({ page }) => {
    await open(page, "#/view/shop:checkout-open");
    await expect(node(page, "shop:cart")).toHaveAttribute("data-parent", "shop:checkout");

    await page.getByRole("button", { name: "Collapse Checkout" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/shop:checkout-open?closed=shop:checkout");
    await expect(node(page, "shop:cart")).toHaveCount(0);

    await page.reload();
    await settled(page);
    await expect(node(page, "shop:cart")).toHaveCount(0);

    await page.getByRole("button", { name: "Expand Checkout" }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/shop:checkout-open");
    await expect(node(page, "shop:cart")).toHaveAttribute("data-parent", "shop:checkout");
  });
});

test.describe("a card's description", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.bigBank}` });

  test("shows the Element's description under its name", async ({ page }) => {
    await open(page, "#/view/c1");
    await expect(node(page, "digital:customer").getByTestId("description")).toHaveText("A customer of the bank, with personal bank accounts.");
    await expect(node(page, "digital:customer").getByTestId("description")).toBeVisible();
  });
});
