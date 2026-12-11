import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { hash, node, open } from "./support.ts";

const panel = (page: Page) => page.getByRole("complementary", { name: "Panel" });

test.describe("the Panel", () => {
  test("shows an Element under one header, takes focus on its heading, and Close returns focus to the node", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    await expect(panel(page)).toHaveCount(1);
    const heading = panel(page).getByRole("heading", { level: 2, name: "Cart" });
    await expect(heading).toBeFocused();
    await expect(panel(page).getByText("Service · shop:cart")).toBeVisible();

    await panel(page).getByRole("button", { name: "Close Cart" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByTestId("rf__node-shop:cart")).toBeFocused();
  });

  test("shows an edge in the same landmark, and Close returns focus to the edge", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout&rel=shop:web,shop:cart");
    await expect(panel(page)).toHaveCount(1);
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText(/Web.*Cart/);
    await expect(panel(page).getByText(/^Relationship/)).toBeVisible();
    await panel(page).getByRole("button", { name: "Close Web to Cart" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByTestId("rf__edge-shop:web>shop:cart>call")).toBeFocused();
  });

  test("Escape closes a Flyout first, then goes Back in the Panel, then clears the Lens", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout&sel=shop:cart&impact=shop:cart&way=both");
    await expect(panel(page)).toBeVisible();
    await page.getByRole("button", { name: "Views" }).click();
    const flyout = page.getByRole("dialog", { name: "Views" });
    await expect(flyout).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(flyout).toHaveCount(0);
    await expect(panel(page)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => hash(page)).toBe("#/view/c2?open=shop:checkout&impact=shop:cart&way=both");

    await page.keyboard.press("Escape");
    await expect.poll(() => hash(page)).toBe("#/view/c2?open=shop:checkout");
  });
});

test.describe("the Panel on the networking site", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.networking}` });

  test("shows a Deployment Target in the same landmark, with its own Close", async ({ page }) => {
    await open(page, "#/view/networking/prod");
    await node(page, "platform:snet-app").click({ position: { x: 12, y: 12 } });
    await expect(panel(page).getByRole("heading", { level: 2, name: "App subnet" })).toBeFocused();
    await expect(panel(page).getByText(/^Deployment Target · /)).toBeVisible();
    await panel(page).getByRole("button", { name: "Close App subnet" }).click();
    await expect(page.getByTestId("rf__node-platform:snet-app")).toBeFocused();
  });
});
