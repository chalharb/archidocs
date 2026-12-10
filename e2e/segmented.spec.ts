import { expect, test, type Locator, type Page } from "@playwright/test";
import { SITES } from "./sites.ts";
import { settled } from "./support.ts";

/** WCAG contrast between an option's text color and the first opaque background behind it. */
const contrast = (option: Locator) =>
  option.evaluate((el) => {
    const rgb = (css: string) => css.match(/[\d.]+/g)!.map(Number);
    let ground = el as Element | null;
    while (ground && rgb(getComputedStyle(ground).backgroundColor)[3] === 0) ground = ground.parentElement;
    const luminance = (css: string) => {
      const [r = 0, g = 0, b = 0] = rgb(css).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [luminance(getComputedStyle(el).color), luminance(getComputedStyle(ground ?? document.body).backgroundColor)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    // Every .arc-segmented: two on the paper state strip, one on the dark plate, one built from labels in a flyout.
    const cases: [string, string, (page: Page) => Promise<Locator>][] = [
      ["Impact direction", `${SITES.landscape}#/view/c2?impact=core:mainframe&way=both`, async (page) => page.getByRole("region", { name: "Lens" }).getByRole("group", { name: "Impact direction" }).getByRole("button")],
      ["Paths", `${SITES.landscape}#/view/c2?from=digital:spa&to=core:mainframe`, async (page) => page.getByRole("region", { name: "Lens" }).getByRole("group", { name: "Paths" }).getByRole("button")],
      ["Chart", `${SITES.checkout}#/view/shop:pay`, async (page) => page.getByRole("group", { name: "Chart" }).getByRole("button")],
      ["Group", `${SITES.landscape}#/view/c2`, async (page) => {
        await page.getByRole("button", { name: "Views" }).click();
        return page.getByRole("radiogroup", { name: "Group" }).locator("span");
      }],
    ];
    for (const [group, place, options] of cases) {
      test(`every ${group} option is readable against its ground`, async ({ page }) => {
        await page.goto(place);
        await settled(page);
        const each = await options(page);
        await expect(each.first()).toBeVisible();
        for (const option of await each.all()) expect(await contrast(option), (await option.textContent()) ?? "").toBeGreaterThanOrEqual(4.5);
      });
    }
  });
}
