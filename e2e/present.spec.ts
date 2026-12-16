import { expect, test, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { hash, node, open, settled } from "./support.ts";

const STRUCTURAL = "#/view/c2";
const DYNAMIC = `${SITES.checkout}#/view/shop:full-checkout`;

const PAY = `${SITES.checkout}#/view/shop:pay`;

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

/** Clicks a spot of the canvas with nothing drawn on it. */
async function clickEmptyCanvas(page: Page) {
  const spot = await page.evaluate(() => {
    for (let y = window.innerHeight - 10; y > 0; y -= 20)
      for (let x = 10; x < window.innerWidth; x += 20) if (document.elementFromPoint(x, y)?.matches(".react-flow__pane")) return { x, y };
    throw new Error("no empty canvas on screen");
  });
  await page.mouse.click(spot.x, spot.y);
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
      // The folded Key leaves no empty frame behind.
      await expect(page.locator("details")).toBeHidden();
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
    const width = () => node(page, "shop:checkout").evaluate((el) => el.getBoundingClientRect().width);
    const normal = await width();
    await startPresenting(page);
    await expect.poll(width).toBeGreaterThan(normal);
    expect(await width()).toBeLessThanOrEqual(normal * 1.6 + 1);
    await exit(page).click();
    await settled(page);
    await expect.poll(width).toBeCloseTo(normal, 0);
  });

  for (const [chart, mode, drawn] of [
    ["Sequence", "", "[data-header]"],
    ["Graph", "?mode=graph", "[data-graph-node]"],
  ] as const) {
    test(`on a Dynamic View's ${chart} the drawing refits on entering and leaving`, async ({ page }) => {
      await page.goto(`${PAY}${mode}`);
      await settled(page);
      const box = () => page.locator(drawn).first().evaluate((el) => el.getBoundingClientRect().toJSON() as { x: number; width: number });
      const normal = await box();
      await startPresenting(page);
      await expect.poll(async () => (await box()).width).toBeGreaterThan(normal.width * 1.05);
      await exit(page).click();
      await settled(page);
      await expect.poll(async () => (await box()).width).toBeCloseTo(normal.width, 0);
      expect((await box()).x).toBeCloseTo(normal.x, 0);
    });

    test(`on a Dynamic View's ${chart} a click on empty canvas clears the Step only while presenting`, async ({ page }) => {
      await page.goto(`${PAY}${mode}${mode ? "&" : "?"}step=2`);
      await settled(page);
      await clickEmptyCanvas(page);
      expect(hash(page)).toContain("step=2");

      await startPresenting(page);
      await clickEmptyCanvas(page);
      await expect.poll(() => hash(page)).not.toContain("step=");
      await expect(exit(page)).toBeVisible();

      // Playback ends with its Step, rather than starting over from the first.
      await page.keyboard.press("Space");
      await expect.poll(() => hash(page)).toContain("step=1");
      await clickEmptyCanvas(page);
      await expect.poll(() => hash(page)).not.toContain("step=");
      await page.waitForTimeout(1600);
      expect(hash(page)).not.toContain("step=");
    });
  }

  test("on a Dynamic View Space presses the focused control and starts no playback", async ({ page }) => {
    await page.goto(DYNAMIC);
    await settled(page);
    await present(page).focus();
    await page.keyboard.press("Space");
    await expect(exit(page)).toBeVisible();
    expect(hash(page)).not.toContain("step=");
    await controls(page).getByRole("button", { name: "Key" }).focus();
    await page.keyboard.press("Space");
    await expect(controls(page).getByRole("button", { name: "Key" })).toHaveAttribute("aria-pressed", "true");
    expect(hash(page)).not.toContain("step=");
    await exit(page).focus();
    await page.keyboard.press("Space");
    await expectNormalViewer(page);
    expect(hash(page)).not.toContain("step=");
  });

  for (const [name, place, title] of [
    ["an unknown View", "#/view/c2/shop:nope?team=payments-team&sel=shop:cart", "No View c2/shop:nope"],
    ["an unknown Revision", "#/view/c2?at=zzz&sel=shop:cart", "No Revision “zzz”"],
  ] as const) {
    test(`${name} has an Exit while presenting, Escape leaves in one press, and / opens no Find`, async ({ page }) => {
      await open(page, STRUCTURAL);
      await startPresenting(page);
      await page.evaluate((to) => (window.location.hash = to), place);
      const heading = page.getByRole("heading", { name: title });
      await expect(heading).toBeVisible();
      await page.keyboard.press("/");
      await page.keyboard.press("Escape");
      await expect(controls(page)).toHaveCount(0);
      expect(hash(page)).toBe(new URL(place, "http://x").hash);
      await page.getByRole("link", { name: /Open the C1 Landscape|Back to latest/ }).click();
      await settled(page);
      await expectNormalViewer(page);
      await expect(page.getByRole("dialog", { name: "Find" })).toHaveCount(0);
      await expect(present(page)).not.toBeFocused();

      await startPresenting(page);
      await page.evaluate((to) => (window.location.hash = to), place);
      await expect(heading).toBeVisible();
      await exit(page).click();
      await expect(heading).toBeVisible();
      await expect(controls(page)).toHaveCount(0);
    });
  }

  for (const [name, place, extras] of [
    ["the minimap", `${SITES.big}#/view/c2?open=${["a", "b", "c", "d", "e", "f"].map((s) => `land:sys-${s}`).join(",")}`, (page: Page) => [page.getByRole("img", { name: "Overview" })]],
    ["the Tour board", `${SITES.bigBank}#/view/c1?tour=digital:first-day&stop=1`, (page: Page) => [page.getByRole("region", { name: /^Tour:/ })]],
    ["the Revision note and the state strip", `${SITES.history}#/view/c2?team=storefront-team&at=v1&vs=v1`, (page: Page) => [page.getByRole("status", { name: "Past Revision" }), page.getByRole("region", { name: "Lens" }), page.getByRole("region", { name: "Compare" })]],
    [
      "a Dynamic View's Revision and Compare notes and Step controls",
      `${SITES.history}#/view/shop:fraud-flow?at=v1&vs=v1`,
      (page: Page) => [page.getByRole("status", { name: "Past Revision" }), page.getByRole("status", { name: "Compare" }), page.getByRole("group", { name: "Step controls" })],
    ],
  ] as const) {
    test(`presenting hides ${name}, and Exit brings back what it hid`, async ({ page }) => {
      await page.goto(place);
      await settled(page);
      for (const extra of extras(page)) await expect(extra).toBeVisible();
      await startPresenting(page);
      for (const extra of extras(page)) await expect(extra).toBeHidden();
      await exit(page).click();
      for (const extra of extras(page)) await expect(extra).toBeVisible();
    });
  }

  test("a reload keeps the mode; a copied link opened in a new tab shows the normal viewer", async ({ page, context }) => {
    await open(page, `${STRUCTURAL}/shop:checkout`);
    await startPresenting(page);
    const link = page.url();
    await page.reload();
    await settled(page);
    await expect(exit(page)).toBeVisible();
    await expect(options(page)).toBeHidden();
    expect(page.url()).toBe(link);

    // In the same context, so a mode kept anywhere tabs share would show here.
    const other = await context.newPage();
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

    // Selecting shows no Panel.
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

  for (const [name, place, presses] of [
    ["an Element with an ADR, then the Lens", `${SITES.decisions}#/view/c2?sel=shop:cart&team=storefront-team&adr=shop:0002`, ["#/view/c2?team=storefront-team", "#/view/c2"]],
    ["an edge with an ADR", `${SITES.decisions}#/view/c2/shop:checkout?rel=shop:cart,shop:cart-db&adr=shop:0002`, ["#/view/c2/shop:checkout"]],
    ["the Lens and leaves an ADR alone", `${SITES.decisions}#/view/c2?team=storefront-team&adr=shop:0002`, ["#/view/c2?adr=shop:0002"]],
    ["a Step with what is stacked on it", `${PAY}?step=2&sel=payments:fraud-scorer&adr=payments:0001`, ["#/view/shop:pay"]],
    ["nothing for an Element and a Lens a Dynamic View doesn't draw", `${PAY}?sel=payments:fraud-scorer&team=payments-team`, []],
  ] as const) {
    test(`Escape clears ${name}, one press for each thing on screen, then leaves`, async ({ page }) => {
      await page.goto(place);
      await settled(page);
      await startPresenting(page);
      const before = hash(page);
      for (const after of presses) {
        await page.keyboard.press("Escape");
        await expect.poll(() => hash(page)).toBe(after);
        await expect(exit(page)).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expectNormalViewer(page);
      expect(hash(page)).toBe(presses.at(-1) ?? before);
    });
  }

  test("a click on empty canvas clears an Element with the ADR stacked on it", async ({ page }) => {
    await page.goto(`${SITES.decisions}#/view/c2?sel=shop:cart&adr=shop:0002`);
    await settled(page);
    await startPresenting(page);
    await clickEmptyCanvas(page);
    await expect.poll(() => hash(page)).toBe("#/view/c2");
  });

  test("starting to present closes Save as View", async ({ page }) => {
    await open(page, STRUCTURAL);
    await page.getByRole("button", { name: "Save as View" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await present(page).focus();
    await page.keyboard.press("Enter");
    await expect(exit(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a Key taller than the window scrolls", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await controls(page).getByRole("button", { name: "Key" }).click();
    const last = page.getByText("Shift-click picks");
    await expect(last).not.toBeInViewport({ ratio: 1 });
    await page.getByText("Swatch and code: owning Team").hover();
    await page.mouse.wheel(0, 600);
    await expect(last).toBeInViewport({ ratio: 0.95 });
  });

  test("on a Dynamic View Escape takes the Step, then the mode", async ({ page }) => {
    await page.goto(DYNAMIC);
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
    // Folded, nothing of it is drawn: not its frame either.
    const frame = page.locator("details").filter({ has: gesture });
    await expect(frame).toBeHidden();
    const key = controls(page).getByRole("button", { name: "Key" });
    await key.click();
    await expect(gesture).toBeVisible();
    const [bar, shown] = await Promise.all([controls(page).boundingBox(), gesture.boundingBox()]);
    expect(shown!.y).toBeGreaterThan(bar!.y + bar!.height - 1);
    expect(await page.evaluate(() => window.localStorage.getItem("archidocs.key"))).toBeNull();

    await key.click();
    await expect(frame).toBeHidden();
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
