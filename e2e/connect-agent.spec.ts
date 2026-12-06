import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { serveDev, type DevServer } from "../src/cli/dev.ts";
import { checkoutAt } from "../src/workspace/index.ts";
import { viewerWorkspace } from "../test/support/fixtures.ts";
import { writeWorkspace } from "../test/support/workspace.ts";
import { PORT, SITES } from "./sites.ts";
import { settled } from "./support.ts";

const flyout = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Connect an agent" });
const siteUrl = (path: string) => `http://127.0.0.1:${PORT}${path}`;

test.describe("Connect an agent", () => {
  test("opens from the rail with the --bundle command for the site and the guide, and no endpoint when site.json has none", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("./#/view/c2");
    await settled(page);
    await page.getByRole("navigation", { name: "Rail" }).getByRole("button", { name: "Connect an agent" }).click();

    await expect(flyout(page)).toContainText(`npx archidocs mcp --bundle ${siteUrl(SITES.landscape)}`);
    await expect(flyout(page).getByRole("button", { name: "Copy endpoint" })).toHaveCount(0);
    await expect(flyout(page).getByRole("link", { name: "How to connect an agent" })).toHaveAttribute("href", "https://archidocs.dev/docs/guides/agents/connect-mcp/");

    await flyout(page).getByRole("button", { name: "Copy command" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`npx archidocs mcp --bundle ${siteUrl(SITES.landscape)}`);
  });

  test("shows the Hosted MCP Endpoint resolved against the site URL when site.json has one, with a copy button", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(`${SITES.mcp}#/view/c2`);
    await settled(page);
    await page.getByRole("navigation", { name: "Rail" }).getByRole("button", { name: "Connect an agent" }).click();

    await expect(flyout(page)).toContainText(`npx archidocs mcp --bundle ${siteUrl(SITES.mcp)}`);
    await expect(flyout(page)).toContainText(`${siteUrl(SITES.mcp)}mcp`);
    await flyout(page).getByRole("button", { name: "Copy endpoint" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${siteUrl(SITES.mcp)}mcp`);
  });

  test("is a keyboard-operable dialog that Escape closes", async ({ page }) => {
    await page.goto("./#/view/c2");
    await settled(page);
    const button = page.getByRole("navigation", { name: "Rail" }).getByRole("button", { name: "Connect an agent" });
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(flyout(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(flyout(page)).toHaveCount(0);
  });

  test("renders a hostile mcp value as text, never as markup", async ({ page }) => {
    await page.route("**/site.json", (route) => route.fulfill({ json: { workspace: "x", mcp: "https://e.example/<img src=x onerror=window.pwned=1>" } }));
    await page.goto("./#/view/c2");
    await settled(page);
    await page.getByRole("navigation", { name: "Rail" }).getByRole("button", { name: "Connect an agent" }).click();
    await expect(flyout(page).locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
  });

  test("fits the phone tab bar, all six items, on a 375px screen", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("./#/view/c2");
    await settled(page);
    const rail = page.getByRole("navigation", { name: "Rail" });
    expect(await rail.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    for (const item of await rail.locator("a, button").all()) {
      const box = (await item.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect(rail.getByRole("button", { name: "Connect an agent" })).toBeInViewport({ ratio: 1 });
  });

  test.describe("under archidocs dev", () => {
    let dev: DevServer | undefined;
    test.afterEach(async () => dev?.close());

    test("shows npx archidocs mcp, without --bundle", async ({ page }) => {
      const { root } = await writeWorkspace(viewerWorkspace);
      dev = await serveDev({ checkout: checkoutAt(root), viewerDir: fileURLToPath(new URL("../dist/viewer/", import.meta.url)), port: 0 });
      await page.goto(`${dev.url}#/view/c2`);
      await settled(page);
      await page.getByRole("navigation", { name: "Rail" }).getByRole("button", { name: "Connect an agent" }).click();

      await expect(flyout(page).locator("code")).toHaveText(["npx archidocs mcp"]);
    });
  });
});
