import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { hash, node, open, settled } from "./support.ts";

// Big Bank's workspace.yaml sets `viewer: twoWay: combine: true` and `flow: style: dots`.
test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.bigBank}` });

const line = (page: Page, from: string, to: string) => page.locator(`path[data-edge-from="${from}"][data-edge-to="${to}"]`);
/** A point on an edge, as near its middle as the pointer can reach it there. */
const middleOf = (page: Page, from: string, to: string) =>
  page.locator(`[data-edge-hit="${from}>${to}"]`).evaluate((p: SVGPathElement) => {
    const length = p.getTotalLength();
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const at = p.getPointAtLength(length * t);
      const { x, y } = new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
      if (document.elementFromPoint(x, y) === p) return { x, y };
    }
    throw new Error(`No point of ${p.dataset.edgeHit} is on top`);
  });
const twoWayLines = (page: Page) => page.locator("path[data-two-way]");

test("draws a two-way pair as one line, lists it by direction, and splits it when a box opens", async ({ page }) => {
  await open(page, "#/view/c2?closed=digital:internet-banking,identity:identity");
  await expect(line(page, "digital:internet-banking", "identity:identity")).toHaveAttribute("data-two-way", "");
  await expect(line(page, "identity:identity", "digital:internet-banking")).toHaveCount(0);

  const middle = await middleOf(page, "digital:internet-banking", "identity:identity");
  // The hovered line moves to draw last, so the click waits for the hover to land.
  await page.mouse.move(middle.x, middle.y);
  await expect(line(page, "digital:internet-banking", "identity:identity").locator("..")).toHaveClass(/arc-hovered/);
  await page.mouse.click(middle.x, middle.y);
  const panel = page.getByRole("complementary", { name: "Relationship" });
  await expect(panel).toContainText("Two-way relationship · 2 declared");
  await expect(panel.getByRole("region", { name: "Identity Platform to Internet Banking System" })).toContainText("Returns signed-in customers to");

  await node(page, "digital:internet-banking").getByRole("button", { name: "Expand Internet Banking System" }).click();
  await settled(page);
  await expect(twoWayLines(page)).toHaveCount(0);
  await expect(line(page, "digital:api", "identity:identity")).toHaveCount(1);
  await expect(line(page, "identity:identity", "digital:web-app")).toHaveCount(1);
});

test("rewrites a link to a two-way line with its ends reversed in the line's own order", async ({ page }) => {
  await open(page, "#/view/c1?rel=identity:identity,digital:internet-banking");
  await expect(page.getByRole("complementary", { name: "Relationship" })).toContainText("Two-way relationship");
  await expect.poll(() => hash(page)).toBe("#/view/c1?rel=digital:internet-banking,identity:identity");
});

test("moves a hovered line the way it flows, and keeps it still with reduced motion", async ({ page }) => {
  await open(page, "#/view/c1");
  const middle = await middleOf(page, "digital:customer", "digital:internet-banking");
  await expect(page.locator(".arc-flowing")).toHaveCount(0);
  await page.mouse.move(middle.x, middle.y);
  await expect(page.locator(".arc-flowing circle").first()).toBeAttached();

  await page.mouse.move(0, 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(middle.x, middle.y);
  await expect(line(page, "digital:customer", "digital:internet-banking").locator("..")).toHaveClass(/arc-hovered/);
  await expect(page.locator(".arc-flowing")).toHaveCount(0);
});

test("keeps keyboard focus on a line it lights, while the pointer rests on another", async ({ page }) => {
  await open(page, "#/view/c1");
  const rest = await middleOf(page, "digital:customer", "digital:internet-banking");
  await page.mouse.move(rest.x, rest.y);
  await expect(line(page, "digital:customer", "digital:internet-banking").locator("..")).toHaveClass(/arc-hovered/);
  await page.locator('.react-flow__edge[data-id="digital:internet-banking>core:mainframe-banking"]').focus();
  await page.keyboard.press("Tab");
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-id"));
  await expect.poll(focused).toBe("digital:internet-banking>identity:identity");
  await expect(line(page, "digital:internet-banking", "identity:identity").locator("..")).toHaveClass(/arc-hovered/);
  await expect(line(page, "digital:customer", "digital:internet-banking").locator("..")).toHaveClass(/arc-hovered/);
  await page.waitForTimeout(300);
  expect(await focused()).toBe("digital:internet-banking>identity:identity");

  await page.mouse.move(2, 2);
  await expect(line(page, "digital:customer", "digital:internet-banking").locator("..")).not.toHaveClass(/arc-hovered/);
  expect(await focused()).toBe("digital:internet-banking>identity:identity");
  await expect(line(page, "digital:internet-banking", "identity:identity").locator("..")).toHaveClass(/arc-hovered/);
});

test("relays a dot along a picked route without hover", async ({ page }) => {
  await open(page, "#/view/c1?picks=digital:customer,digital:internet-banking,payments:payments");
  await expect(line(page, "digital:customer", "digital:internet-banking").locator("..")).toHaveClass(/arc-route/);
  await expect(page.locator(".arc-flowing")).toHaveCount(2);
  await expect(page.locator(".arc-flowing circle")).toHaveCount(2);
});
