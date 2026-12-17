import { expect, test, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { controls, emptySpot, exit, expectNormalViewer, hash, open, present, rail, settled, startPresenting, press } from "./support.ts";

const STRUCTURAL = "#/view/c2";
const PAY = `${SITES.checkout}#/view/shop:pay`;

const fullscreen = (page: Page) => page.evaluate(() => document.fullscreenElement !== null);
const expectFullscreen = (page: Page, on: boolean) => expect.poll(() => fullscreen(page)).toBe(on);
const toWindow = (page: Page) => controls(page).getByRole("button", { name: "Window" });
const toFullscreen = (page: Page) => controls(page).getByRole("button", { name: "Fullscreen" });

/** The browser's own Esc can't be sent in Playwright; leaving by the API without the viewer's own call fires the same `fullscreenchange`. */
const leaveLikeEsc = (page: Page) => page.evaluate(() => document.exitFullscreen());

/** Makes the fullscreen request slow, so a second press can come while it is in flight. */
const slowFullscreen = (page: Page) =>
  page.addInitScript(() => {
    const request = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = async function (this: Element, ...args) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return request.apply(this, args);
    };
  });

/** Makes leaving fullscreen slow, and counts the times it was left. */
const slowLeaving = (page: Page) =>
  page.addInitScript(() => {
    const leave = Document.prototype.exitFullscreen;
    Document.prototype.exitFullscreen = async function (this: Document) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return leave.call(this);
    };
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement) document.documentElement.dataset.left = String(Number(document.documentElement.dataset.left ?? 0) + 1);
    });
  });

const preferShortcuts = (page: Page, shortcuts: boolean) => page.addInitScript((value) => localStorage.setItem("archidocs.preferences", JSON.stringify({ shortcuts: value })), shortcuts);

test.describe("Presentation mode, in fullscreen", () => {
  test("Present goes fullscreen in one click, and Exit leaves both the mode and fullscreen", async ({ page }) => {
    await open(page, STRUCTURAL);
    const before = hash(page);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await expect(toWindow(page)).toBeVisible();

    await press(page, exit(page));
    await expectNormalViewer(page);
    await expectFullscreen(page, false);
    expect(hash(page)).toBe(before);
  });

  test("F and the button switch both ways without ending the presentation", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);

    await page.keyboard.press("f");
    await expectFullscreen(page, false);
    await expect(toFullscreen(page)).toBeVisible();
    await expect(exit(page)).toBeVisible();

    await page.keyboard.press("f");
    await expectFullscreen(page, true);
    await expect(toWindow(page)).toBeVisible();

    await press(page, toWindow(page));
    await expectFullscreen(page, false);
    await expect(exit(page)).toBeVisible();
    await press(page, toFullscreen(page));
    await expectFullscreen(page, true);
    await expect(exit(page)).toBeVisible();
  });

  test("leaving fullscreen the way the browser's Esc does ends the presentation at the same Place", async ({ page }) => {
    await open(page, STRUCTURAL);
    const before = hash(page);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await leaveLikeEsc(page);
    await expectNormalViewer(page);
    await expect(present(page)).toBeFocused();
    expect(hash(page)).toBe(before);
    await expect(rail(page)).toBeVisible();
  });

  test("a refused request keeps the mode in the window, and the button offers Fullscreen", async ({ page }) => {
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("Permissions check failed"));
    });
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expect(toFullscreen(page)).toBeVisible();
    await expectFullscreen(page, false);
    await expect(rail(page)).toBeHidden();
    // No error is shown, and the mode carries on.
    await expect(page.getByRole("alert")).toHaveCount(0);
    await press(page, exit(page));
    await expectNormalViewer(page);
  });

  test("a browser with no fullscreen API presents in the window and offers no switch", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(document, "fullscreenEnabled", { value: false });
      Object.defineProperty(Element.prototype, "requestFullscreen", { value: undefined });
    });
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expect(controls(page).getByRole("button", { name: /^(Fullscreen|Window)$/ })).toHaveCount(0);
    await page.keyboard.press("f");
    await expect(exit(page)).toBeVisible();
    await press(page, exit(page));
    await expectNormalViewer(page);
  });

  test("a reload drops fullscreen but keeps the mode, and the button offers Fullscreen", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await page.reload();
    await settled(page);
    await expect(exit(page)).toBeVisible();
    await expectFullscreen(page, false);
    await expect(toFullscreen(page)).toBeVisible();
    // Leaving fullscreen is not what ended it, so the mode stays until Exit.
    await press(page, toFullscreen(page));
    await expectFullscreen(page, true);
    await leaveLikeEsc(page);
    await expectNormalViewer(page);
  });

  test("with single-key shortcuts off, F does nothing and the button works", async ({ page }) => {
    await preferShortcuts(page, false);
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await expect(toWindow(page)).not.toHaveAttribute("aria-keyshortcuts");
    await page.keyboard.press("f");
    await page.waitForTimeout(500);
    await expectFullscreen(page, true);
    await press(page, toWindow(page));
    await expectFullscreen(page, false);
  });

  test("F typed into Find does not switch", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await page.keyboard.press("/");
    const find = page.getByRole("dialog", { name: "Find" });
    await expect(find).toBeVisible();
    await page.keyboard.type("f");
    await page.waitForTimeout(500);
    await expectFullscreen(page, true);
    await expect(find.getByRole("searchbox")).toHaveValue("f");
  });

  test("F pressed twice before the first change settles ends where the label says", async ({ page }) => {
    await slowFullscreen(page);
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await page.keyboard.press("f");
    // The request is still in flight; the second press asks for the window.
    await expect(toFullscreen(page)).toBeVisible();
    await expectFullscreen(page, false);
    await page.waitForTimeout(800);
    await expectFullscreen(page, false);
    await expect(exit(page)).toBeVisible();

    // Three presses end in fullscreen.
    await page.keyboard.press("f");
    await page.keyboard.press("f");
    await page.keyboard.press("f");
    await expectFullscreen(page, true);
    await expect(toWindow(page)).toBeVisible();
  });

  test("Exit pressed while entering leaves neither the mode nor fullscreen behind", async ({ page }) => {
    await slowFullscreen(page);
    await open(page, STRUCTURAL);
    await present(page).click();
    await press(page, exit(page));
    await expectNormalViewer(page);
    await page.waitForTimeout(800);
    await expectFullscreen(page, false);
    await expectNormalViewer(page);
  });

  test("F pressed again while leaving goes back to fullscreen", async ({ page }) => {
    await slowLeaving(page);
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await page.keyboard.press("f");
    await page.keyboard.press("f");
    await expect(page.locator("html")).toHaveAttribute("data-left", "1");
    await expectFullscreen(page, true);
    await expect(toWindow(page)).toBeVisible();
  });

  test("Present pressed while Exit is still leaving goes back to fullscreen", async ({ page }) => {
    await slowLeaving(page);
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await press(page, exit(page));
    await present(page).click();
    await expect(page.locator("html")).toHaveAttribute("data-left", "1");
    await expectFullscreen(page, true);
    await expect(toWindow(page)).toBeVisible();
  });

  test("holding F switches once", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    // A second down without an up is a key repeat.
    await page.keyboard.down("f");
    await page.keyboard.down("f");
    await page.keyboard.up("f");
    await expectFullscreen(page, false);
    await expect(toFullscreen(page)).toBeVisible();
  });

  for (const [name, url] of [
    ["Sequence", PAY],
    ["Graph", `${PAY}?mode=graph`],
  ] as const)
    test(`${name}: switching keeps the focus on the Step`, async ({ page }) => {
      await page.goto(url);
      await settled(page);
      await startPresenting(page);
      await expectFullscreen(page, true);
      await settled(page);
      const step = page.locator("[data-canvas] :is([tabindex='0'], button)").first();
      await step.focus();
      await page.keyboard.press("f");
      await expectFullscreen(page, false);
      // Past the refit, which comes once the size settles.
      await page.waitForTimeout(700);
      await settled(page);
      await expect(step).toBeFocused();
    });

  test("the browser's Esc on an unknown View leaves the focus alone on the next View", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    await page.evaluate(() => (location.hash = "#/view/c2/shop:nope"));
    await expect(page.getByText("No View c2/shop:nope")).toBeVisible();
    await leaveLikeEsc(page);
    await expect(exit(page)).toBeHidden();
    await page.evaluate(() => (location.hash = "#/view/c1"));
    await settled(page);
    await expect(present(page)).toBeVisible();
    await expect(present(page)).not.toBeFocused();
  });

  test("a viewer that is already fullscreen is not trapped by presenting", async ({ page }) => {
    await open(page, STRUCTURAL);
    await page.evaluate(() => document.addEventListener("click", () => void document.documentElement.requestFullscreen(), { once: true }));
    await page.mouse.click(5, 5);
    await expectFullscreen(page, true);
    await startPresenting(page);
    await expect(toWindow(page)).toBeVisible();
    await press(page, exit(page));
    await expectNormalViewer(page);
    await expectFullscreen(page, false);
  });

  test("Find, the Key and the controls stay inside what is fullscreen", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await expectFullscreen(page, true);
    // The whole page is fullscreen, so nothing rendered outside the app root drops out.
    expect(await page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
    await press(page, controls(page).getByRole("button", { name: "Key" }));
    await expect(page.locator("details.arc-key")).toBeVisible();
    await press(page, controls(page).getByRole("button", { name: "Find" }));
    await expect(page.getByRole("dialog", { name: "Find" })).toBeVisible();
    await expect(controls(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Find" })).toHaveCount(0);
  });

  test("the Preferences list ends with a While presenting group that lists F, and shows it Off with the switch off", async ({ page }) => {
    await open(page, STRUCTURAL);
    await page.getByRole("button", { name: "Preferences" }).click();
    const list = page.getByRole("region", { name: "Keyboard shortcuts" });
    await expect(list.locator("h4").last()).toHaveText("While presenting");
    const row = list.locator("div", { has: page.getByText("Switch between fullscreen and the window", { exact: true }) });
    await expect(row.locator("kbd")).toHaveText(["F"]);
    await page.getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await expect(row.locator("kbd")).toHaveCount(0);
  });
});

/** Drags the drawing by a bit; true when it moved. */
async function pan(page: Page, drawn: string) {
  const spot = await emptySpot(page);
  const left = () => page.locator(drawn).first().evaluate((el) => el.getBoundingClientRect().x);
  const before = await left();
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x + 60, spot.y + 5, { steps: 5 });
  await page.mouse.up();
  await expect.poll(left).not.toBe(before);
}

test.describe("the drawing refits once a fullscreen change settles", () => {
  for (const [name, url, drawn] of [
    ["Structural canvas", `./${STRUCTURAL}`, '[data-node="shop:checkout"]'],
    ["Sequence", PAY, "[data-header]"],
    ["Graph", `${PAY}?mode=graph`, "[data-graph-node]"],
  ] as const) {
    test(`${name}: F refits, an ordinary resize while presenting does not`, async ({ page }) => {
      await page.goto(url);
      await settled(page);
      await startPresenting(page);
      await expectFullscreen(page, true);
      const left = () => page.locator(drawn).first().evaluate((el) => el.getBoundingClientRect().x);
      // The refit for entering fullscreen comes once the size settles.
      await page.waitForTimeout(700);
      const fitted = await left();

      await pan(page, drawn);
      const panned = await left();
      // An ordinary resize keeps the presenter's pan.
      await page.keyboard.press("f");
      await expectFullscreen(page, false);
      await expect.poll(left, { message: "the change refits" }).toBeCloseTo(fitted, 0);
      await pan(page, drawn);
      const again = await left();
      expect(again).not.toBeCloseTo(fitted, 0);
      await page.setViewportSize({ width: 1200, height: 800 });
      await page.waitForTimeout(600);
      expect(await left()).toBeCloseTo(again, 0);
      expect(panned).not.toBeCloseTo(fitted, 0);
    });
  }
});
