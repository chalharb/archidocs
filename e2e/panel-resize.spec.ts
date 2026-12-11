import { expect, test } from "@playwright/test";
import { entered, node, open } from "./support.ts";

test.describe("the side panel's width", () => {
  test("the handle resizes by keyboard and drag, clamps, keeps the width across a reload, and double-click resets it", async ({ page }) => {
    await open(page, "#/view/c2?open=shop:checkout");
    await node(page, "shop:cart").click();
    const panel = page.getByRole("complementary", { name: "Panel" });
    const handle = page.getByRole("separator", { name: "Resize panel" });
    const width = async () => Math.round((await panel.boundingBox())!.width);
    expect(await width()).toBe(340);
    await expect(handle).toHaveAttribute("aria-orientation", "vertical");
    await expect(handle).toHaveAttribute("aria-valuemin", "340");
    await expect(handle).toHaveAttribute("aria-valuemax", "840");

    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    expect(await width()).toBe(364);
    await expect(handle).toHaveAttribute("aria-valuenow", "364");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect(await width()).toBe(340);

    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 3, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x - 160, box.y + 100);
    await page.mouse.up();
    expect(Math.abs((await width()) - 500)).toBeLessThanOrEqual(2);
    await page.keyboard.press("End");
    expect(await width()).toBe(840);

    await page.reload();
    await expect(panel).toBeVisible();
    expect(await width()).toBe(840);

    await handle.dblclick();
    expect(await width()).toBe(340);
  });

  test("the Flyout's handle resizes by keyboard and drag, clamps, keeps the width across a reload, and double-click resets it", async ({ page }) => {
    await open(page, "#/view/c2");
    await page.getByRole("button", { name: "Views" }).click();
    const flyout = page.getByRole("dialog", { name: "Views" });
    await entered(flyout);
    const handle = page.getByRole("separator", { name: "Resize Flyout" });
    const width = async () => Math.round((await flyout.boundingBox())!.width);
    expect(await width()).toBe(320);
    await expect(handle).toHaveAttribute("aria-valuemin", "240");

    await handle.focus();
    await page.keyboard.press("ArrowRight");
    expect(await width()).toBe(344);
    await page.keyboard.press("Home");
    expect(await width()).toBe(240);

    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 3, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 163, box.y + 100);
    await page.mouse.up();
    expect(Math.abs((await width()) - 400)).toBeLessThanOrEqual(6);
    await page.keyboard.press("End");
    const max = await width();
    expect(max).toBeGreaterThan(400);

    await page.reload();
    await page.getByRole("button", { name: "Views" }).click();
    await entered(flyout);
    expect(await width()).toBe(max);

    await handle.dblclick();
    expect(await width()).toBe(320);
  });
});
