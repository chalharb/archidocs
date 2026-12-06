import { expect, test } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { open, settled } from "./support.ts";

test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.landscape}` });

test.describe("failures are visible", () => {
  test("a layout worker that fails to load shows an error, and a later Layout starts a fresh worker", async ({ page }) => {
    await page.route("**/layout.worker*", (route) => route.abort());
    await page.goto("./#/view/c2");
    await expect(page.locator(".arc-error")).toContainText("Layout failed");
    await expect(page.locator("[data-canvas]")).toHaveAttribute("data-state", "busy");

    await page.unroute("**/layout.worker*");
    await page.evaluate(() => (location.hash = "#/view/c1"));
    await settled(page);
    await expect(page.locator("[data-node]").first()).toBeVisible();
  });

  test("a failed export shows its message in a banner", async ({ page }) => {
    await open(page, "#/view/c2");
    await page.route("**/*.wasm", (route) => route.abort());
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: "View as PNG" }).click();
    await expect(page.getByRole("alert")).toContainText("Export failed");

    await page.evaluate(() => (location.hash = "#/view/c1"));
    await settled(page);
    await expect(page.getByRole("alert")).toHaveCount(0);

    await page.evaluate(() => (location.hash = "#/view/c2"));
    await settled(page);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a failed Dynamic View export shows its message in a banner", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/shop:pay`);
    await settled(page);
    await page.route("**/*.wasm", (route) => route.abort());
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: "View as PNG" }).click();
    await expect(page.getByRole("alert")).toContainText("Export failed");
  });
});
