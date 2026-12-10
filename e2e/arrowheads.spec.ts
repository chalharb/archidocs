import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { open } from "./support.ts";

/** Each drawn edge with an arrowhead whose head paints a different colour from its line, as "from>to line head". */
function mismatches(page: Page) {
  return page.locator("path[data-edge-from][marker-end]").evaluateAll((paths) =>
    paths.flatMap((path) => {
      const id = getComputedStyle(path).markerEnd.match(/#([^"')]+)/)?.[1];
      const head = id ? document.getElementById(decodeURIComponent(id))?.querySelector("polyline") : null;
      const line = getComputedStyle(path).stroke;
      if (!head) return [`${path.dataset.edgeFrom}>${path.dataset.edgeTo} ${line} no-head`];
      const { fill: headFill, stroke: headStroke } = getComputedStyle(head);
      return headFill === line && headStroke === line ? [] : [`${path.dataset.edgeFrom}>${path.dataset.edgeTo} ${line} ${headFill}/${headStroke}`];
    }),
  );
}

async function expectHeadsMatch(page: Page) {
  expect(await page.locator("path[data-edge-from][marker-end]").count()).toBeGreaterThan(0);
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
