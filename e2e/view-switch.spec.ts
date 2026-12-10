import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { hash, node, open, settled } from "./support.ts";

test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.networking}` });

const picked = (page: Page) => page.locator('[data-node][data-picked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-node")!).sort());

/** Picks `to` in the location bar's view switch. */
async function switchTo(page: Page, to: "Logical" | "Networking" | "Infrastructure") {
  await page.getByRole("button", { name: /^View:/ }).click();
  await page.getByRole("menu", { name: "View" }).getByRole("menuitemradio", { name: to }).click();
  await settled(page);
}

test.describe("the Logical / Networking / Infrastructure switch", () => {
  test("moves between Networking and Infrastructure keeping the Environment and the picks on a Deployment drawn in both", async ({ page }) => {
    await open(page, "#/view/networking/staging?picks=shop:web@platform:plan-eu@platform:snet-app,platform:eu");
    await expect(page.getByRole("button", { name: "View: Networking" })).toBeVisible();

    await switchTo(page, "Infrastructure");
    expect(hash(page)).toBe("#/view/infrastructure/staging?picks=platform:eu,shop:web@platform:plan-eu");
    expect(await picked(page)).toEqual(["platform:eu", "shop:web@platform:plan-eu"]);

    await switchTo(page, "Networking");
    expect(hash(page)).toBe("#/view/networking/staging?picks=platform:eu,shop:web@platform:plan-eu@platform:snet-app");
    await expect(page.getByRole("button", { name: "View: Networking" })).toBeVisible();
  });

  test("goes to c1 for Logical, and back to the last Environment used, or else the first", async ({ page }) => {
    await open(page, "#/view/infrastructure/staging");
    await switchTo(page, "Logical");
    expect(hash(page)).toBe("#/view/c1");
    await expect(page.getByRole("button", { name: "View: Logical" })).toBeVisible();

    await switchTo(page, "Networking");
    expect(hash(page)).toBe("#/view/networking/staging");
  });

  test("opens the first Environment when none has been used", async ({ page }) => {
    await open(page, "#/view/c1");
    await switchTo(page, "Infrastructure");
    expect(hash(page)).toBe("#/view/infrastructure/prod");
  });

  test("works by keyboard", async ({ page }) => {
    await open(page, "#/view/c1");
    await page.getByRole("button", { name: /^View:/ }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitemradio", { name: "Networking" }).focus();
    await page.keyboard.press("Enter");
    await settled(page);
    expect(hash(page)).toBe("#/view/networking/prod");
  });

  test("offers the Team lens alone in the Networking and Infrastructure Views", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:web");
    await node(page, "shop:web").click();
    const panel = page.getByRole("complementary", { name: "Element" });
    await expect(panel.getByRole("button", { name: "Both ways impact" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Connect to…" })).toBeVisible();

    for (const view of ["networking/prod", "infrastructure/prod"]) {
      await open(page, `#/view/${view}`);
      await page.locator('[data-node^="shop:web@"]').first().click();
      await expect(panel.getByRole("button", { name: "Team lens: Core" })).toBeVisible();
      await expect(panel.getByRole("button", { name: "Both ways impact" })).toHaveCount(0);
      await expect(panel.getByRole("button", { name: "Connect to…" })).toHaveCount(0);
    }
  });

  test("drops an impact lens when moving to a view that cannot show it", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:web&impact=shop:web&way=both");
    await switchTo(page, "Networking");
    expect(hash(page)).toBe("#/view/networking/prod");
  });

  test("the Views tree groups the Views under Logical, Networking and Infrastructure", async ({ page }) => {
    await open(page, "#/view/c1");
    await page.getByRole("button", { name: "Views" }).click();
    const tree = page.getByRole("dialog", { name: "Views" }).getByRole("tree");
    await expect(tree.getByRole("treeitem", { level: 1 })).toHaveText([/^Logical/, /^Networking/, /^Infrastructure/]);
    await tree.getByRole("button", { name: "Expand Networking" }).click();
    await expect(tree.getByRole("button", { name: "Production (Networking)" })).toBeVisible();
  });
});
