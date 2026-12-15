import { expect, test } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { hash, open } from "./support.ts";

test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.bigBank}` });

const TOUR = "Tour: Your first day at Big Bank";

test("plays the Big Bank Tour to its last Stop by keyboard, each Stop a link", async ({ page }) => {
  await open(page, "#/view/c1");
  await page.getByRole("button", { name: "Views" }).press("Enter");
  await page.getByRole("dialog", { name: "Views" }).getByRole("button", { name: "Your first day at Big Bank" }).press("Enter");

  const card = page.getByRole("region", { name: TOUR });
  await expect(card).toBeFocused();
  await expect(card).toContainText("Stop 1 of 6");
  await expect(card.getByRole("heading", { name: "The bank at a glance" })).toBeVisible();
  expect(hash(page)).toBe("#/view/c1?tour=digital:first-day&stop=1");

  const places = [
    "#/view/c2/digital:internet-banking?sel=digital:api",
    "#/view/c3/digital:api?sel=digital:mainframe-facade&adr=core:0001",
    "#/view/digital:mainframe-outage?impact=core:mainframe&way=upstream",
    "#/view/digital:sign-in?step=4",
    "#/view/infrastructure/prod?sel=digital:api@platform:eks-prod",
  ];
  for (const [i, place] of places.entries()) {
    await page.keyboard.press("ArrowRight");
    await expect(card).toContainText(`Stop ${i + 2} of 6`);
    await expect.poll(() => hash(page)).toBe(`${place}${place.includes("?") ? "&" : "?"}tour=digital:first-day&stop=${i + 2}`);
    // The Panel the Stop opens doesn't take the reader out of the Tour.
    await expect(card).toBeFocused();
  }
  await expect(card.getByRole("heading", { name: "Where it runs in production" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Panel" }).getByRole("heading", { name: "API Application" })).toBeVisible();

  await page.keyboard.press("ArrowLeft");
  await expect(card).toContainText("Stop 5 of 6");
  await page.keyboard.press("ArrowRight");
  await card.getByRole("button", { name: "Finish" }).press("Enter");
  await expect(card).toBeHidden();
  expect(hash(page)).toBe("#/view/infrastructure/prod?sel=digital:api@platform:eks-prod");
  await expect(page.getByRole("button", { name: "Views" })).toBeFocused();
});

test("opens a shared Stop link at that Stop, and offers the way back after the reader moves on", async ({ page }) => {
  await open(page, "#/view/c2/digital:internet-banking?sel=digital:api&tour=digital:first-day&stop=2");
  const card = page.getByRole("region", { name: TOUR });
  await expect(card).toContainText("Stop 2 of 6");
  await expect(card.getByRole("link", { name: "Back to this Stop" })).toHaveCount(0);

  // Escape clears the selection: the reader has left the Stop, the Tour still plays.
  await page.keyboard.press("Escape");
  await expect.poll(() => hash(page)).toBe("#/view/c2/digital:internet-banking?tour=digital:first-day&stop=2");
  await expect(card).toContainText("Stop 2 of 6");
  await card.getByRole("link", { name: "Back to this Stop" }).click();
  await expect.poll(() => hash(page)).toBe("#/view/c2/digital:internet-banking?sel=digital:api&tour=digital:first-day&stop=2");

  // Each station on the line is a link to its Stop.
  await card.getByRole("link", { name: "Stop 4: When the mainframe goes down" }).click();
  await expect.poll(() => hash(page)).toBe("#/view/digital:mainframe-outage?impact=core:mainframe&way=upstream&tour=digital:first-day&stop=4");
  await expect(card.getByRole("link", { name: /^Stop 4:/ })).toHaveAttribute("aria-current", "step");

  await card.getByRole("button", { name: "Close" }).click();
  await expect(card).toBeHidden();
  await expect(page.getByRole("button", { name: "Views" })).toBeFocused();
});
