import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { open } from "./support.ts";

/** Each drawn edge with a head (at either end, or a two-way line's mark at its middle) painted a different colour from its line, as "from>to line head". */
function mismatches(page: Page) {
  return page.locator("path[data-edge-from]").evaluateAll((paths) =>
    paths.flatMap((path) => {
      const line = getComputedStyle(path).stroke;
      const style = getComputedStyle(path);
      const ends = [style.markerStart, style.markerEnd].filter((m) => m !== "none").map((m) => document.getElementById(m.match(/#([^"')]+)/)?.[1] ?? "")?.querySelector("polyline"));
      const mid = path.parentElement!.querySelector(".arc-two-way-heads");
      return [...ends, ...(mid ? [mid] : [])].flatMap((head) => {
        if (!head) return [`${path.dataset.edgeFrom}>${path.dataset.edgeTo} ${line} no-head`];
        const { fill, stroke } = getComputedStyle(head);
        return fill === line && (stroke === line || stroke === "none") ? [] : [`${path.dataset.edgeFrom}>${path.dataset.edgeTo} ${line} ${fill}/${stroke}`];
      });
    }),
  );
}

async function expectHeadsMatch(page: Page, heads = "path[data-edge-from][marker-end]") {
  expect(await page.locator(heads).count()).toBeGreaterThan(0);
  expect(await mismatches(page)).toEqual([]);
}

/** Hovers the middle of an edge's hit target. */
async function hoverEdge(page: Page, id: string) {
  const at = await page.locator(`.arc-edge-hit[data-edge-hit="${id}"]`).evaluate((p: SVGPathElement) => {
    const mid = p.getPointAtLength(p.getTotalLength() / 2);
    return new DOMPoint(mid.x, mid.y).matrixTransform(p.getScreenCTM()!);
  });
  await page.mouse.move(at.x, at.y);
  await expect(page.locator(".arc-flow")).toHaveClass(/arc-hovering/);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`every arrowhead is its edge's colour, ${colorScheme}`, () => {
    test.beforeEach(({ page }) => page.emulateMedia({ colorScheme, reducedMotion: "reduce" }));

    test("at rest, with a selection, while hovering, under an Impact Lens and with a picked edge", async ({ page }) => {
      await open(page, "#/view/c2?open=shop:checkout");
      await expectHeadsMatch(page);

      await open(page, "#/view/c2?open=shop:checkout&sel=shop:cart");
      await expectHeadsMatch(page);
      await hoverEdge(page, "shop:shopper>shop:web");
      await expectHeadsMatch(page);

      await open(page, "#/view/c2?open=shop:checkout&sel=shop:cart&impact=shop:cart&way=both");
      await page.mouse.move(2, 2);
      await expectHeadsMatch(page);
      await hoverEdge(page, "shop:shopper>shop:web");
      await expectHeadsMatch(page);

      await open(page, "#/view/c2?open=shop:checkout&rel=shop:web,shop:cart");
      await expect(page.locator(".arc-edge-picked")).toHaveCount(1);
      await expectHeadsMatch(page);
    });

    test.describe("history", () => {
      test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.history}` });

      test("with added, removed and changed edges", async ({ page }) => {
        await open(page, "#/view/c2?vs=v1");
        await expect(page.locator("path[data-change]").first()).toBeVisible();
        await expectHeadsMatch(page);
      });
    });

    test.describe("two-way lines", () => {
      // Big Bank's workspace.yaml sets `viewer: twoWay: combine: true` and `flow: style: dots`.
      test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.bigBank}` });

      test("with a head at each end, at rest, hovered and selected", async ({ page }) => {
        await open(page, "#/view/c1");
        await expectHeadsMatch(page, "path[data-two-way][marker-start]");
        await hoverEdge(page, "digital:internet-banking>identity:identity");
        await expectHeadsMatch(page, "path[data-two-way][marker-start]");
        await open(page, "#/view/c1?sel=digital:customer");
        await page.mouse.move(2, 2);
        await expectHeadsMatch(page, "path[data-two-way][marker-start]");
      });

      test("with `marker: mid`, at rest, hovered and picked", async ({ page }) => {
        await page.route("**/workspace.bundle.json", async (route) => {
          const response = await route.fetch();
          await route.fulfill({ response, body: (await response.text()).replace(/("marker":\s*)"ends"/, '$1"mid"') });
        });
        await open(page, "#/view/c1");
        await expectHeadsMatch(page, ".arc-two-way-heads");
        await hoverEdge(page, "digital:internet-banking>identity:identity");
        await expectHeadsMatch(page, ".arc-two-way-heads");
        await open(page, "#/view/c1?rel=digital:internet-banking,identity:identity");
        await expect(page.locator(".arc-edge-picked .arc-two-way-heads")).toHaveCount(1);
        await expectHeadsMatch(page, ".arc-two-way-heads");
      });
    });

    test.describe("a Dynamic View's graph", () => {
      test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.checkout}` });

      test("with a Step's edge lit", async ({ page }) => {
        await page.goto("./#/view/shop:pay?step=4&mode=graph");
        await expect(page.locator(".arc-edge.arc-lit")).toHaveCount(1);
        await expectHeadsMatch(page);
      });
    });
  });
}
