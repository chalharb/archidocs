import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PALETTES } from "../src/render/index.ts";
import { PORT, SITES } from "./sites.ts";
import { open, settled } from "./support.ts";

const rail = (page: Page) => page.getByRole("navigation", { name: "Rail" });
const flyout = (page: Page) => page.getByRole("dialog", { name: "Preferences" });
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ground").trim().toLowerCase());

async function openPreferences(page: Page) {
  await rail(page).getByRole("button", { name: "Preferences" }).click();
  await expect(flyout(page)).toBeVisible();
}

test.describe("Preferences", () => {
  test("Theme starts at System and follows the OS as it changes", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page, "#/view/c2");
    await openPreferences(page);
    await expect(flyout(page).getByRole("radio", { name: "System" })).toBeChecked();
    expect(await theme(page)).toBe("dark");
    expect(await ground(page)).toBe(PALETTES.dark.ground.toLowerCase());

    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => theme(page)).toBe("light");
    expect(await ground(page)).toBe(PALETTES.light.ground.toLowerCase());
  });

  test("a chosen Theme overrides the OS, applies at once, and is kept on the next visit before first paint", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await open(page, "#/view/c2");
    await openPreferences(page);
    await flyout(page).getByRole("radio", { name: "Dark" }).check();
    expect(await theme(page)).toBe("dark");
    // The flyout stays open: it isn't a pick-and-close list.
    await expect(flyout(page)).toBeVisible();

    // The saved choice is applied by the inline script, before the app's module runs.
    await page.route("**/assets/*.js", (route) => route.abort());
    await page.reload();
    expect(await theme(page)).toBe("dark");
  });

  test("Escape closes it, and it never touches the URL", async ({ page }) => {
    await open(page, "#/view/c2");
    const before = page.url();
    await openPreferences(page);
    await flyout(page).getByRole("radio", { name: "Dark" }).check();
    await page.keyboard.press("Escape");
    await expect(flyout(page)).toHaveCount(0);
    expect(page.url()).toBe(before);
  });

  test("an export is drawn in the Theme on screen", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await open(page, "#/view/c2");
    await openPreferences(page);
    await flyout(page).getByRole("radio", { name: "Dark" }).check();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Export" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: "View as SVG" }).click()]);
    const svg = await readFile((await download.path())!, "utf8");
    expect(svg.toLowerCase()).toContain(PALETTES.dark.ground.toLowerCase());
    expect(svg.toLowerCase()).not.toContain(PALETTES.light.ground.toLowerCase());
  });

  test("turning Single-key shortcuts off stops / opening Find and drops its hint", async ({ page }) => {
    await open(page, "#/view/c2");
    const find = rail(page).getByRole("button", { name: "Find" });
    await expect(find).toHaveAttribute("aria-keyshortcuts", "/");

    await openPreferences(page);
    const shortcuts = flyout(page).getByRole("switch", { name: "Single-key shortcuts" });
    await expect(shortcuts).toBeChecked();
    await shortcuts.uncheck();
    await page.keyboard.press("Escape");

    await expect(find).not.toHaveAttribute("aria-keyshortcuts");
    await expect(find).toHaveAttribute("title", "Find");
    await page.keyboard.press("/");
    await expect(page.getByRole("dialog", { name: "Find" })).toHaveCount(0);
  });

  test("the switch explains itself, and the Keyboard shortcuts list follows it", async ({ page }) => {
    await open(page, "#/view/c2");
    await openPreferences(page);
    const shortcuts = flyout(page).getByRole("switch", { name: "Single-key shortcuts" });
    await expect(shortcuts).toHaveAccessibleDescription(/\/, J and K/);

    const list = flyout(page).getByRole("region", { name: "Keyboard shortcuts" });
    const row = (what: string) => list.locator("div", { has: page.getByText(what, { exact: true }) });
    await expect(row("Open Find").locator("kbd")).toHaveText(["/"]);
    await expect(row("Next Step").locator("kbd")).toHaveText(["J", "↓"]);

    await shortcuts.uncheck();
    await expect(row("Open Find").locator("kbd")).toHaveCount(0);
    await expect(row("Open Find")).toContainText("Off");
    await expect(row("Next Step").locator("kbd")).toHaveText(["↓"]);
  });

  test("turning Single-key shortcuts off stops J and K stepping a Dynamic View; arrow keys still do", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/shop:pay`);
    await settled(page);
    await openPreferences(page);
    await flyout(page).getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await page.keyboard.press("Escape");

    await expect(page.getByText("the up and down arrows to step")).toBeVisible();
    const selected = () => page.locator("[data-step-edge][data-selected=true]");
    await page.keyboard.press("j");
    await expect(selected()).toHaveCount(0);
    await page.keyboard.press("ArrowDown");
    await expect(selected().first()).toHaveAttribute("data-step", "1");
  });

  test("hiding a Dynamic View's walkthrough is kept with the Preferences, never in the URL, for every Dynamic View", async ({ page }) => {
    const base = `http://127.0.0.1:${PORT}${SITES.checkout}`;
    const panel = page.getByRole("complementary", { name: "Panel" });
    await page.goto(`${base}#/view/shop:pay`);
    await settled(page);
    const before = page.url();
    await panel.getByRole("button", { name: "Close Pay for an order" }).click();
    await expect(panel).toHaveCount(0);
    expect(page.url()).toBe(before);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("archidocs.preferences") ?? "{}") as Record<string, unknown>);
    expect(stored.hidden).toEqual(["walkthrough"]);

    // The theme is kept beside it.
    await openPreferences(page);
    await flyout(page).getByRole("radio", { name: "Dark" }).check();
    await page.keyboard.press("Escape");
    await page.goto(`${base}#/view/shop:full-checkout`);
    await settled(page);
    await expect(panel).toHaveCount(0);
    expect(await theme(page)).toBe("dark");
  });
});
