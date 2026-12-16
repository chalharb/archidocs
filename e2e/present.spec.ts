import { expect, test, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { hash, node, open, settled } from "./support.ts";

const STRUCTURAL = "#/view/c2";
const DYNAMIC = `${SITES.checkout}#/view/shop:full-checkout`;

const present = (page: Page) => page.getByRole("button", { name: "Present", exact: true });
const controls = (page: Page) => page.getByRole("group", { name: "Presenting" });
const exit = (page: Page) => controls(page).getByRole("button", { name: "Exit" });
const rail = (page: Page) => page.getByRole("navigation", { name: "Rail" });
const options = (page: Page) => page.getByRole("button", { name: "Options", exact: true });

async function startPresenting(page: Page) {
  await present(page).click();
  await expect(exit(page)).toBeVisible();
  await settled(page);
}

async function expectNormalViewer(page: Page) {
  await expect(rail(page)).toBeVisible();
  await expect(options(page)).toBeVisible();
  await expect(controls(page)).toHaveCount(0);
}

const canvasBox = (page: Page) => page.locator("[data-canvas]").evaluate((el) => el.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number });

test.describe("Presentation mode, in the window", () => {
  for (const [name, place] of [
    ["a Structural View", STRUCTURAL],
    ["a Dynamic View", DYNAMIC],
  ] as const) {
    test(`Present on ${name} shows only the diagram, Exit brings the chrome back at the same place`, async ({ page }) => {
      await page.goto(place.startsWith("#") ? `./${place}` : place);
      await settled(page);
      const before = hash(page);
      await startPresenting(page);

      await expect(rail(page)).toBeHidden();
      await expect(options(page)).toBeHidden();
      await expect(present(page)).toBeHidden();
      await expect(page.getByRole("button", { name: "Zoom In" })).toBeHidden();
      expect(hash(page)).toBe(before);
      // The canvas takes the whole window, with no plate row above it.
      const size = page.viewportSize()!;
      const box = await canvasBox(page);
      expect(box).toMatchObject({ x: 0, y: 0, width: size.width, height: size.height });

      await exit(page).click();
      await expectNormalViewer(page);
      await expect(present(page)).toBeFocused();
      expect(hash(page)).toBe(before);
      const back = await canvasBox(page);
      expect(back.y).toBeGreaterThan(0);
    });
  }

  test("the drawing refits to the space it gains, and grows no more than 1.6 times", async ({ page }) => {
    await open(page, "#/view/c1");
    const width = () => node(page, "shop:shop").or(page.locator("[data-node]").first()).evaluate((el) => el.getBoundingClientRect().width);
    const normal = await width();
    await startPresenting(page);
    await expect.poll(width).toBeGreaterThan(normal);
    expect(await width()).toBeLessThanOrEqual(normal * 1.6 + 1);
    await exit(page).click();
    await settled(page);
    await expect.poll(width).toBeCloseTo(normal, 0);
  });

  test("a reload keeps the mode; a copied link opened in a new tab shows the normal viewer", async ({ page, browser }) => {
    await open(page, `${STRUCTURAL}/shop:checkout`);
    await startPresenting(page);
    const link = page.url();
    await page.reload();
    await settled(page);
    await expect(exit(page)).toBeVisible();
    await expect(options(page)).toBeHidden();
    expect(page.url()).toBe(link);

    const other = await browser.newPage();
    await other.goto(link);
    await settled(other);
    await expectNormalViewer(other);
    await other.close();
  });

  test("Present is absent at 640px and narrower, and a narrow window or reload never traps a presenter", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 800 });
    await open(page, STRUCTURAL);
    await expect(present(page)).toBeHidden();

    await page.setViewportSize({ width: 1000, height: 800 });
    await startPresenting(page);
    await page.setViewportSize({ width: 600, height: 800 });
    await expectNormalViewer(page);
    await page.reload();
    await settled(page);
    await expectNormalViewer(page);
    // Widening again goes on presenting, as the tab still holds the mode.
    await page.setViewportSize({ width: 1000, height: 800 });
    await expect(exit(page)).toBeVisible();
  });

  test("opening a box, going deeper, panning and zooming, and / work while presenting", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await page.getByRole("button", { name: "Expand Cart" }).click();
    await expect.poll(() => hash(page)).toContain("open=");
    await settled(page);
    await page.getByRole("button", { name: "Collapse Cart" }).click();
    await settled(page);

    await page.getByRole("button", { name: "Open Cart's View" }).first().click();
    await settled(page);
    await expect(exit(page)).toBeVisible();
    expect(hash(page)).toContain("/view/");

    const flow = page.locator(".react-flow__viewport");
    const transform = () => flow.evaluate((el) => getComputedStyle(el).transform);
    const start = await transform();
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 200);
    await expect.poll(transform).not.toBe(start);

    await page.keyboard.press("/");
    const find = page.getByRole("dialog", { name: "Find" });
    await expect(find).toBeVisible();
    await find.getByRole("searchbox", { name: "Find" }).fill("Payments");
    await page.keyboard.press("Enter");
    await expect(find).toBeHidden();
    await expect(exit(page)).toBeVisible();
  });

  test("the controls reach Find by button, with a Close button, and show nothing of the Panel", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await controls(page).getByRole("button", { name: "Find" }).click();
    const find = page.getByRole("dialog", { name: "Find" });
    await expect(find).toBeVisible();
    await find.getByRole("button", { name: "Close" }).click();
    await expect(find).toBeHidden();

    // Selecting shows no Panel and no text until the caption lands.
    await node(page, "shop:cart").getByTestId("name").click();
    await expect(node(page, "shop:cart")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("complementary", { name: "Panel" })).toHaveCount(0);
    // A click on empty canvas clears the selection, without Escape.
    await page.mouse.click(3, 3);
    await expect(node(page, "shop:cart")).not.toHaveAttribute("aria-selected", "true");
  });

  test("Escape closes Find, then the selection, then the Lens, then the mode, one per press", async ({ page }) => {
    await open(page, `${STRUCTURAL}?team=payments-team&sel=shop:cart`);
    await startPresenting(page);
    const find = page.getByRole("dialog", { name: "Find" });
    await page.keyboard.press("/");
    await expect(find).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(find).toBeHidden();
    expect(hash(page)).toContain("sel=shop:cart");
    await expect(exit(page)).toBeVisible();

    await page.keyboard.press("Escape");
    expect(hash(page)).not.toContain("sel=");
    expect(hash(page)).toContain("team=");
    await expect(exit(page)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect.poll(() => hash(page)).not.toContain("team=");
    await expect(exit(page)).toBeVisible();

    await page.keyboard.press("Escape");
    await expectNormalViewer(page);
  });

  test("on a Dynamic View Escape takes the Step, then the mode", async ({ page }) => {
    await page.goto(`${DYNAMIC}`);
    await settled(page);
    await startPresenting(page);
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => hash(page)).toContain("step=");
    await page.keyboard.press("Escape");
    await expect.poll(() => hash(page)).not.toContain("step=");
    await expect(exit(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expectNormalViewer(page);
  });

  test("the Key opens below the controls and leaves the normal viewer's Key as it was", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    const gesture = page.getByText("Shift-click picks for export");
    await expect(gesture).toBeHidden();
    const key = controls(page).getByRole("button", { name: "Key" });
    await key.click();
    await expect(gesture).toBeVisible();
    const [bar, shown] = await Promise.all([controls(page).boundingBox(), gesture.boundingBox()]);
    expect(shown!.y).toBeGreaterThan(bar!.y + bar!.height - 1);
    expect(await page.evaluate(() => window.localStorage.getItem("archidocs.key"))).toBeNull();

    await key.click();
    await expect(gesture).toBeHidden();
    await key.click();
    await exit(page).click();
    // The Key is as the normal viewer had it: folded.
    await expect(page.getByText("Shift-click picks for export")).toBeHidden();
    expect(await page.evaluate(() => window.localStorage.getItem("archidocs.key"))).toBeNull();
  });

  test("a browser whose storage throws still presents and exits", async ({ page }) => {
    await page.addInitScript(() => {
      const refuse = () => {
        throw new DOMException("blocked", "SecurityError");
      };
      Object.defineProperty(window, "sessionStorage", { get: refuse });
    });
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expect(options(page)).toBeHidden();
    await exit(page).click();
    await expectNormalViewer(page);
  });

  test("everything works by keyboard: Present, Tab through the controls, Exit", async ({ page }) => {
    await open(page, STRUCTURAL);
    await present(page).focus();
    await page.keyboard.press("Enter");
    await expect(exit(page)).toBeVisible();
    // Focus lands in the controls, which Tab walks through: Find, Key, Exit.
    await expect(controls(page).getByRole("button", { name: "Find" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(controls(page).getByRole("button", { name: "Key" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(exit(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectNormalViewer(page);
    await expect(present(page)).toBeFocused();
  });

  test("controls, Key and Find read at 1.5 times the normal text size", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await controls(page).getByRole("button", { name: "Key" }).click();
    await controls(page).getByRole("button", { name: "Find" }).click();
    for (const el of [controls(page), page.getByText("Shift-click picks for export"), page.getByRole("dialog", { name: "Find" })]) {
      await expect(el).toBeVisible();
      // zoom doesn't inherit: the product up the tree is what the reader sees.
      const zoom = await el.evaluate((e) => {
        let z = 1;
        for (let n: Element | null = e; n; n = n.parentElement) z *= Number(getComputedStyle(n).zoom) || 1;
        return z;
      });
      expect(zoom).toBe(1.5);
    }
  });
});
