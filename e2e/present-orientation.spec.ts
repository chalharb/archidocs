import { expect, test, type Locator, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { controls, exit, open, settled, startPresenting, press } from "./support.ts";

test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.history}` });

const viewName = (page: Page) => page.getByRole("status", { name: "View" });
const timeTag = (page: Page) => page.getByRole("note", { name: "Time" });

/** The View's name as the document title has it. */
const titled = async (page: Page) => (await page.title()).replace(/ · Archidocs$/, "");

/** Changes View the way a link does, without a reload. It doesn't wait for the drawing: under a frozen clock that never settles. */
async function goTo(page: Page, hash: string) {
  await page.evaluate((h) => (location.hash = h), hash);
  await expect(page).toHaveURL((url) => url.hash === hash);
}

/** Fakes the clock and stops it, so only runFor moves a timer started from here on: the name's 3 seconds are then exact. */
async function freezeClock(page: Page) {
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
}

/** Whether two boxes share any pixel. */
async function overlap(a: Locator, b: Locator) {
  const [x, y] = [(await a.boundingBox())!, (await b.boundingBox())!];
  return x.x < y.x + y.width && y.x < x.x + x.width && x.y < y.y + y.height && y.y < x.y + x.height;
}

test.describe("The View's name while presenting", () => {
  test("shows on entering and on each change of View, and goes after 3 seconds", async ({ page }) => {
    await open(page, "#/view/c2");
    const c2 = await titled(page);
    await startPresenting(page);
    await expect(viewName(page)).toHaveText(c2);

    // The clock starts here; the time since entering is not counted.
    await freezeClock(page);
    await goTo(page, "#/view/c1");
    const c1 = await titled(page);
    expect(c1).not.toBe(c2);
    await expect(viewName(page)).toHaveText(c1);
    await page.clock.runFor(2900);
    await expect(viewName(page)).toHaveText(c1);
    await page.clock.runFor(200);
    await expect(viewName(page)).toHaveText("");
  });

  test("a second change within 3 seconds restarts the time", async ({ page }) => {
    await open(page, "#/view/c2");
    await startPresenting(page);
    await freezeClock(page);
    await goTo(page, "#/view/c1");
    await page.clock.runFor(2000);
    await goTo(page, "#/view/c2");
    const c2 = await titled(page);
    await page.clock.runFor(2000);
    await expect(viewName(page)).toHaveText(c2);
    await page.clock.runFor(1100);
    await expect(viewName(page)).toHaveText("");
  });

  test("stepping a Dynamic View does not show it again", async ({ page }) => {
    await open(page, "#/view/shop:fraud-flow");
    await startPresenting(page);
    await expect(viewName(page)).toHaveText(await titled(page));
    // The time since entering runs on the real clock.
    await expect(viewName(page)).toHaveText("");
    await freezeClock(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.clock.runFor(100);
    await expect(viewName(page)).toHaveText("");
  });

  test("moving between a Structural and a Dynamic View shows it and keeps the one live region", async ({ page }) => {
    await open(page, "#/view/c2");
    await startPresenting(page);
    await expect(viewName(page)).toHaveText("");
    await freezeClock(page);
    const region = await viewName(page).elementHandle();
    await goTo(page, "#/view/shop:fraud-flow");
    await expect(viewName(page)).toHaveText(await titled(page));
    expect(await region!.evaluate((el) => el.isConnected)).toBe(true);
  });

  test("is not shown in the normal viewer, and leaving takes it away", async ({ page }) => {
    await open(page, "#/view/c2");
    await expect(viewName(page)).toHaveCount(0);
    await startPresenting(page);
    await expect(viewName(page)).toBeVisible();
    await press(page, exit(page));
    await expect(viewName(page)).toHaveCount(0);
    await expect(timeTag(page)).toHaveCount(0);
  });

  test("with reduced motion, it still appears and goes without animation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "#/view/c2");
    await startPresenting(page);
    const shown = viewName(page).locator("span");
    expect(await shown.evaluate((el) => el.getAnimations().length + getComputedStyle(el).transitionDuration.split(",").filter((d) => d.trim() !== "0s").length)).toBe(0);
  });
});

test.describe("The time tag while presenting", () => {
  test("is absent on the latest Revision", async ({ page }) => {
    await open(page, "#/view/c2");
    await startPresenting(page);
    await expect(timeTag(page)).toHaveCount(0);
  });

  test("stays on a past Revision, past the 3 seconds", async ({ page }) => {
    await open(page, "#/view/c2?at=v1");
    await startPresenting(page);
    await expect(viewName(page)).toHaveText("");
    await freezeClock(page);
    await page.clock.runFor(10_000);
    await expect(timeTag(page)).toContainText("Viewing v1");
    await expect(timeTag(page)).not.toContainText("Compare");
  });

  test("stays on a Compare", async ({ page }) => {
    await open(page, "#/view/c2?vs=v1");
    await startPresenting(page);
    await expect(timeTag(page)).toHaveText("Compare v1 → latest");
    await expect(timeTag(page)).not.toContainText("Viewing");
  });

  test("names both when a Revision and a Compare are set", async ({ page }) => {
    await open(page, "#/view/c2?at=v1&vs=v1");
    await startPresenting(page);
    await expect(timeTag(page)).toContainText("Viewing v1");
    await expect(timeTag(page)).toContainText("Compare v1 → v1");
  });

  test("on a Dynamic View names the Revision but not a Compare that isn't drawn", async ({ page }) => {
    await open(page, "#/view/shop:fraud-flow?at=v1&vs=v1");
    await startPresenting(page);
    await expect(timeTag(page)).toContainText("Viewing v1");
    await expect(timeTag(page)).not.toContainText("Compare");
  });

  test("follows the screen: leaving the Revision for the latest takes it away", async ({ page }) => {
    await open(page, "#/view/c2?at=v1");
    await startPresenting(page);
    await expect(timeTag(page)).toBeVisible();
    await goTo(page, "#/view/c2");
    await expect(timeTag(page)).toHaveCount(0);
  });

  test("a Revision that fails to load shows only Exit, and no tag", async ({ page }) => {
    const { revisions } = await (await page.request.get("bundles/index.json")).json();
    const first = revisions.at(-1).sha.slice(0, 7) as string;
    await open(page, "#/view/c2?at=v1");
    await startPresenting(page);
    await page.evaluate((h) => (location.hash = h), `#/view/c2?at=${first}`);
    await expect(page.getByRole("alert")).toContainText("history_unavailable");
    await expect(controls(page).getByRole("button")).toHaveCount(1);
    await expect(exit(page)).toBeVisible();
    await expect(timeTag(page)).toHaveCount(0);
    await expect(viewName(page)).toHaveCount(0);
  });

  test("a PR preview's Compare, opened by default, is tagged", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.preview}`);
    await settled(page);
    await startPresenting(page);
    await expect(timeTag(page)).toHaveText("Compare main → PR");
  });
});

test.describe("Where they sit", () => {
  for (const width of [641, 800, 1400]) {
    test(`at ${width}px both stay at the top right, clear of the controls and the Key, with long labels, and let clicks through`, async ({ page }) => {
      const index = await (await page.request.get("bundles/index.json")).json();
      const long = "a-release-with-a-very-long-name-that-goes-on-and-on-and-on-and-on";
      index.revisions[1].tags = [long];
      await page.route("**/bundles/index.json", (route) => route.fulfill({ json: index }));
      await page.setViewportSize({ width, height: 800 });
      await open(page, `#/view/c2?at=${long}&vs=${long}`);
      await startPresenting(page);
      await press(page, page.getByRole("button", { name: "Key" }));

      const name = viewName(page).locator("span");
      const tag = timeTag(page);
      await expect(name).toBeVisible();
      await expect(tag).toBeVisible();
      const [n, t] = [(await name.boundingBox())!, (await tag.boundingBox())!];
      for (const box of [n, t]) {
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.x).toBeGreaterThan(width / 2);
      }
      expect(await overlap(name, tag)).toBe(false);
      for (const mine of [name, tag]) {
        expect(await overlap(mine, controls(page))).toBe(false);
        expect(await overlap(mine, page.locator("details[open]"))).toBe(false);
      }

      // Neither takes a click: the one at the corner reaches the diagram beneath.
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, { x: n.x + 4, y: n.y + 4 });
      expect(String(hit)).not.toContain("arc-present-orient");
    });
  }

  for (const width of [800, 1440])
    test(`at ${width}px the tag makes way for Details, clear of it and of the controls`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, "#/view/c2?at=v1&sel=shop:cart");
      await startPresenting(page);
      await page.keyboard.press("i");
      const panel = page.getByRole("complementary", { name: "Panel" });
      await expect.poll(async () => (await panel.boundingBox())!.x + (await panel.boundingBox())!.width).toBeCloseTo(width, 0);
      expect(await overlap(timeTag(page), panel)).toBe(false);
      expect(await overlap(timeTag(page), controls(page))).toBe(false);
    });
});
