import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { entered, node, open, settled } from "./support.ts";

test.use({ viewport: { width: 390, height: 844 } });

const panel = (page: Page) => page.getByRole("complementary", { name: "Panel" });
const box = async (page: Page, id: string) => (await node(page, id).boundingBox())!;

test.describe("the Panel as a phone bottom sheet", () => {
  test("opens at half height with the selected node still visible above it, and has no resize handle", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    await entered(panel(page));
    const sheet = (await panel(page).boundingBox())!;
    const canvas = (await page.locator("[data-canvas]").boundingBox())!;
    expect(sheet.width).toBe(390);
    expect(Math.abs(sheet.height - canvas.height / 2)).toBeLessThanOrEqual(2);
    expect(Math.round(sheet.y + sheet.height)).toBe(Math.round(canvas.y + canvas.height));
    await expect.poll(async () => (await box(page, "shop:cart")).y + (await box(page, "shop:cart")).height).toBeLessThanOrEqual(sheet.y);
    expect((await box(page, "shop:cart")).y).toBeGreaterThanOrEqual(canvas.y);
    await expect(page.getByRole("separator", { name: "Resize panel" })).toHaveCount(0);
  });

  test("a node selected low on the canvas pans up clear of the sheet", async ({ page }) => {
    await open(page, "#/view/c1");
    const canvas = (await page.locator("[data-canvas]").boundingBox())!;
    expect((await box(page, "shop:web")).y + (await box(page, "shop:web")).height).toBeGreaterThan(canvas.y + canvas.height / 2);
    await node(page, "shop:web").click();
    const sheet = (await panel(page).boundingBox())!;
    await expect.poll(async () => (await box(page, "shop:web")).y + (await box(page, "shop:web")).height).toBeLessThanOrEqual(sheet.y);
    expect((await box(page, "shop:web")).y).toBeGreaterThanOrEqual(canvas.y);
  });

  test("the zoom controls sit above the sheet on a Structural View, the sequence chart and the Step graph", async ({ page }) => {
    const expectAbove = async () => {
      const sheet = (await panel(page).boundingBox())!;
      for (const name of ["Zoom In", "Zoom Out", "Fit View"]) {
        const control = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
        expect(control.y + control.height).toBeLessThanOrEqual(sheet.y);
      }
    };
    await open(page, "#/view/c2?open=shop:checkout&sel=shop:cart");
    await expect(panel(page)).toBeVisible();
    await expectAbove();
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/shop:pay`);
    await settled(page);
    await expectAbove();
    await page.getByRole("button", { name: "Graph", exact: true }).click();
    await expectAbove();
  });

  test("tapping the head, or the grip by keyboard, expands the sheet to full height and back", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    const canvas = (await page.locator("[data-canvas]").boundingBox())!;
    const height = async () => (await panel(page).boundingBox())!.height;
    const half = await height();

    await panel(page).getByRole("heading", { name: "Cart" }).click();
    await expect.poll(height).toBeCloseTo(canvas.height, -1);
    await panel(page).getByRole("heading", { name: "Cart" }).click();
    await expect.poll(height).toBeCloseTo(half, -1);

    const grip = panel(page).getByRole("button", { name: "Expand panel" });
    await grip.focus();
    await page.keyboard.press("Enter");
    await expect(panel(page).getByRole("button", { name: "Collapse panel" })).toHaveAttribute("aria-expanded", "true");
    await expect.poll(height).toBeCloseTo(canvas.height, -1);
  });

  test("dragging the head up expands the sheet and down collapses it", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    // The heading sits in the head, so a drag on it drags the head.
    const head = panel(page).getByRole("heading", { level: 2 });
    const { x, y } = (await head.boundingBox())!;
    await page.mouse.move(x + 40, y + 20);
    await page.mouse.down();
    await page.mouse.move(x + 40, y - 120, { steps: 5 });
    await page.mouse.up();
    await expect(panel(page).getByRole("button", { name: "Collapse panel" })).toBeVisible();
    const top = (await head.boundingBox())!;
    await page.mouse.move(top.x + 40, top.y + 20);
    await page.mouse.down();
    await page.mouse.move(top.x + 40, top.y + 160, { steps: 5 });
    await page.mouse.up();
    await expect(panel(page).getByRole("button", { name: "Expand panel" })).toBeVisible();
  });

  test("Close works and returns focus to the node", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    await panel(page).getByRole("button", { name: "Close Cart" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByTestId("rf__node-shop:cart")).toBeFocused();
  });
});
