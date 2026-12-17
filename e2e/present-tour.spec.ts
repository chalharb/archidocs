import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { clickEmptyCanvas, controls, exit, expectNormalViewer, hash, node, open, press, settled } from "./support.ts";

/** How long playback stays on a Step, as PLAY_MS in the viewer. */
const PLAY_MS = 1400;
const TOUR = "tour=digital:first-day";
const BANK = `http://127.0.0.1:${PORT}${SITES.bigBank}`;
const PAY = `http://127.0.0.1:${PORT}${SITES.checkout}#/view/shop:pay`;
const TITLES = ["The bank at a glance", "Inside Internet Banking", "One door to the mainframe", "When the mainframe goes down", "How a customer signs in", "Where it runs in production"];

const board = (page: Page) => page.getByRole("region", { name: /^Tour:/ });
const caption = (page: Page) => page.getByRole("region", { name: "Caption" });
const noteBox = (page: Page) => caption(page).getByRole("region", { name: "Note" });
const noteButton = (page: Page) => controls(page).getByRole("button", { name: "Note" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Panel" });
const back = (page: Page) => controls(page).getByRole("button", { name: "Back", exact: true });
const next = (page: Page) => controls(page).getByRole("button", { name: "Next", exact: true });
const count = (page: Page) => controls(page).getByText(/^(Stop|Step) \d+ \/ \d+$|^\d+ Steps$/);

/** Changes the Big Bank Tour's Stops as the site serves them. */
const withStops = (page: Page, change: (stops: { place: string }[]) => void) =>
  page.route("**/workspace.bundle.json", async (route) => {
    const bundle = await (await route.fetch()).json();
    change(bundle.tours[0].stops);
    await route.fulfill({ json: bundle });
  });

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

  test("an edge selected at a Stop shows with the Stop's title and number", async ({ page }) => {
    await withStops(page, (stops) => (stops[1]!.place = "#/view/c2/digital:internet-banking?rel=digital:spa,digital:api"));
    await presentTour(page, 2);
    await expect(caption(page).getByRole("heading", { name: /^Single-Page App.* → API Application$/ })).toBeVisible();
    await expect(caption(page)).toContainText("Stop 2 / 6");
    await expect(caption(page)).toContainText(TITLES[1]!);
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
    await press(page, noteButton(page));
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
    await press(page, noteButton(page));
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
    await press(page, exit(page));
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
    [900, 500],
    [700, 700],
    [800, 400],
  ] as const)
    test(`with a selection, every line of a note can be read at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await presentTour(page, 2);
      await page.keyboard.press("n");
      const box = noteBox(page);
      await expect(caption(page)).toContainText("API Application");
      // The wheel over the note alone: N leaves focus where it was, so nothing else brings it into view.
      await box.hover({ position: { x: 20, y: 6 } });
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(300);
      await page.mouse.wheel(0, 2000);
      const last = box.getByText("Double-click a box to open it");
      await expect
        .poll(async () => {
          const [text, note, strip] = [(await last.boundingBox())!, (await box.boundingBox())!, (await caption(page).boundingBox())!];
          return text.y + text.height <= Math.min(note.y + note.height, strip.y + strip.height) + 1 && note.y >= strip.y;
        })
        .toBe(true);
    });

  for (const [width, height] of [
    [1080, 700],
    [900, 500],
    [700, 700],
  ] as const)
    test(`the caption leaves an open Key readable at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await presentTour(page, 2);
      await page.keyboard.press("n");
      const key = controls(page).getByRole("button", { name: "Key" });
      const before = (await caption(page).boundingBox())!;
      await press(page, key);
      const card = page.locator("details").filter({ hasText: "Shift-click picks" });
      await expect(card).toBeVisible();
      const [k, c] = [(await card.boundingBox())!, (await caption(page).boundingBox())!];
      expect(c.x).toBeGreaterThanOrEqual(k.x + k.width);
      expect(k.height).toBeGreaterThan(200);
      await expect(caption(page)).toContainText("Stop 2 / 6");
      await expect(caption(page).getByRole("button", { name: "Details" })).toBeInViewport({ ratio: 1 });
      await press(page, key);
      expect((await caption(page).boundingBox())!.x).toBe(before.x);
    });

  for (const [width, height, over] of [
    [900, 500, "Note"],
    [780, 560, "Note"],
    [700, 700, "Note"],
    [700, 600, "Note"],
    [700, 500, "Note"],
    [650, 800, "Note"],
    [1000, 600, "Key"],
    [700, 700, "Key"],
  ] as const)
    test(`the View's name covers neither the controls nor the caption at ${width}x${height} with the ${over} open`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await presentTour(page, 2);
      const name = page.getByRole("status", { name: "View" }).locator("span");
      // It shows for 3 seconds and does not move in them, so read it first.
      const n = (await name.boundingBox())!;
      await press(page, controls(page).getByRole("button", { name: over }));
      const [bar, strip] = [(await controls(page).boundingBox())!, (await caption(page).boundingBox())!];
      expect(n.x >= bar.x + bar.width || n.y >= bar.y + bar.height).toBe(true);
      expect(n.y + n.height).toBeLessThanOrEqual(strip.y);
    });

  test("a note with more to read shows a scrollbar", async ({ playwright, browserName }) => {
    // Playwright hides every scrollbar unless told not to.
    const browser = await playwright[browserName].launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
    const page = await browser.newPage({ baseURL: BANK, viewport: { width: 900, height: 500 } });
    await presentTour(page, 2);
    await page.keyboard.press("n");
    expect(await noteBox(page).evaluate((el: HTMLElement) => el.offsetWidth - el.clientWidth)).toBeGreaterThanOrEqual(8);
    await browser.close();
  });

  test("a Stop that opens an unknown View keeps the count, Back and Next, with focus on them", async ({ page }) => {
    await withStops(page, (stops) => (stops[1]!.place = "#/view/nope"));
    await presentTour(page);
    await next(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "No View nope" })).toBeVisible();
    await expect(count(page)).toHaveText("Stop 2 / 6");
    await expect(next(page)).toBeFocused();
    // Only what works here: no diagram, so no Find, Key or Note.
    await expect(controls(page).getByRole("button")).toHaveText(["Back", "Next", "Exit"]);
    const [bar, message] = [(await controls(page).boundingBox())!, (await page.getByRole("heading", { name: "No View nope" }).boundingBox())!];
    expect(message.y).toBeGreaterThan(bar.y + bar.height);
    // N toggles nothing that shows up later.
    await page.keyboard.press("n");
    await press(page, back(page));
    await expect(count(page)).toHaveText("Stop 1 / 6");
    await page.keyboard.press("ArrowRight");
    await press(page, next(page));
    await expect(count(page)).toHaveText("Stop 3 / 6");
    await expect(caption(page)).toContainText(TITLES[2]!);
  });

  test("a reload on an unknown View with a Tour can go on", async ({ page }) => {
    await presentTour(page);
    await page.evaluate(() => (location.hash = "#/view/nope?tour=digital:first-day&stop=2"));
    await page.reload();
    await expect(count(page)).toHaveText("Stop 2 / 6");
    await controls(page).getByRole("button", { name: "Back to this Stop" }).focus();
    await page.keyboard.press("Enter");
    await expect(caption(page)).toContainText("API Application");
    await expect(next(page)).toBeFocused();
  });

  test("a Revision that can't load offers only Exit, and its way back keeps the Tour", async ({ page }) => {
    await presentTour(page, 2);
    await page.evaluate(() => (location.hash += "&at=nope"));
    await expect(page.getByRole("alert")).toContainText("No Revision");
    await expect(controls(page).getByRole("button")).toHaveText(["Exit"]);
    await page.getByRole("link", { name: "Back to latest" }).click();
    await expect(count(page)).toHaveText("Stop 2 / 6");
  });

  test("a move to another Stop closes Details, announces the Stop and keeps focus", async ({ page }) => {
    await presentTour(page, 2);
    await page.keyboard.press("i");
    await expect(panel(page).getByRole("heading", { name: "API Application" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Stop 3 of 6" })).toContainText(TITLES[2]!);
    await expect(caption(page).getByRole("button", { name: "Details" })).toBeFocused();
    // To a Stop with nothing selected, so no Details button.
    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("PageDown");
    await expect(panel(page)).toHaveCount(0);
    await expect(caption(page)).toContainText("Stop 4 / 6");
    await expect(next(page)).toBeFocused();
  });

  test("the arrow keys move the Stop from a tab in Details too", async ({ page }) => {
    await presentTour(page, 2);
    await page.keyboard.press("i");
    await panel(page).getByRole("tab", { name: "URLs" }).click();
    await expect(panel(page).getByRole("tab", { name: "URLs" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("Stop 3 / 6");
    await expect(panel(page)).toHaveCount(0);
  });

  test("with Details open, Next keeps its own focus as it closes Details", async ({ page }) => {
    await presentTour(page, 2);
    await page.keyboard.press("i");
    await next(page).focus();
    await page.keyboard.press("Enter");
    await expect(count(page)).toHaveText("Stop 3 / 6");
    await expect(panel(page)).toHaveCount(0);
    await expect(next(page)).toBeFocused();
  });

  test("at a Stop, a click on empty canvas with Details open leaves the focus off the controls", async ({ page }) => {
    await presentTour(page, 2);
    await page.keyboard.press("i");
    await expect(panel(page)).toBeVisible();
    await clickEmptyCanvas(page);
    await expect(panel(page)).toHaveCount(0);
    await expect(controls(page).locator(":focus")).toHaveCount(0);
  });

  test("with Details open, N and the Note button close it and show the note", async ({ page }) => {
    await presentTour(page, 2);
    for (const ask of [() => page.keyboard.press("n"), () => press(page, noteButton(page))]) {
      await page.keyboard.press("i");
      await expect(panel(page)).toBeVisible();
      await expect(noteButton(page)).toHaveAttribute("aria-pressed", "false");
      await ask();
      await expect(panel(page)).toHaveCount(0);
      await expect(noteBox(page)).toBeVisible();
      await expect(noteButton(page)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("body")).not.toBeFocused();
    }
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
    await press(page, next(page));
    await expect(count(page)).toHaveText(/^Step 3 \/ \d+$/);
  });

  test("while it plays, Next and ↓ both move one Step and playback goes on from there", async ({ page }) => {
    await open(page, "#/view/shop:pay?step=1");
    await page.getByRole("button", { name: "Present" }).click();
    await expect(exit(page)).toBeVisible();
    await clickEmptyCanvas(page);
    for (const key of ["ArrowRight", "ArrowDown"]) {
      await page.keyboard.press("Space");
      await expect(count(page)).toHaveText(/^Step 1 \//);
      await page.keyboard.press(key);
      await expect(count(page)).toHaveText(/^Step 2 \//, { timeout: PLAY_MS / 2 });
      await expect(count(page)).toHaveText(/^Step 3 \//);
      await clickEmptyCanvas(page);
    }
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

  test("a move to another Stop, or back to this one, stops playback", async ({ page }) => {
    await withStops(page, (stops) => (stops[5]!.place = "#/view/digital:sign-in?step=1"));
    await presentTour(page, 5);
    // Focus is in the controls, where Space presses a button.
    const play = async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.keyboard.press("Space");
    };
    await play();
    await expect(caption(page)).toContainText("Step 5 of");
    await press(page, controls(page).getByRole("button", { name: "Back to this Stop" }));
    // A mouse leaves no focus on a control that is about to hide.
    await expect(next(page)).not.toBeFocused();
    await page.waitForTimeout(PLAY_MS * 1.5);
    await expect(caption(page)).toContainText("Step 4 of");

    await play();
    await expect(caption(page)).toContainText("Step 5 of");
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("Stop 6 / 6");
    await page.waitForTimeout(PLAY_MS * 1.5);
    await expect(caption(page)).toContainText("Step 1 of");
  });

  test("playback stops at a Revision without the View, and does not start again on the way back, in the normal viewer too", async ({ page }) => {
    const { revisions } = await (await page.request.get("bundles/index.json")).json();
    const past = revisions.at(1).sha as string;
    await page.route(`**/bundles/**${past.slice(0, 7)}**`, async (route) => {
      const bundle = await (await route.fetch()).json();
      bundle.views = bundle.views.filter((v: { id: string }) => v.id !== "digital:sign-in");
      bundle.tours = [];
      await route.fulfill({ json: bundle });
    });
    await open(page, "#/view/digital:sign-in?step=1");
    const visitPast = async () => {
      await page.evaluate((at) => (location.hash = `#/view/digital:sign-in?at=${at}`), past.slice(0, 7));
      await expect(page.getByRole("heading", { name: "No View digital:sign-in" })).toBeVisible();
    };
    // Its first load shows a loading message, which would end playback by itself.
    await visitPast();
    await page.goBack();
    await page.getByRole("button", { name: "Play" }).click();
    await expect.poll(() => hash(page)).toContain("step=2");
    await visitPast();
    await page.goBack();
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
    const step = hash(page);
    await page.waitForTimeout(PLAY_MS * 1.5);
    expect(hash(page)).toBe(step);
  });
});
