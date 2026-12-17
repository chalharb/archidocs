import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { controls, emptySpot, exit, expectNormalViewer, hash, node, open, press, renderedGeometry, startPresenting } from "./support.ts";

const PLACE = "#/view/c2";

// The layers are hidden from assistive technology, so they carry data attributes for tests, as the canvas and its nodes do.
const ink = (page: Page) => page.locator("[data-ink]");
const ring = (page: Page) => page.locator("[data-ring]");
const ringButton = (page: Page) => controls(page).getByRole("button", { name: "Ring", exact: true });
const drawButton = (page: Page) => controls(page).getByRole("button", { name: "Draw", exact: true });

/** How many pixels of ink are on screen, and the strongest one's opacity (0 to 255). */
const inked = (page: Page) =>
  ink(page).evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    let max = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]) n++;
      max = Math.max(max, data[i]!);
    }
    return { n, max };
  });
const expectInk = (page: Page) => expect.poll(async () => (await inked(page)).n).toBeGreaterThan(0);
const expectNoInk = (page: Page) => expect.poll(async () => (await inked(page)).n, { timeout: 7000 }).toBe(0);

const preferShortcuts = (page: Page, shortcuts: boolean) => page.addInitScript((value) => localStorage.setItem("archidocs.preferences", JSON.stringify({ shortcuts: value })), shortcuts);

/** Waits until the refit after presenting has stopped moving the diagram. */
async function still(page: Page) {
  const transform = () => page.locator(".react-flow__viewport").evaluate((e) => getComputedStyle(e).transform);
  let last = "";
  await expect(async () => {
    const now = await transform();
    const moved = now !== last;
    last = now;
    await page.waitForTimeout(300);
    expect(moved).toBe(false);
  }).toPass();
}

async function presenting(page: Page) {
  await open(page, PLACE);
  await startPresenting(page);
  await still(page);
}

const center = async (locator: ReturnType<Page["locator"]>) => {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** A box the diagram draws, away from the controls. */
const aBox = (page: Page) => node(page, "shop:shopper");

/** The middle of the first edge, once the drawing has stopped moving. */
async function edgeMiddle(page: Page) {
  const hit = page.locator(".arc-edge-hit").first();
  const middle = () =>
    hit.evaluate((p: SVGPathElement) => {
      const at = p.getPointAtLength(p.getTotalLength() / 2);
      const { x, y } = new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
      return { x, y };
    });
  let spot = await middle();
  await expect(async () => {
    const last = spot;
    spot = await middle();
    expect(spot).toEqual(last);
  }).toPass();
  return spot;
}

/** Holds the left button at `from` and drags to `to` in a few steps. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

test.describe("Presentation mode, pointing", () => {
  test.describe("the Ring", () => {
    test("shows around the pointer while R is held, and goes on release", async ({ page }) => {
      await presenting(page);
      await expect(ring(page)).toBeHidden();
      await page.mouse.move(400, 400);
      await page.keyboard.down("r");
      await expect(ring(page)).toBeVisible();
      await page.mouse.move(600, 500);
      await expect.poll(async () => center(ring(page))).toEqual({ x: 600, y: 500 });
      await page.keyboard.up("r");
      await expect(ring(page)).toBeHidden();
    });

    test("is not an Escape: R held, then Escape, ends it without leaving the mode", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await expect(ring(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(ring(page)).toBeHidden();
      await expect(exit(page)).toBeVisible();
      await page.keyboard.up("r");
    });
  });

  test.describe("the Ring's place", () => {
    test("is the pointer's, though it has not moved since Present was clicked", async ({ page }) => {
      await open(page, PLACE);
      const button = await center(page.getByRole("button", { name: "Present", exact: true }));
      await startPresenting(page);
      await page.keyboard.down("r");
      await expect(ring(page)).toBeVisible();
      const at = await center(ring(page));
      expect(Math.abs(at.x - button.x)).toBeLessThan(2);
      expect(Math.abs(at.y - button.y)).toBeLessThan(2);
      await page.keyboard.up("r");
    });

    test("is nowhere until the pointer's is known", async ({ page }) => {
      await page.addInitScript(() => sessionStorage.setItem("archidocs.present", "on"));
      await open(page, PLACE);
      await page.keyboard.down("r");
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "true");
      await expect(ring(page)).toBeHidden();
      await page.mouse.move(500, 400);
      await expect(ring(page)).toBeVisible();
      await page.keyboard.up("r");
    });
  });

  test.describe("a held tool ends", () => {
    test("when the window loses focus", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await expect(ring(page)).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await expect(ring(page)).toBeHidden();
      await page.keyboard.up("r");
    });

    test("when the page is hidden", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("d");
      await expect(page.locator("body.arc-drawing")).toHaveCount(1);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(page.locator("body.arc-drawing")).toHaveCount(0);
      await page.keyboard.up("d");
    });

    test("when typing focus moves into a field, and the key is released there", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await expect(ring(page)).toBeVisible();
      await press(page, controls(page).getByRole("button", { name: "Find" }));
      await expect(page.getByRole("searchbox", { name: "Find" })).toBeFocused();
      await expect(ring(page)).toBeHidden();
      await page.keyboard.up("r");
      await expect(ring(page)).toBeHidden();
      // The key is not heard in the field, and does not start the tool there.
      await page.keyboard.press("r");
      await expect(ring(page)).toBeHidden();
    });

    test("when the key is released after focus moved to another control", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await page.keyboard.press("Tab");
      await expect(ring(page)).toBeVisible();
      await page.keyboard.up("r");
      await expect(ring(page)).toBeHidden();
    });

    for (const chord of ["Meta", "Control", "Alt"]) {
      test(`when ${chord} is pressed while it is held, and the key still held does not start it again`, async ({ page }) => {
        await presenting(page);
        await page.keyboard.down("r");
        await expect(ring(page)).toBeVisible();
        // macOS sends no keyup for a key held with Cmd.
        await page.keyboard.down(chord);
        await expect(ring(page)).toBeHidden();
        await page.keyboard.up(chord);
        await page.keyboard.down("r");
        await expect(ring(page)).toBeHidden();
        await page.keyboard.up("r");
      });

      test(`${chord} then the key does not start it`, async ({ page }) => {
        await presenting(page);
        await page.keyboard.down(chord);
        await page.keyboard.down("d");
        await expect(page.locator("body.arc-drawing")).toHaveCount(0);
        await page.keyboard.up("d");
        await page.keyboard.up(chord);
      });
    }

    test("when the mode ends", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await expect(ring(page)).toBeVisible();
      await press(page, exit(page));
      await expect(ring(page)).toHaveCount(0);
      await expect(page.locator("body.arc-drawing")).toHaveCount(0);
      await page.keyboard.up("r");
    });
  });

  test.describe("a tool turned on by its button", () => {
    test("stays on until the button is pressed again", async ({ page }) => {
      await presenting(page);
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "false");
      await press(page, ringButton(page));
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "true");
      await page.mouse.move(500, 400);
      await expect(ring(page)).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await expect(ring(page)).toBeVisible();
      await press(page, ringButton(page));
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "false");
      await expect(ring(page)).toBeHidden();
    });

    test("holding and releasing the key leaves it on", async ({ page }) => {
      await presenting(page);
      await press(page, ringButton(page));
      await page.keyboard.down("r");
      await page.keyboard.up("r");
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "true");
      await expect(ring(page)).toBeVisible();
    });

    test("pressing the button while the key is held turns it off, and the release leaves it off", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "true");
      await press(page, ringButton(page));
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.up("r");
      await expect(ring(page)).toBeHidden();
    });

    test("Escape turns it off first, then goes on as usual", async ({ page }) => {
      await presenting(page);
      await aBox(page).click();
      const selected = hash(page);
      await expect(page.getByRole("region", { name: "Caption" })).toBeVisible();
      await press(page, drawButton(page));
      await page.keyboard.press("Escape");
      await expect(drawButton(page)).toHaveAttribute("aria-pressed", "false");
      expect(hash(page)).toBe(selected);
      await page.keyboard.press("Escape");
      expect(hash(page)).not.toBe(selected);
      await expect(exit(page)).toBeVisible();
    });

    test("Exit ends it, and presenting again starts with both off", async ({ page }) => {
      await presenting(page);
      await press(page, ringButton(page));
      await press(page, drawButton(page));
      await press(page, exit(page));
      await expect(controls(page)).toHaveCount(0);
      await page.getByRole("button", { name: "Present", exact: true }).click();
      await expect(ringButton(page)).toHaveAttribute("aria-pressed", "false");
      await expect(drawButton(page)).toHaveAttribute("aria-pressed", "false");
      await expect(ring(page)).toBeHidden();
    });
  });

  test.describe("single-key shortcuts off", () => {
    test.beforeEach(({ page }) => preferShortcuts(page, false));

    test("R and D do nothing, and the buttons work", async ({ page }) => {
      await presenting(page);
      await page.keyboard.down("r");
      await page.keyboard.down("d");
      await expect(ring(page)).toBeHidden();
      await expect(page.locator("body.arc-drawing")).toHaveCount(0);
      await page.keyboard.up("r");
      await page.keyboard.up("d");
      await press(page, ringButton(page));
      await expect(ring(page)).toBeVisible();
      await press(page, drawButton(page));
      await expect(drawButton(page)).toHaveAttribute("aria-pressed", "true");
    });
  });

  test.describe("the Ink", () => {
    test("draws while D is held, moves nothing and selects nothing, and fades by itself", async ({ page }) => {
      await presenting(page);
      const before = await renderedGeometry(page);
      const place = hash(page);
      const box = await center(aBox(page));
      const empty = await emptySpot(page);
      await page.keyboard.down("d");
      await drag(page, box, { x: box.x + 160, y: box.y + 40 });
      await expectInk(page);
      await drag(page, empty, { x: empty.x + 120, y: empty.y - 60 });
      await page.keyboard.up("d");
      // A drag on the diagram would have panned it, and a click on a box selected it.
      expect((await renderedGeometry(page)).nodes).toEqual(before.nodes);
      expect(hash(page)).toBe(place);
      await expect(page.getByRole("region", { name: "Caption" }).getByRole("heading")).toHaveCount(0);
      // Released: the lines stay a while, then are gone, and the frame loop stops.
      expect((await inked(page)).n).toBeGreaterThan(0);
      await expectNoInk(page);
      await expect(ink(page)).not.toHaveAttribute("data-busy");
    });

    test("over an edge changes nothing, and a double click over a box opens nothing", async ({ page }) => {
      await presenting(page);
      const before = await renderedGeometry(page);
      const place = hash(page);
      const edge = await edgeMiddle(page);
      const edgeUnder = () => page.evaluate(({ x, y }) => document.elementsFromPoint(x, y).some((el) => el.closest(".react-flow__edge")), edge);
      expect(await edgeUnder()).toBe(true);
      await press(page, drawButton(page));
      expect(await edgeUnder()).toBe(false);
      await drag(page, edge, { x: edge.x + 80, y: edge.y + 30 });
      await page.mouse.click(edge.x, edge.y);
      const box = await center(aBox(page));
      await page.mouse.dblclick(box.x, box.y);
      await page.keyboard.down("Shift");
      await page.mouse.click(box.x, box.y);
      await page.keyboard.up("Shift");
      expect(hash(page)).toBe(place);
      expect((await renderedGeometry(page)).nodes).toEqual(before.nodes);
      await expectInk(page);
    });

    test("leaves the controls, the caption and Details working", async ({ page }) => {
      await presenting(page);
      await aBox(page).click();
      const caption = page.getByRole("region", { name: "Caption" });
      await expect(caption).toBeVisible();
      await press(page, drawButton(page));
      // A drag that starts on the caption draws nothing.
      const c = await center(caption);
      await drag(page, c, { x: c.x + 60, y: c.y });
      expect((await inked(page)).n).toBe(0);
      await press(page, controls(page).getByRole("button", { name: "Key" }));
      await expect(controls(page).getByRole("button", { name: "Key" })).toHaveAttribute("aria-pressed", "true");
      await caption.getByRole("button", { name: /^Details/ }).click();
      await expect(page.getByRole("complementary", { name: "Panel" })).toBeVisible();
    });

    test("keeps the keyboard where it was: drawing takes no focus", async ({ page }) => {
      await presenting(page);
      await drawButton(page).focus();
      await drawButton(page).press("Space");
      await expect(drawButton(page)).toHaveAttribute("aria-pressed", "true");
      const empty = await emptySpot(page);
      await drag(page, empty, { x: empty.x + 100, y: empty.y - 50 });
      await expect(drawButton(page)).toBeFocused();
    });

    test("stays where it was drawn on the screen when the canvas pans under it", async ({ page }) => {
      await presenting(page);
      const empty = await emptySpot(page);
      await press(page, drawButton(page));
      await drag(page, empty, { x: empty.x + 100, y: empty.y - 50 });
      const before = await renderedGeometry(page);
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.wheel(80, 120);
      await page.waitForTimeout(300);
      // Drawn at (empty.x + 50, empty.y - 25), the middle of the line: still inked there, though the diagram moved.
      const where = await ink(page).evaluate((c: HTMLCanvasElement, p) => {
        const s = c.width / innerWidth;
        return c.getContext("2d")!.getImageData(Math.round(p.x * s), Math.round(p.y * s), 1, 1).data[3];
      }, { x: empty.x + 50, y: empty.y - 25 });
      expect(where).toBeGreaterThan(0);
      expect((await renderedGeometry(page)).nodes[0]!.y).not.toBe(before.nodes[0]!.y);
    });

    test("fades as one whole line, however fast each part was drawn", async ({ page }) => {
      await presenting(page);
      const empty = await emptySpot(page);
      await press(page, drawButton(page));
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.down();
      // A slow part, which lasts longer than the fade, then a fast one.
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(empty.x + i * 10, empty.y);
        await page.waitForTimeout(150);
      }
      await page.mouse.move(empty.x + 160, empty.y);
      await page.mouse.up();
      /** The ink's opacity along the line, or undefined while it isn't fading yet. */
      const alphas = () =>
        ink(page).evaluate((c: HTMLCanvasElement, p) => {
          const s = c.width / innerWidth;
          const row = c.getContext("2d")!.getImageData(Math.round(p.x * s), Math.round(p.y * s), Math.round(160 * s), 1).data;
          return [...new Set(row.filter((_, i) => i % 4 === 3))];
        }, empty);
      await expect(async () => {
        const seen = await alphas();
        expect(seen[0]).toBeLessThan(250);
        expect(seen[0]).toBeGreaterThan(0);
        expect(seen).toHaveLength(1);
      }).toPass({ intervals: [50], timeout: 4000 });
    });

    test("ends the line at the next move when the button's release was lost", async ({ page }) => {
      await presenting(page);
      const empty = await emptySpot(page);
      await press(page, drawButton(page));
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.down();
      await page.mouse.move(empty.x + 40, empty.y);
      // As when the button is released outside the window: no pointerup reaches the page.
      await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, buttons: 0, isPrimary: true })), [empty.x + 80, empty.y] as const);
      const before = (await inked(page)).n;
      expect(before).toBeGreaterThan(0);
      await page.mouse.move(empty.x + 40, empty.y - 100);
      await page.mouse.move(empty.x + 120, empty.y - 100);
      await page.waitForTimeout(100);
      expect((await inked(page)).n).toBe(before);
      await page.mouse.up();
    });

    test("a line started with D held clicks nothing when D is released before the button", async ({ page }) => {
      await presenting(page);
      const place = hash(page);
      const box = await center(aBox(page));
      await page.mouse.move(box.x, box.y);
      await page.keyboard.down("d");
      await page.mouse.down();
      await page.mouse.move(box.x + 15, box.y, { steps: 3 });
      await page.keyboard.up("d");
      await expect(page.locator("body.arc-drawing")).toHaveCount(0);
      await page.mouse.up();
      await page.waitForTimeout(300);
      expect(hash(page)).toBe(place);
      // The next click is the presenter's own.
      await page.mouse.click(box.x, box.y);
      await expect.poll(() => hash(page)).not.toBe(place);
    });

    test("leaves the keyboard to the diagram's buttons, also after a line", async ({ page }) => {
      await presenting(page);
      await press(page, drawButton(page));
      const empty = await emptySpot(page);
      await drag(page, empty, { x: empty.x + 60, y: empty.y });
      const place = hash(page);
      await page.getByRole("button", { name: "Collapse Payments" }).press("Enter");
      await expect.poll(() => hash(page)).not.toBe(place);
    });

    test("a second finger adds nothing to the line, and lifting it does not end the line", async ({ page }) => {
      await presenting(page);
      await press(page, drawButton(page));
      const empty = await emptySpot(page);
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.down();
      await page.mouse.move(empty.x + 20, empty.y);
      const second = (type: string, x: number, y: number) =>
        page.evaluate(([t, cx, cy]) => window.dispatchEvent(new PointerEvent(t, { pointerId: 99, pointerType: "touch", isPrimary: false, buttons: 1, clientX: cx, clientY: cy })), [type, x, y] as const);
      const inkAt = (x: number, y: number) =>
        ink(page).evaluate((c: HTMLCanvasElement, p) => {
          const s = c.width / innerWidth;
          return c.getContext("2d")!.getImageData(Math.round(p.x * s), Math.round(p.y * s), 1, 1).data[3];
        }, { x, y });
      await second("pointermove", empty.x + 20, empty.y - 80);
      await second("pointerup", empty.x + 20, empty.y - 80);
      await page.mouse.move(empty.x + 60, empty.y);
      await expect.poll(() => inkAt(empty.x + 50, empty.y)).toBeGreaterThan(0);
      expect(await inkAt(empty.x + 20, empty.y - 60)).toBe(0);
      await page.mouse.up();
    });

    test("leaving the mode in the middle of a line does not click the normal viewer", async ({ page }) => {
      await presenting(page);
      const place = hash(page);
      const box = await center(aBox(page));
      await press(page, drawButton(page));
      await exit(page).focus();
      await page.mouse.move(box.x, box.y);
      await page.mouse.down();
      await page.mouse.move(box.x + 10, box.y);
      await page.keyboard.press("Enter");
      await expectNormalViewer(page);
      await still(page);
      const now = await center(aBox(page));
      await page.mouse.move(now.x, now.y);
      await page.mouse.up();
      await page.waitForTimeout(300);
      expect(hash(page)).toBe(place);
    });

    test("with reduced motion holds, then is gone without fading", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await presenting(page);
      const empty = await emptySpot(page);
      await press(page, drawButton(page));
      await drag(page, empty, { x: empty.x + 100, y: empty.y - 50 });
      await expectInk(page);
      await page.waitForTimeout(2300);
      expect((await inked(page)).max).toBe(255);
      await expectNoInk(page);
    });
  });

  test("the Preferences list names R and D under While presenting, and drops them with the switch", async ({ page }) => {
    await open(page, PLACE);
    await page.getByRole("button", { name: "Preferences" }).click();
    const list = page.getByRole("region", { name: "Keyboard shortcuts" });
    const rows = list.locator("div", { has: page.getByText(/^Hold to (show a ring|draw)/) });
    await expect(rows.locator("kbd")).toHaveText(["R", "D"]);
    await page.getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await expect(rows.locator("kbd")).toHaveCount(0);
  });

  test("the layers are hidden from assistive technology, and the buttons carry the state", async ({ page }) => {
    await presenting(page);
    await expect(page.locator('[aria-hidden="true"] [data-ink]')).toHaveCount(1);
    await expect(page.locator('[aria-hidden="true"] [data-ring]')).toHaveCount(1);
    await expect(ringButton(page)).toHaveAttribute("aria-pressed", "false");
    await expect(drawButton(page)).toHaveAttribute("aria-pressed", "false");
  });

  test("the controls are no wider than their widest row", async ({ page }) => {
    await presenting(page);
    const group = (await controls(page).boundingBox())!;
    const last = (await exit(page).boundingBox())!;
    expect(group.x + group.width - (last.x + last.width)).toBeLessThan(20);
  });

  test("following the pointer and drawing change no part of the page React renders", async ({ page }) => {
    await presenting(page);
    const empty = await emptySpot(page);
    await page.mouse.move(empty.x, empty.y);
    await press(page, ringButton(page));
    await press(page, drawButton(page));
    await page.mouse.move(empty.x, empty.y);
    await page.evaluate(() => {
      const w = window as unknown as { mutations: number };
      w.mutations = 0;
      new MutationObserver((list) => (w.mutations += list.length)).observe(document.getElementById("root")!, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await drag(page, empty, { x: empty.x + 120, y: empty.y - 60 });
    await expectInk(page);
    expect(await page.evaluate(() => (window as unknown as { mutations: number }).mutations)).toBe(0);
  });

});

test.describe("Presentation mode, pointing on a Dynamic View", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.checkout}` });

  test("draws without selecting a Step, panning or playing", async ({ page }) => {
    await open(page, "#/view/shop:full-checkout");
    await startPresenting(page);
    const place = hash(page);
    const before = await page.locator(".react-flow__viewport").evaluate((e) => getComputedStyle(e).transform);
    const empty = await emptySpot(page);
    await page.keyboard.down("d");
    await drag(page, empty, { x: empty.x + 140, y: empty.y - 70 });
    await page.mouse.dblclick(empty.x, empty.y);
    await page.keyboard.up("d");
    await expectInk(page);
    expect(hash(page)).toBe(place);
    await expect(page.locator(".react-flow__viewport")).toHaveCSS("transform", before);
    await expectNoInk(page);
  });
});
