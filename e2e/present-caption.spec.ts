import { expect, test, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { clickEmptyCanvas, controls, exit, hash, node, press, settled, startPresenting } from "./support.ts";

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

  test("a caption shows an Element's summary, and the Panel heads with the summary over the description", async ({ page }) => {
    await page.route("**/workspace.bundle.json", async (route) => {
      const bundle = await (await route.fetch()).json();
      const cart = bundle.elements.find((el: { id: string }) => el.id === "shop:cart");
      cart.summary = "Holds the *open* baskets in cart_store";
      cart.description = "Keeps **every** open basket.\n\nSecond paragraph about expiry.";
      await route.fulfill({ json: bundle });
    });
    await present(page, `${SITES.landscape}#/view/c2?sel=shop:cart`);
    // The short text is plain: its Markdown-like characters show as written.
    await expect(caption(page)).toContainText("Holds the *open* baskets in cart_store");
    await expect(caption(page)).not.toContainText("Second paragraph");
    await page.keyboard.press("i");
    // The Summary heads the Panel, under the Team; the Overview tab keeps the description alone.
    await expect(panel(page).locator(".arc-panel-head")).toContainText("Holds the *open* baskets in cart_store");
    await expect(panel(page).getByRole("tabpanel")).not.toContainText("Holds the *open* baskets");
    await expect(panel(page)).toContainText("Second paragraph about expiry.");
    await expect(panel(page).locator("strong", { hasText: "every" })).toBeVisible();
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

  for (const [width, height] of [
    [641, 700],
    [641, 420],
    [800, 700],
    [1440, 500],
  ] as const)
    test(`at ${width}x${height} long text ends in "…": nothing is cut off at the foot of the strip`, async ({ page }) => {
      const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
      await page.route("**/workspace.bundle.json", async (route) => {
        const bundle = await (await route.fetch()).json();
        for (const el of bundle.elements) {
          el.name = `${el.name} ${words(15)}`;
          if (el.id === "shop:cart") el.description = words(150);
        }
        await route.fulfill({ json: bundle });
      });
      await page.setViewportSize({ width, height });
      await present(page, `${SITES.landscape}#/view/c2?sel=shop:cart`);
      await expect(caption(page)).toContainText("word149");
      await expect(caption(page)).toContainText("Used by");
      const strip = await caption(page).evaluate((el) => ({ content: el.scrollHeight, shown: el.clientHeight }));
      expect(strip.content).toBeLessThanOrEqual(strip.shown);
      const [box, bar] = [(await caption(page).boundingBox())!, (await controls(page).boundingBox())!];
      expect(box.y).toBeGreaterThan(bar.y + bar.height);
    });

  test("an edge that carries more than 3 Relationships says how many more", async ({ page }) => {
    await page.route("**/workspace.bundle.json", async (route) => {
      const bundle = await (await route.fetch()).json();
      const first = bundle.relationships.find((r: { from: string; to: string }) => r.from === "shop:web" && r.to === "shop:cart");
      for (let i = 0; i < 4; i++) bundle.relationships.push({ ...first, description: `Extra ${i}` });
      await route.fulfill({ json: bundle });
    });
    await present(page, `${SITES.landscape}#/view/c2?rel=shop:web,shop:cart`);
    await expect(caption(page)).toContainText("5 declared");
    await expect(caption(page)).toContainText("and 2 more");
  });

  for (const width of [641, 800, 1080, 1081, 1440])
    test(`at ${width}px Details stays clear of the controls, and wide enough to read`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await present(page, `${SITES.landscape}#/view/c2?sel=shop:cart`);
      await page.keyboard.press("i");
      // It slides in.
      await expect.poll(async () => (await panel(page).boundingBox())!.x + (await panel(page).boundingBox())!.width).toBeCloseTo(width, 0);
      const [box, bar] = [(await panel(page).boundingBox())!, (await controls(page).boundingBox())!];
      expect(box.x >= bar.x + bar.width || box.y >= bar.y + bar.height).toBe(true);
      expect(box.width).toBeGreaterThanOrEqual(500);
      expect(box.y + box.height).toBeLessThanOrEqual(700);
    });

  test("two Relationships with the same text show once, and go with their edge", async ({ page }) => {
    await page.route("**/workspace.bundle.json", async (route) => {
      const bundle = await (await route.fetch()).json();
      const first = bundle.relationships.find((r: { from: string; to: string }) => r.from === "shop:web" && r.to === "shop:cart");
      first.description = "Same";
      bundle.relationships.push({ ...first });
      await route.fulfill({ json: bundle });
    });
    await present(page, `${SITES.landscape}#/view/c2?rel=shop:web,shop:cart`);
    await expect(caption(page).getByText("Same")).toHaveCount(1);
    await page.evaluate(() => (location.hash = "#/view/c2?rel=shop:cart,shop:cart-db"));
    await expect(caption(page)).toContainText("Reads and writes carts");
    await expect(caption(page)).not.toContainText("Same");
  });

  test("Space presses the Details button on a Dynamic View, and starts no playback", async ({ page }) => {
    await present(page, `${PAY}?step=1`);
    await detailsButton(page).focus();
    await page.keyboard.press("Space");
    await expect(panel(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Pause" })).toHaveCount(0);
    expect(hash(page)).toContain("step=1");
  });

  test("a click on empty canvas with Details open leaves the focus off the controls", async ({ page }) => {
    await present(page, `${PAY}?step=1`);
    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await clickEmptyCanvas(page);
    await expect(panel(page)).toHaveCount(0);
    await expect(controls(page).locator(":focus")).toHaveCount(0);
  });

  test("Details does not come back after a Revision that isn't there", async ({ page }) => {
    await present(page, `${DECISIONS}?sel=shop:cart`);
    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await page.evaluate(() => (location.hash = "#/view/c2?at=nope&sel=shop:cart"));
    await expect(page.getByText(/No Revision/)).toBeVisible();
    await page.evaluate(() => (location.hash = "#/view/c2?sel=shop:cart"));
    await expect(caption(page).getByRole("heading", { name: "Cart" })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test("closing Details on a Step focuses the Details button", async ({ page }) => {
    await present(page, `${PAY}?step=2`);
    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("i");
    await expect(detailsButton(page)).toBeFocused();
  });

  test("I and the Details button open the Panel over the diagram, and I and Close return to the caption", async ({ page }) => {
    await present(page, `${DECISIONS}?sel=shop:cart`);
    const before = await camera(page);

    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("heading", { name: "Cart" })).toBeFocused();
    await expect(panel(page).getByRole("tab", { name: "URLs" })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Both ways impact" })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Connect to…" })).toHaveCount(0);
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
    await press(page, exit(page));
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
    const row = list.locator("div", { has: page.getByText("Open or close Details", { exact: true }) });
    await expect(list.getByRole("heading", { level: 4 }).last()).toHaveText("While presenting");
    await expect(row.locator("kbd")).toHaveText(["I"]);
    await page.getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await expect(row.locator("kbd")).toHaveCount(0);
  });
});
