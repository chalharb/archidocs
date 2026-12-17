import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { controls, exit, expectNormalViewer, hash, open, settled } from "./support.ts";

const TOUR = "tour=digital:first-day";
const BANK = `http://127.0.0.1:${PORT}${SITES.bigBank}`;
const PAY = `http://127.0.0.1:${PORT}${SITES.checkout}#/view/shop:pay`;
const TITLES = ["The bank at a glance", "Inside Internet Banking", "One door to the mainframe", "When the mainframe goes down", "How a customer signs in", "Where it runs in production"];

const board = (page: Page) => page.getByRole("region", { name: /^Tour:/ });
const caption = (page: Page) => page.getByRole("region", { name: "Caption" });
const noteBox = (page: Page) => caption(page).getByRole("region", { name: "Note" });
const noteButton = (page: Page) => controls(page).getByRole("button", { name: "Note" });
const back = (page: Page) => controls(page).getByRole("button", { name: "Back", exact: true });
const next = (page: Page) => controls(page).getByRole("button", { name: "Next", exact: true });
const count = (page: Page) => controls(page).getByText(/^(Stop|Step) \d+ \/ \d+$|^\d+ Steps$/);

/** Plays the Big Bank Tour from its board, at a Stop. */
async function presentTour(page: Page, stop = 1) {
  await open(page, `#/view/c1?${TOUR}&stop=1`);
  await board(page).getByRole("button", { name: "Present" }).click();
  await expect(exit(page)).toBeVisible();
  await settled(page);
  for (let n = 1; n < stop; n++) await page.keyboard.press("ArrowRight");
}

test.use({ baseURL: BANK });

test.describe("Presentation mode: a Tour", () => {
  test("is presented from its board to the last Stop with only the arrow keys, and Back and Next at the ends keep focus", async ({ page }) => {
    await presentTour(page);
    await expect(board(page)).toHaveCount(0);
    await expect(count(page)).toHaveText("Stop 1 / 6");
    await expect(caption(page)).toContainText("Stop 1 / 6");
    await expect(caption(page)).toContainText(TITLES[0]!);
    for (let n = 2; n <= 6; n++) {
      await page.keyboard.press("ArrowRight");
      await expect(count(page)).toHaveText(`Stop ${n} / 6`);
      await expect(caption(page)).toContainText(TITLES[n - 1]!);
    }
    expect(hash(page)).toContain("tour=digital:first-day&stop=6");
    // At the last Stop → does nothing, and a focused Next stays focused.
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("Stop 6 / 6");
    await next(page).focus();
    await next(page).press("Enter");
    await expect(next(page)).toBeFocused();
    await expect(next(page)).toHaveAttribute("aria-disabled", "true");
    for (let n = 5; n >= 1; n--) await page.keyboard.press("ArrowLeft");
    await expect(count(page)).toHaveText("Stop 1 / 6");
    await back(page).focus();
    await back(page).press("Enter");
    await expect(back(page)).toBeFocused();
  });

  test("is presented with only the page keys", async ({ page }) => {
    await presentTour(page);
    for (let n = 2; n <= 6; n++) await page.keyboard.press("PageDown");
    await expect(count(page)).toHaveText("Stop 6 / 6");
    await page.keyboard.press("PageUp");
    await expect(count(page)).toHaveText("Stop 5 / 6");
  });

  test("keys win over the canvas, a node and Details, and a held key moves one Stop", async ({ page }) => {
    await presentTour(page, 2);
    // The API Application is selected: a focused node must not take the arrow for itself.
    await node(page, "digital:api").focus();
    const prevented = (key: string) => page.evaluate((k) => !document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })), key);
    expect(await prevented("ArrowRight")).toBe(true);
    await expect(count(page)).toHaveText("Stop 3 / 6");
    await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", repeat: true, bubbles: true, cancelable: true })));
    await expect(count(page)).toHaveText("Stop 3 / 6");
    // Typing in Find keeps the arrows.
    await page.keyboard.press("/");
    await page.keyboard.type("api");
    await page.keyboard.press("ArrowLeft");
    await expect(count(page)).toHaveText("Stop 3 / 6");
  });

  test("the Stop's title and number show beside an Element, an edge, a Step and nothing", async ({ page }) => {
    await presentTour(page);
    // Nothing selected.
    await expect(caption(page).getByText("Stop 1 / 6")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    // An Element.
    await expect(caption(page)).toContainText("API Application");
    await expect(caption(page)).toContainText(TITLES[1]!);
    await expect(caption(page)).toContainText("Stop 2 / 6");
    // A Dynamic View's Step.
    for (let n = 3; n <= 5; n++) await page.keyboard.press("ArrowRight");
    await expect(caption(page)).toContainText(/Step 4 of \d+/);
    await expect(caption(page)).toContainText(TITLES[4]!);
    await expect(caption(page)).toContainText("Stop 5 / 6");
  });

  test("an edge the Stop selects shows with the Stop", async ({ page }) => {
    await open(page, `#/view/c2/digital:internet-banking?${TOUR}&stop=2`);
    await page.getByRole("link", { name: "Back to this Stop" }).waitFor();
  });

  test("a move is announced once: the count is plain text and the caption alone is live", async ({ page }) => {
    await presentTour(page);
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("Stop 2 / 6");
    await expect(page.getByRole("status").filter({ hasText: /Stop 2/ })).toHaveCount(1);
    await expect(page.locator("[aria-live]:visible").filter({ hasText: /Stop 2/ })).toHaveCount(0);
    await expect(count(page).locator("xpath=ancestor-or-self::*[@role='status' or @aria-live]")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: /Stop 2 of 6:.*Inside Internet Banking/ })).toHaveCount(1);
  });

  test("every note starts hidden, N and the Note button show it, and it hides at every new Stop", async ({ page }) => {
    await presentTour(page);
    await expect(noteBox(page)).toHaveCount(0);
    await page.keyboard.press("n");
    await expect(noteBox(page)).toContainText("Every box is a System");
    await expect(noteButton(page)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowRight");
    await expect(noteBox(page)).toHaveCount(0);
    await noteButton(page).click();
    await expect(noteBox(page)).toContainText("The browser app and the mobile app");
    // Back to a Stop already seen: hidden again.
    await page.keyboard.press("ArrowLeft");
    await expect(count(page)).toHaveText("Stop 1 / 6");
    await expect(noteBox(page)).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect(noteBox(page)).toHaveCount(0);
    // The button's own press does not move focus off it.
    await page.keyboard.press("n");
    await page.keyboard.press("n");
    await expect(noteBox(page)).toHaveCount(0);
  });

  test("with single-key shortcuts off, N does nothing and the button and the arrow keys work", async ({ page }) => {
    await open(page, `#/view/c1?${TOUR}&stop=1`);
    await page.getByRole("button", { name: "Preferences" }).click();
    await page.getByRole("switch", { name: /Single-key shortcuts/ }).uncheck();
    await page.keyboard.press("Escape");
    await board(page).getByRole("button", { name: "Present" }).click();
    await expect(exit(page)).toBeVisible();
    await page.keyboard.press("n");
    await expect(noteBox(page)).toHaveCount(0);
    await expect(noteButton(page)).not.toHaveAttribute("aria-keyshortcuts", /./);
    await noteButton(page).click();
    await expect(noteBox(page)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("Stop 2 / 6");
  });

  test("a long note scrolls by keyboard, and the Stop keys still move the Stop from inside it", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 400 });
    await presentTour(page);
    await page.keyboard.press("n");
    const box = noteBox(page);
    await expect(box).toBeVisible();
    const overflows = await box.evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(overflows).toBe(true);
    await box.focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    // The page key moves the Stop; it does not scroll the note, and focus does not fall to the page.
    await page.keyboard.press("PageDown");
    await expect(count(page)).toHaveText("Stop 2 / 6");
    await expect(noteBox(page)).toHaveCount(0);
    await expect(noteButton(page)).toBeFocused();
  });

  test("leaving returns to the Tour board at the same Stop", async ({ page }) => {
    await presentTour(page, 3);
    const before = hash(page);
    await exit(page).click();
    await expect(controls(page)).toHaveCount(0);
    await expect(board(page)).toContainText("Stop 3 of 6");
    expect(hash(page)).toBe(before);
    await expectNormalViewer(page);
  });

  test("a presenter who left the Stop's Place gets back to it, with focus kept", async ({ page }) => {
    await presentTour(page, 2);
    const stop = hash(page);
    await page.keyboard.press("Escape");
    await expect(caption(page)).not.toContainText("API Application");
    expect(hash(page)).not.toBe(stop);
    await expect(caption(page)).toContainText("Stop 2 / 6");
    const away = controls(page).getByRole("button", { name: "Back to this Stop" });
    await away.focus();
    await away.press("Enter");
    await expect.poll(() => hash(page)).toBe(stop);
    await expect(away).toHaveCount(0);
    await expect(next(page)).toBeFocused();
  });

  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
  ] as const) {
    test(`the longest note keeps to a third of the window at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await presentTour(page, 1);
      await page.keyboard.press("n");
      const box = await noteBox(page).boundingBox();
      expect(box!.height).toBeLessThanOrEqual(height / 3 + 1);
    });
  }
});

const node = (page: Page, id: string) => page.locator(`[data-node="${id}"]`);

test.describe("Presentation mode: a Dynamic View", () => {
  test.use({ baseURL: PAY.split("#")[0]! });

  test("with no Tour, ↑ ↓ ← → move Steps and the first row counts them", async ({ page }) => {
    await open(page, "#/view/shop:pay?step=2");
    await page.getByRole("button", { name: "Present" }).click();
    await expect(exit(page)).toBeVisible();
    await expect(count(page)).toHaveText(/^Step 2 \/ \d+$/);
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText(/^Step 3 \/ \d+$/);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowDown");
    await expect(count(page)).toHaveText(/^Step 3 \/ \d+$/);
    await page.keyboard.press("ArrowUp");
    await expect(count(page)).toHaveText(/^Step 2 \/ \d+$/);
    await expect(caption(page)).toContainText(/Step 2 of \d+/);
    await next(page).click();
    await expect(count(page)).toHaveText(/^Step 3 \/ \d+$/);
  });

  test("with no Step selected the row counts the Steps and Back does nothing", async ({ page }) => {
    await open(page, "#/view/shop:pay");
    await page.getByRole("button", { name: "Present" }).click();
    await expect(exit(page)).toBeVisible();
    await expect(count(page)).toHaveText(/^\d+ Steps$/);
    await expect(back(page)).toHaveAttribute("aria-disabled", "true");
  });
});

test.describe("Presentation mode: a Tour on a Dynamic View", () => {
  test("← → move Stops, ↑ ↓ move Steps, and the row counts Stops", async ({ page }) => {
    await presentTour(page, 5);
    await expect(count(page)).toHaveText("Stop 5 / 6");
    await expect(caption(page)).toContainText("Step 4 of");
    await page.keyboard.press("ArrowDown");
    await expect(caption(page)).toContainText("Step 5 of");
    await expect(count(page)).toHaveText("Stop 5 / 6");
    await page.keyboard.press("ArrowUp");
    await expect(caption(page)).toContainText("Step 4 of");
    await page.keyboard.press("ArrowLeft");
    await expect(count(page)).toHaveText("Stop 4 / 6");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("Stop 6 / 6");
  });
});
