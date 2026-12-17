import { expect, test, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { controls, exit, hash, open, present, settled, startPresenting } from "./support.ts";

const STRUCTURAL = "#/view/c2";

// Playwright counts a faded element as visible, so "shown" is its opacity; the fade is 150ms.
const expectShown = (page: Page, shown: boolean, timeout = 1500) => expect(controls(page)).toHaveCSS("opacity", shown ? "1" : "0", { timeout });
/** The entering 3 seconds, and the room for a slow machine. */
const hidden = (page: Page) => expectShown(page, false, 8000);
const find = (page: Page) => controls(page).getByRole("button", { name: "Find" });
const key = (page: Page) => controls(page).getByRole("button", { name: "Key" });

/** What a click at the middle of the controls would land on, as the page sees it. */
const underControls = async (page: Page) => {
  const box = (await exit(page).boundingBox())!;
  return page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest(".react-flow__pane, [role=group]")?.className ?? "", { x: box.x + box.width / 2, y: box.y + box.height / 2 });
};

/** Presents with the mouse and lets the first 3 seconds pass. */
async function presentAndWait(page: Page) {
  await open(page, STRUCTURAL);
  await startPresenting(page);
  await expectShown(page, true);
  await hidden(page);
  // Park the pointer on the diagram, away from the edge.
  await page.mouse.move(700, 450);
}

test.describe("The presenting controls hide until they are needed", () => {
  test("show on entering, hide after 3 seconds, and stay in the tab order and the accessibility tree", async ({ page }) => {
    await presentAndWait(page);
    await expect(exit(page)).toHaveCount(1);
    await expect(exit(page)).toBeVisible();
    await expect(controls(page)).not.toHaveAttribute("aria-hidden", /.*/);
    // A mouse click on Present leaves focus on the controls, but not in a way anyone sees: they go, and focus is not dropped on body.
    await expect(controls(page)).toBeFocused();
  });

  test("never take a click meant for the diagram", async ({ page }) => {
    await presentAndWait(page);
    expect(await underControls(page)).toContain("react-flow__pane");
    const box = (await exit(page).boundingBox())!;
    await page.evaluate(() => window.addEventListener("click", (e) => (document.title = (e.target as Element).matches(".react-flow__pane") ? "diagram" : "other"), true));
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveTitle("diagram");
    // Exit was under the pointer, and did not take the click.
    await expect(controls(page)).toHaveCount(1);
  });

  test("ordinary pointer movement leaves them hidden; the left edge brings them back, and they go 1 second after the pointer leaves", async ({ page }) => {
    await presentAndWait(page);
    await page.mouse.move(300, 300);
    await page.mouse.move(80, 60, { steps: 10 });
    await page.waitForTimeout(400);
    await expectShown(page, false);
    await page.mouse.move(0, 300);
    await expectShown(page, true);
    // Resting over them keeps them, however long.
    const box = (await exit(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await page.waitForTimeout(3500);
    await expectShown(page, true);
    await page.mouse.move(700, 450, { steps: 5 });
    await hidden(page);
  });

  test("Tab from the page reaches them before the diagram, and focus on them keeps them", async ({ page }) => {
    await presentAndWait(page);
    // A reload puts focus back on the page itself.
    await page.reload();
    await settled(page);
    await hidden(page);
    await page.keyboard.press("Tab");
    await expect(find(page)).toBeFocused();
    await expectShown(page, true);
    await page.waitForTimeout(3500);
    await expectShown(page, true);
    await page.keyboard.press("Tab");
    await expect(key(page)).toBeFocused();
  });

  test("a keyboard presenter keeps them while focus is inside, and they go once it leaves", async ({ page }) => {
    await open(page, STRUCTURAL);
    await present(page).focus();
    await page.keyboard.press("Enter");
    await expect(controls(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(find(page)).toBeFocused();
    await page.waitForTimeout(3600);
    await expectShown(page, true);
    // Tab past the last control to the diagram: they go.
    await controls(page).getByRole("button").last().focus();
    await expectShown(page, true);
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-canvas] :focus")).toHaveCount(1);
    await expectShown(page, false);
  });

  test.describe("after the mouse, a key never presses a hidden control", () => {
    for (const name of [undefined, "Key", "Window"]) {
      test(`Space plays a Dynamic View after a click on ${name ?? "Present"}`, async ({ page }) => {
        await page.goto(`${SITES.checkout}#/view/shop:pay`);
        await settled(page);
        await startPresenting(page);
        if (name) await controls(page).getByRole("button", { name }).click();
        await page.mouse.move(700, 450);
        await hidden(page);
        const pressed = await key(page).getAttribute("aria-pressed");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Space");
        await expect.poll(() => hash(page)).toContain("step=1");
        await expect(page.getByRole("dialog", { name: "Find" })).toHaveCount(0);
        await expect(key(page)).toHaveAttribute("aria-pressed", pressed!);
        await expect(controls(page).getByRole("button", { name: name === "Window" ? "Fullscreen" : "Window" })).toHaveCount(1);
        // Tab still reaches the first of them, and shows them.
        await page.keyboard.press("Tab");
        await expect(controls(page).getByRole("button").first()).toBeFocused();
        await expectShown(page, true);
      });
    }
  });

  test("an open Find stays open and usable when they hide, and so does the Key", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await key(page).click();
    await find(page).click();
    await page.mouse.move(700, 450);
    const dialog = page.getByRole("dialog", { name: "Find" });
    await expect(dialog).toBeVisible();
    await hidden(page);
    await expect(dialog).toBeVisible();
    await expect(page.locator("details.arc-key")).toBeVisible();
    await dialog.getByRole("searchbox", { name: "Find" }).fill("Payments");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.locator('[aria-selected="true"]')).toHaveCount(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`${scheme}`, () => {
      test.use({ colorScheme: scheme, viewport: { width: 1440, height: 900 } });
      // The Key keeps its place when they go, so that it never jumps under the audience's eyes.
      test(`a Key left open stays put under the empty corner (${scheme})`, async ({ page }) => {
        await open(page, STRUCTURAL);
        await startPresenting(page);
        await key(page).click();
        const keyBox = page.locator("details.arc-key");
        await expect(keyBox).toBeVisible();
        const before = await keyBox.boundingBox();
        await page.mouse.move(700, 450);
        await hidden(page);
        await expect(keyBox).toBeVisible();
        expect(await keyBox.boundingBox()).toEqual(before);
      });
    });
  }

  test("the 3 seconds come again after a reload while presenting", async ({ page }) => {
    await presentAndWait(page);
    await page.reload();
    await settled(page);
    await expectShown(page, true);
    await hidden(page);
    await page.mouse.move(0, 200);
    await expectShown(page, true);
  });

  test("the 3 seconds come again after a switch between fullscreen and the window, and the edge still works", async ({ page }) => {
    await presentAndWait(page);
    await page.keyboard.press("f");
    await expectShown(page, true);
    await hidden(page);
    await page.mouse.move(0, 200);
    await expectShown(page, true);
  });

  test.describe("on a touch screen", () => {
    test.use({ hasTouch: true });
    test("a tap on the left edge shows them, and they go 3 seconds after the finger lifts", async ({ page }) => {
      await presentAndWait(page);
      await page.touchscreen.tap(4, 300);
      await expectShown(page, true);
      await page.waitForTimeout(1800);
      await expectShown(page, true);
      await hidden(page);
    });

    test("they go after a touch that the browser takes over, which never lifts", async ({ page, context }) => {
      await presentAndWait(page);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 4, y: 300 }] });
      await expectShown(page, true);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await hidden(page);
    });
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("they appear and disappear without animation", async ({ page }) => {
      await presentAndWait(page);
      await expect(controls(page)).toHaveCSS("transition-duration", "0s");
      // The fade is there without the setting.
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await expect(controls(page)).toHaveCSS("transition-duration", "0.15s");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.mouse.move(0, 200);
      await expectShown(page, true, 100);
    });
  });

  test("the exit-only control on a View that did not load stays shown", async ({ page }) => {
    await open(page, STRUCTURAL);
    await startPresenting(page);
    await page.evaluate(() => (window.location.hash = "#/view/c2/shop:nope"));
    await expect(page.getByRole("heading", { name: "No View c2/shop:nope" })).toBeVisible();
    await page.waitForTimeout(3600);
    await expectShown(page, true);
    expect(hash(page)).toContain("nope");
  });
});
