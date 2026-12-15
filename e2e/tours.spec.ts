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

test("docks the board under the canvas, and fits the drawing above it when a Tour starts on the View in sight", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "#/view/c1");
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByRole("dialog", { name: "Views" }).getByRole("button", { name: "Your first day at Big Bank" }).click();
  const board = (await page.getByRole("region", { name: TOUR }).boundingBox())!;
  const lowest = () => page.locator(".react-flow__node").evaluateAll((nodes) => Math.max(...nodes.map((n) => n.getBoundingClientRect().bottom)));
  await expect.poll(lowest).toBeLessThanOrEqual(board.y);
});

test("keeps the phone tab bar under the board", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "#/view/c1?tour=digital:first-day&stop=1");
  const board = (await page.getByRole("region", { name: TOUR }).boundingBox())!;
  const canvas = (await page.locator("[data-canvas]").boundingBox())!;
  const tab = (await page.getByRole("button", { name: "Views" }).boundingBox())!;
  expect(canvas.y + canvas.height).toBeLessThanOrEqual(board.y + 1);
  expect(tab.y).toBeGreaterThanOrEqual(board.y + board.height - 1);
  await expect(page.getByRole("button", { name: "Next" })).toBeInViewport();
});
