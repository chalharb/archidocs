import { expect, test, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { clickEmptyCanvas, controls, exit, hash, node, settled, startPresenting } from "./support.ts";

const PAY = `${SITES.checkout}#/view/shop:pay`;
const DECISIONS = `${SITES.decisions}#/view/c2`;

const caption = (page: Page) => page.getByRole("region", { name: "Caption" });
const detailsButton = (page: Page) => caption(page).getByRole("button", { name: "Details" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Panel" });

async function present(page: Page, place: string) {
  await page.goto(place);
  await settled(page);
  await startPresenting(page);
}

/** The drawing's camera and the canvas's box: what must not change when the caption comes and goes. */
const read = (page: Page) =>
  page.evaluate(() => ({
    viewport: document.querySelector<HTMLElement>(".react-flow__viewport")!.style.transform,
    canvas: document.querySelector("[data-canvas]")!.getBoundingClientRect().toJSON(),
  }));

/** The camera once it has come to rest after a fit. */
async function camera(page: Page) {
  let last = await read(page);
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const now = await read(page);
    if (JSON.stringify(now) === JSON.stringify(last)) return now;
    last = now;
  }
  throw new Error("the camera never came to rest");
}

test.describe("Presentation mode: the caption and Details", () => {
  test("an Element's caption names its kind, Owner and technology, and what it calls and is used by", async ({ page }) => {
    await present(page, `${SITES.landscape}#/view/c2?sel=shop:events`);
    await expect(caption(page).getByRole("heading", { name: "Events" })).toBeVisible();
    await expect(caption(page)).toContainText("Kafka");
    await expect(caption(page)).toContainText("Storefront");
  });

  test("connections come from the drawn edges, so an Element shows what its parts call and what calls them", async ({ page }) => {
    // Checkout declares no Relationship of its own: its parts do, and C1 draws their edges on it.
    await present(page, `${SITES.landscape}#/view/c1?sel=shop:checkout`);
    await expect(caption(page)).toContainText("Calls Payments");
    await expect(caption(page)).toContainText("Used by Payments, Web");
  });

  test("an edge's caption names its two ends and what it carries", async ({ page }) => {
    await present(page, `${DECISIONS}/shop:checkout?rel=shop:cart,shop:cart-db`);
    await expect(caption(page).getByRole("heading", { name: "Cart → Cart DB" })).toBeVisible();
    await expect(caption(page)).toContainText("Reads and writes carts");
  });

  test("a Step's caption names its number, kind and ends", async ({ page }) => {
    await present(page, `${PAY}?step=2`);
    await expect(caption(page).getByRole("heading", { name: "Step 2" })).toBeVisible();
    await expect(caption(page)).toContainText("Payments API → Fraud Scorer");
    await expect(caption(page)).toContainText("Scores transactions");
  });

  test("an Element shown on a Dynamic View's Step takes the caption over the Step's", async ({ page }) => {
    await present(page, `${PAY}?step=2&sel=payments:fraud-scorer`);
    await expect(caption(page).getByRole("heading", { name: "Fraud Scorer" })).toBeVisible();
  });

  test("with nothing selected there is no caption, and I opens nothing", async ({ page }) => {
    await present(page, `${SITES.landscape}#/view/c2`);
    await expect(caption(page).getByRole("heading")).toHaveCount(0);
    await expect(detailsButton(page)).toHaveCount(0);
    await page.keyboard.press("i");
    await expect(panel(page)).toHaveCount(0);
  });

  test("the drawing stays still when the caption appears, changes and goes", async ({ page }) => {
    await present(page, `${SITES.landscape}#/view/c2`);
    const before = await camera(page);
    await node(page, "shop:cart").click();
    await expect(caption(page).getByRole("heading", { name: "Cart" })).toBeVisible();
    expect(await camera(page)).toEqual(before);
    await node(page, "shop:web").click();
    await expect(caption(page).getByRole("heading", { name: "Web" })).toBeVisible();
    expect(await camera(page)).toEqual(before);
    await clickEmptyCanvas(page);
    await expect(caption(page).getByRole("heading")).toHaveCount(0);
    expect(await camera(page)).toEqual(before);
  });

  test("a live region is in the page before its text changes, and says it once", async ({ page }) => {
    await present(page, `${SITES.landscape}#/view/c2`);
    const live = caption(page).getByRole("status");
    await expect(live).toHaveCount(1);
    await expect(live).toBeEmpty();
    await node(page, "shop:cart").click();
    await expect(live).toContainText("Cart");
    await expect(page.getByRole("status").filter({ hasText: "Cart" })).toHaveCount(1);
    await expect(live).not.toHaveAttribute("aria-live", /.*/);
  });

  test("a changed Element in a Compare says so", async ({ page }) => {
    await present(page, `${SITES.history}#/view/c2?vs=v1&sel=shop:wishlist`);
    await expect(caption(page)).toContainText("Added in this comparison");
  });

  test("a long description is held to a few lines and never reaches the controls, just above 640px", async ({ page }) => {
    await page.setViewportSize({ width: 660, height: 600 });
    await present(page, `${SITES.bigBank}#/view/c1?sel=payments:card-network`);
    await expect(caption(page)).toContainText("External");
    const [strip, bar] = await Promise.all([caption(page).boundingBox(), controls(page).boundingBox()]);
    expect(strip!.x).toBeGreaterThanOrEqual(0);
    expect(strip!.x + strip!.width).toBeLessThanOrEqual(660);
    expect(strip!.y).toBeGreaterThan(bar!.y + bar!.height);
    expect(strip!.y + strip!.height).toBeLessThanOrEqual(600);
  });

  test("I and the Details button open the Panel over the diagram, and I and Close return to the caption", async ({ page }) => {
    await present(page, `${DECISIONS}?sel=shop:cart`);
    const before = await camera(page);

    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("heading", { name: "Cart" })).toBeFocused();
    await expect(panel(page).getByRole("tab", { name: "URLs" })).toBeVisible();
    expect(await camera(page)).toEqual(before);
    await page.keyboard.press("i");
    await expect(panel(page)).toHaveCount(0);
    await expect(caption(page).getByRole("heading", { name: "Cart" })).toBeVisible();

    await detailsButton(page).click();
    await expect(panel(page)).toBeVisible();
    // The Panel's text is 1.5 times the normal viewer's.
    expect(await panel(page).evaluate((el) => getComputedStyle(el).zoom)).toBe("1.5");
    await panel(page).getByRole("button", { name: "Close Cart" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(caption(page).getByRole("heading", { name: "Cart" })).toBeVisible();
    await expect(page.locator(":focus")).not.toHaveCount(0);
    await expect(page.locator("body")).not.toBeFocused();
    expect(hash(page)).toContain("sel=shop:cart");
  });

  test("Details keeps its stack: an ADR opens over the Element, Escape goes back, then closes Details, then the selection", async ({ page }) => {
    await present(page, `${SITES.decisions}#/view/c2?sel=shop:cart`);
    await page.keyboard.press("i");
    await panel(page).getByRole("tab", { name: /ADRs/ }).click();
    await panel(page).getByRole("button", { name: /Keep carts in Redis/ }).click();
    await expect.poll(() => hash(page)).toContain("adr=shop:0002");
    await expect(panel(page).getByRole("button", { name: "← Back to Cart" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect.poll(() => hash(page)).not.toContain("adr=");
    await expect(panel(page).getByRole("heading", { name: "Cart" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    expect(hash(page)).toContain("sel=shop:cart");
    await page.keyboard.press("Escape");
    await expect.poll(() => hash(page)).not.toContain("sel=");
    await expect(exit(page)).toBeVisible();
  });

  test("Details has no Back to a level with nothing to show: Escape closes it", async ({ page }) => {
    await present(page, `${PAY}?step=2&sel=payments:fraud-scorer`);
    await page.keyboard.press("i");
    await expect(panel(page).getByRole("heading", { name: "Fraud Scorer" })).toBeVisible();
    await page.keyboard.press("Escape");
    // Back from the Element lands on the Step, which the caption shows.
    await expect.poll(() => hash(page)).not.toContain("sel=");
    await expect(panel(page).getByRole("heading", { name: "Step 2" })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: /Back to/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    expect(hash(page)).toContain("step=2");
    await page.keyboard.press("Escape");
    await expect.poll(() => hash(page)).not.toContain("step=");
  });

  test("an ADR alone in the Place shows in Details, which clears it again on closing", async ({ page }) => {
    await present(page, `${DECISIONS}?adr=shop:0002`);
    await expect(caption(page).getByRole("heading")).toHaveCount(0);
    await page.keyboard.press("i");
    await expect(panel(page).getByRole("heading", { name: /Keep carts in Redis/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    expect(hash(page)).toBe("#/view/c2");
    await expect(exit(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(controls(page)).toHaveCount(0);
  });

  test("selecting something else keeps Details open on it, and clearing the selection closes it", async ({ page }) => {
    await present(page, `${SITES.landscape}#/view/c2?sel=shop:cart`);
    await page.keyboard.press("i");
    await node(page, "shop:web").click();
    await expect(panel(page).getByRole("heading", { name: "Web" })).toBeFocused();
    await clickEmptyCanvas(page);
    await expect(panel(page)).toHaveCount(0);
    await expect(caption(page).getByRole("heading")).toHaveCount(0);
    // Details stays closed for the next selection.
    await node(page, "shop:cart").click();
    await expect(caption(page).getByRole("heading", { name: "Cart" })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test("Details is not in the Place, and leaving the mode closes it", async ({ page }) => {
    await present(page, `${SITES.landscape}#/view/c2?sel=shop:cart`);
    const before = hash(page);
    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    expect(hash(page)).toBe(before);
    await exit(page).click();
    await startPresenting(page);
    await expect(caption(page).getByRole("heading", { name: "Cart" })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test("with single-key shortcuts off, I does nothing and the Details button works", async ({ page }) => {
    await page.goto(`${SITES.landscape}#/view/c2?sel=shop:cart`);
    await settled(page);
    await page.getByRole("button", { name: "Preferences" }).click();
    await page.getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await page.keyboard.press("Escape");
    await startPresenting(page);
    await expect(detailsButton(page)).not.toHaveAttribute("aria-keyshortcuts");
    await page.keyboard.press("i");
    await expect(panel(page)).toHaveCount(0);
    await detailsButton(page).click();
    await expect(panel(page)).toBeVisible();
  });

  test("the Preferences list names I under While presenting, last, and drops it with the switch", async ({ page }) => {
    await page.goto(`${SITES.landscape}#/view/c2`);
    await settled(page);
    await page.getByRole("button", { name: "Preferences" }).click();
    const list = page.getByRole("region", { name: "Keyboard shortcuts" });
    const row = list.locator('dl[aria-label="While presenting"]');
    await expect(list.getByRole("heading", { level: 4 }).last()).toHaveText("While presenting");
    await expect(row.locator("kbd")).toHaveText(["I"]);
    await page.getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await expect(row.locator("kbd")).toHaveCount(0);
  });
});
