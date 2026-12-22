import { expect, test, type Locator, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { controls, hash, node, open, startPresenting } from "./support.ts";

const panel = (page: Page) => page.getByRole("complementary", { name: "Panel" });
const box = (page: Page, id: string) => page.getByTestId(`rf__node-${id}`);
const edge = (page: Page, id: string) => page.getByTestId(`rf__edge-${id}`);

/** Presses Tab until `to` has the focus, as a keyboard user reaches it. */
async function tabTo(page: Page, to: Locator) {
  await expect(async () => {
    await page.keyboard.press("Tab");
    await expect(to).toBeFocused({ timeout: 1 });
  }).toPass({ intervals: [0], timeout: 10_000 });
}

test.describe("a box or an edge on the canvas, by keyboard", () => {
  // Checkout is an open box with Cart inside it: only the focused one is selected.
  for (const [key, id] of [["Enter", "shop:cart"], ["Space", "shop:checkout"]] as const)
    test(`${key} selects the focused box ${id}, and Close gives the focus back`, async ({ page }) => {
      await open(page, "#/view/c2");
      await tabTo(page, box(page, id));
      await expect(box(page, id)).toHaveCSS("outline-style", "solid");
      await page.keyboard.press(key);
      await expect(node(page, id)).toHaveAttribute("aria-selected", "true");
      expect(hash(page)).toBe(`#/view/c2?sel=${id}`);
      await expect(panel(page).getByRole("heading", { level: 2 })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(panel(page)).toHaveCount(0);
      await expect(box(page, id)).toBeFocused();
    });

  for (const key of ["Enter", "Space"])
    test(`${key} selects the focused edge, which shows that it has the focus`, async ({ page }) => {
      await open(page, "#/view/c2");
      const cart = edge(page, "shop:web>shop:cart>call");
      await tabTo(page, cart);
      await expect(cart).toHaveCSS("outline-style", "solid");
      await page.keyboard.press(key);
      await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(/Web.*Cart/);
      expect(hash(page)).toBe("#/view/c2?rel=shop:web,shop:cart");
    });

  for (const key of ["Shift+Enter", "Shift+Space"])
    test(`${key} picks the focused box, and again drops it`, async ({ page }) => {
      await open(page, "#/view/c2");
      await tabTo(page, box(page, "shop:cart"));
      await page.keyboard.press(key);
      await expect(node(page, "shop:cart")).toHaveAttribute("data-picked", "true");
      await expect(node(page, "shop:cart")).toHaveAttribute("aria-selected", "false");
      await expect(box(page, "shop:cart")).toBeFocused();
      await page.keyboard.press(key);
      await expect(page.locator("[data-picked]")).toHaveCount(0);
    });

  test("a button inside a box keeps its own Enter, and does not select the box", async ({ page }) => {
    await open(page, "#/view/c2");
    await tabTo(page, page.getByRole("button", { name: "Collapse Checkout" }));
    await page.keyboard.press("Enter");
    await expect.poll(() => hash(page)).toBe("#/view/c2?closed=shop:checkout");
  });
});

test.describe("Space on a Dynamic View", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.checkout}` });
  const play = (page: Page) => page.getByRole("group", { name: "Step controls" }).getByRole("button", { name: "Play" });

  test("presses the focused button, and starts no playback", async ({ page }) => {
    await open(page, "#/view/shop:pay");
    const brokers = page.getByRole("button", { name: "Show brokers" });
    await tabTo(page, brokers);
    await page.keyboard.press("Space");
    await expect(brokers).toHaveAttribute("aria-pressed", "true");
    await expect(play(page)).toBeVisible();
  });

  test("opens the focused Key, and starts no playback", async ({ page }) => {
    await open(page, "#/view/shop:pay");
    const key = page.locator(".arc-key");
    await tabTo(page, key.locator("summary"));
    await page.keyboard.press("Space");
    await expect(key).toHaveAttribute("open", "");
    await expect(play(page)).toBeVisible();
  });
});

test.describe("the arrow keys in Find", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.bigBank}` });

  test("keep the active result in view, and a new search starts from the top", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 400 });
    await open(page, "#/view/c1");
    await page.keyboard.press("/");
    const find = page.getByRole("dialog", { name: "Find" });
    await page.keyboard.type("digita");
    const options = find.getByRole("option");
    const last = (await options.count()) - 1;
    await expect(options.nth(last)).not.toBeInViewport();
    for (let i = 0; i < last; i++) await page.keyboard.press("ArrowDown");
    await expect(options.nth(last)).toHaveAttribute("aria-selected", "true");
    await expect(options.nth(last)).toBeInViewport({ ratio: 1 });
    await page.keyboard.type("l");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await expect(options.first()).toBeInViewport({ ratio: 1 });
  });
});

test.describe("a Tour's Back button", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.bigBank}` });

  test("keeps the focus when it reaches Stop 1, and then does nothing", async ({ page }) => {
    await open(page, "#/view/c2/digital:internet-banking?sel=digital:api&tour=digital:first-day&stop=2");
    const card = page.getByRole("region", { name: "Tour: Your first day at Big Bank" });
    const back = card.getByRole("button", { name: "Back", exact: true });
    await tabTo(page, back);
    await page.keyboard.press("Enter");
    await expect(card).toContainText("Stop 1 of 6");
    await expect(back).toBeFocused();
    await expect(back).toBeDisabled();
    const place = hash(page);
    await page.keyboard.press("Enter");
    expect(hash(page)).toBe(place);
    await page.keyboard.press("ArrowRight");
    await expect(card).toContainText("Stop 2 of 6");
    await expect(back).toBeEnabled();
  });
});

test.describe("closing Find or a flyout gives the focus back", () => {
  const railButton = (page: Page, name: string) => page.getByRole("navigation", { name: "Rail" }).getByRole("button", { name, exact: true });
  const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });

  test("Find, to the box it was opened from or the button that opened it", async ({ page }) => {
    await open(page, "#/view/c2");
    await tabTo(page, box(page, "shop:cart"));
    await page.keyboard.press("/");
    await expect(dialog(page, "Find").getByRole("searchbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(box(page, "shop:cart")).toBeFocused();

    await railButton(page, "Find").press("Enter");
    await expect(dialog(page, "Find").getByRole("searchbox")).toBeFocused();
    for (const key of ["Enter", "Space"]) {
      await dialog(page, "Find").getByRole("button", { name: "Close" }).press(key);
      await expect(railButton(page, "Find")).toBeFocused();
      await expect(dialog(page, "Find")).toHaveCount(0);
      await railButton(page, "Find").press("Enter");
    }
  });

  for (const key of ["Enter", "Space"])
    test(`${key} on a row of a flyout picks it, and does not open the flyout again`, async ({ page }) => {
      await open(page, "#/view/c2");
      await railButton(page, "Teams").press("Enter");
      await dialog(page, "Teams").getByRole("button", { name: /Payments/ }).press(key);
      await expect(railButton(page, "Teams")).toBeFocused();
      await expect(dialog(page, "Teams")).toHaveCount(0);
      expect(hash(page)).toBe("#/view/c2?team=payments-team");

      await railButton(page, "Views").press("Enter");
      await dialog(page, "Views").getByRole("button", { name: "C1 Landscape" }).press(key);
      await expect(railButton(page, "Views")).toBeFocused();
      await expect(dialog(page, "Views")).toHaveCount(0);
      await expect.poll(() => hash(page)).toContain("#/view/c1");

      await railButton(page, "Model").press("Enter");
      await dialog(page, "Model").getByRole("button", { name: "Expand People" }).press(key);
      await dialog(page, "Model").getByRole("button", { name: "Shopper" }).press(key);
      await expect(panel(page).getByRole("heading", { level: 2, name: "Shopper" })).toBeFocused();
      await expect(dialog(page, "Model")).toHaveCount(0);
    });

  test("Enter on a result does not press the button on the canvas that had the focus", async ({ page }) => {
    await open(page, "#/view/c2");
    await tabTo(page, page.getByRole("button", { name: "Collapse Checkout" }));
    await page.keyboard.press("/");
    await page.keyboard.type("Cart DB");
    await page.keyboard.press("Enter");
    await expect(panel(page).getByRole("heading", { level: 2, name: "Cart DB" })).toBeFocused();
    expect(hash(page)).toBe("#/view/c2?sel=shop:cart-db");
  });

  test("Enter on a result while presenting does not open Find again", async ({ page }) => {
    await open(page, "#/view/c2");
    await startPresenting(page);
    const button = controls(page).getByRole("button", { name: "Find" });
    await tabTo(page, button);
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Find").getByRole("searchbox")).toBeFocused();
    await page.keyboard.type("Cart DB");
    await page.keyboard.press("Enter");
    await expect(node(page, "shop:cart-db")).toHaveAttribute("aria-selected", "true");
    await expect(button).toBeFocused();
    await expect(dialog(page, "Find")).toHaveCount(0);
  });

  test("a pick of what the Tour's Stop already shows moves the focus to the Panel's heading", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.bigBank}#/view/c2/digital:internet-banking?sel=digital:api&tour=digital:first-day&stop=2`);
    await page.getByRole("region", { name: "Tour: Your first day at Big Bank" }).focus();
    await page.keyboard.press("/");
    await page.keyboard.type("API Application");
    await page.keyboard.press("Enter");
    await expect(dialog(page, "Find")).toHaveCount(0);
    await expect(panel(page).getByRole("heading", { level: 2, name: "API Application" })).toBeFocused();
  });

  for (const name of ["Model", "Teams", "Views", "Connect an agent", "Preferences"])
    test(`${name}, to its Rail button`, async ({ page }) => {
      await open(page, "#/view/c2");
      const close = dialog(page, name).getByRole("button", { name: "Close", exact: true });
      for (const key of ["Enter", "Space", "Escape"]) {
        await railButton(page, name).press("Enter");
        await tabTo(page, close);
        await page.keyboard.press(key);
        await expect(railButton(page, name)).toBeFocused();
        await expect(dialog(page, name)).toHaveCount(0);
      }
    });

  test("a flyout that another replaces leaves the focus on the other's button", async ({ page }) => {
    await open(page, "#/view/c2");
    await railButton(page, "Model").press("Enter");
    await railButton(page, "Views").press("Enter");
    await tabTo(page, dialog(page, "Views").getByRole("button", { name: "Close", exact: true }));
    await page.keyboard.press("Enter");
    await expect(railButton(page, "Views")).toBeFocused();
  });

  test("a pick that opens the Panel moves the focus to its heading, a playing Tour included", async ({ page }) => {
    const heading = panel(page).getByRole("heading", { level: 2 });
    await open(page, "#/view/c2");
    await railButton(page, "Find").press("Enter");
    await page.keyboard.type("Cart DB");
    await page.keyboard.press("Enter");
    await expect(heading).toHaveText("Cart DB");
    await expect(heading).toBeFocused();
    await expect(dialog(page, "Find")).toHaveCount(0);

    await page.goto(`http://127.0.0.1:${PORT}${SITES.bigBank}#/view/c1`);
    await railButton(page, "Views").press("Enter");
    await dialog(page, "Views").getByRole("button", { name: "Your first day at Big Bank" }).press("Enter");
    await expect(page.getByRole("region", { name: "Tour: Your first day at Big Bank" })).toBeFocused();
    await page.keyboard.press("/");
    await page.keyboard.type("API Application");
    await page.keyboard.press("Enter");
    await expect(heading).toHaveText("API Application");
    await expect(heading).toBeFocused();

    // By mouse too, where the clicked result has the focus.
    await page.getByRole("region", { name: "Tour: Your first day at Big Bank" }).focus();
    await page.keyboard.press("/");
    await page.keyboard.type("Mainframe Banking System Facade");
    await dialog(page, "Find").getByRole("option").first().click();
    await expect(heading).toHaveText("Mainframe Banking System Facade");
    await expect(heading).toBeFocused();
  });

  test("Find while presenting leaves the controls free to hide", async ({ page }) => {
    await open(page, "#/view/c2");
    await startPresenting(page);
    await page.mouse.move(700, 450);
    await page.keyboard.press("/");
    await expect(dialog(page, "Find").getByRole("searchbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(controls(page)).toBeFocused();
    await expect(controls(page)).toHaveCSS("opacity", "0");
  });
});
