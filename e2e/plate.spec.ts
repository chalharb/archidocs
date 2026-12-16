import { expect, test } from "@playwright/test";
import { open, openOption, settled } from "./support.ts";
import { SITES } from "./sites.ts";

// C2 has crumbs and Go deeper; the full checkout is a Dynamic View, whose mode tools carry words. Rows is how many 40px rows a phone may give each.
const PLATES = [
  { name: "a Structural View", url: `${SITES.landscape}#/view/c2/shop:checkout`, phoneRows: 2 },
  { name: "a Dynamic View", url: `${SITES.checkout}#/view/shop:full-checkout`, phoneRows: 3 },
  // A PR preview opens Comparing with its base, so the plate carries the Changes toggle.
  { name: "a PR preview", url: SITES.preview, phoneRows: 3 },
];

test.describe("the location plate", () => {
  for (const { name, url, phoneRows } of PLATES)
  for (const width of [375, 767, 768, 820, 899, 900, 959, 960, 1024, 1280, 1600]) {
    test(`on ${name} at ${width}px no control overlaps another and nothing overflows`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(url);
      await settled(page);
      const plate = page.locator(".arc-plate");
      await expect(plate.getByRole("button", { name: "Options", exact: true })).toBeVisible();
      await expect(plate.getByRole("button", { name: "Forward" })).toBeVisible();

      const boxes = await plate.evaluate((el) => {
        const controls = [...el.querySelectorAll<HTMLElement>(".arc-where :is(button, a, [aria-current] span), .arc-tools :is(button, a)")];
        return controls
          .map((c) => ({ name: c.getAttribute("aria-label") ?? c.textContent ?? "", rect: c.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0)
          .map(({ name, rect }) => ({ name, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }));
      });
      expect(boxes.length).toBeGreaterThan(5);
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const overlap = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
          expect(overlap, `${a.name} overlaps ${b.name}`).toBe(false);
        }
      }
      expect(await plate.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      // The crumbs stay inside their nav box: they shorten or clip, never spill over the controls beside it.
      const spill = await plate.locator("nav").evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        return [...nav.querySelectorAll("li")].some((li) => li.getBoundingClientRect().width > 0 && li.getBoundingClientRect().right > box.right + 0.5);
      });
      expect(spill).toBe(false);
      if (width < 768) {
        const where = await plate.evaluate((el) => el.getBoundingClientRect().height - (el.querySelector(".arc-state")?.getBoundingClientRect().height ?? 0));
        expect(where).toBeLessThanOrEqual(phoneRows * 40 + (phoneRows - 1) * 8 + 16);
      }
    });
  }

  test("Options reaches Recent and Export by keyboard, Escape goes back a level and then closes", async ({ page }) => {
    await open(page, "#/view/c2");
    const options = page.getByRole("button", { name: "Options", exact: true });
    await options.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { name: "Options" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Recent" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Export" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { name: "Export" })).toBeVisible();
    await expect(page.locator(".arc-menu").getByRole("button", { name: "Back" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "Options" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Export" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(options).toBeFocused();

    await openOption(page, "Export");
    await page.getByRole("button", { name: "Options", exact: true }).click();
    await page.getByRole("button", { name: "Options", exact: true }).click();
    await expect(page.getByRole("menu", { name: "Options" })).toBeVisible();
  });

  test("on a phone the crumbs show the parent and the tile, with no arrow before a hidden scope", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, "#/view/c3/shop:cart");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem");
    const visible = await crumbs.evaluateAll((items) => items.filter((li) => getComputedStyle(li).display !== "none").map((li) => getComputedStyle(li, "::before").display));
    expect(visible).toHaveLength(2);
    expect(visible[0]).toBe("none");
  });
});
