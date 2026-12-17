import { expect, type Locator, type Page } from "@playwright/test";
import type { Geometry } from "../test/render/geometry.ts";

/** A node on the canvas, by Element id. */
export const node = (page: Page, id: string) => page.locator(`[data-node="${id}"]`);

/** The ids of every node on the canvas, sorted. */
export async function nodeIds(page: Page): Promise<string[]> {
  const ids = await page.locator("[data-node]").evaluateAll((els) => els.map((e) => e.getAttribute("data-node")!));
  return ids.sort();
}

/** Opens a place in the viewer and waits until its View is laid out on the canvas. */
export async function open(page: Page, hash: string) {
  await page.goto(`./${hash}`);
  await settled(page);
}

/** Waits until the canvas shows a finished layout of the current URL's View. */
export async function settled(page: Page) {
  await expect(page.locator("[data-canvas]")).toHaveAttribute("data-state", "ready");
}

/** Waits until a Flyout or Panel has finished sliding in, so its geometry is final. */
export async function entered(locator: Locator) {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

/** The current place's hash. */
export const hash = (page: Page) => new URL(page.url()).hash;

/**
 * The canvas as drawn, in screen pixels: each node's box (with its parent)
 * and each edge's polyline and label patch, read from the rendered DOM.
 */
export async function renderedGeometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const nodes = [...document.querySelectorAll<HTMLElement>("[data-node]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.node!, parent: el.dataset.parent || null, x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const edges = [...document.querySelectorAll<SVGPathElement>("path[data-edge-from]")].map((path) => {
      const m = path.getScreenCTM()!;
      const numbers = (path.getAttribute("d") ?? "").match(/-?\d+(\.\d+)?/g)!.map(Number);
      const points = [];
      for (let i = 0; i + 1 < numbers.length; i += 2) {
        const p = new DOMPoint(numbers[i], numbers[i + 1]).matrixTransform(m);
        points.push({ x: p.x, y: p.y });
      }
      const drawn = path.dataset.drawnFrom ? { from: path.dataset.drawnFrom, to: path.dataset.drawnTo! } : undefined;
      // The label's patch, mapped by the line's CTM, since a label hidden at low zoom has none of its own.
      const patch = path.closest(".react-flow__edge")?.querySelector<SVGRectElement>(".arc-edge-label rect");
      const corners = patch && [new DOMPoint(patch.x.baseVal.value, patch.y.baseVal.value), new DOMPoint(patch.x.baseVal.value + patch.width.baseVal.value, patch.y.baseVal.value + patch.height.baseVal.value)].map((p) => p.matrixTransform(m));
      const labelBox = corners ? { x: corners[0]!.x, y: corners[0]!.y, width: corners[1]!.x - corners[0]!.x, height: corners[1]!.y - corners[0]!.y, title: "", detail: "" } : undefined;
      return { from: path.dataset.edgeFrom!, to: path.dataset.edgeTo!, drawn, points, labelBox };
    });
    return { nodes, edges };
  });
}

/** Opens the plate's Options menu, then one row of it; the row's sub-menu replaces the Options menu in place. */
export async function openOption(page: Page, row: string | RegExp) {
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await page.getByRole("menuitem", { name: row }).click();
}

/** The plate says the layout direction on Options' Layout direction row; look, then close the menu. */
export async function expectDirection(page: Page, name: string) {
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /^Layout direction/ })).toHaveAccessibleName(name);
  await page.keyboard.press("Escape");
}

/** Presentation mode's Present button, on the plate; a playing Tour's board has one too. */
export const present = (page: Page) => page.getByRole("main").getByRole("button", { name: "Present", exact: true });
/** The controls in the top-left corner while presenting. */
export const controls = (page: Page) => page.getByRole("group", { name: "Presenting" });
export const exit = (page: Page) => controls(page).getByRole("button", { name: "Exit" });
export const rail = (page: Page) => page.getByRole("navigation", { name: "Rail" });
export const options = (page: Page) => page.getByRole("button", { name: "Options", exact: true });

/** Presses Present and waits for the diagram to refit to the whole window. */
export async function startPresenting(page: Page) {
  await present(page).click();
  await expect(exit(page)).toBeVisible();
  await settled(page);
}

export async function expectNormalViewer(page: Page) {
  await expect(rail(page)).toBeVisible();
  await expect(options(page)).toBeVisible();
  await expect(controls(page)).toHaveCount(0);
}

/** Clicks a spot of the canvas with nothing drawn on it. */
export async function clickEmptyCanvas(page: Page) {
  const spot = await emptySpot(page);
  await page.mouse.click(spot.x, spot.y);
}

/** A point on the canvas with nothing drawn on it. */
export const emptySpot = (page: Page) =>
  page.evaluate(() => {
    for (let y = window.innerHeight - 10; y > 0; y -= 20)
      for (let x = 10; x < window.innerWidth; x += 20) if (document.elementFromPoint(x, y)?.matches(".react-flow__pane")) return { x, y };
    throw new Error("no empty canvas on screen");
  });

/** Brings the hidden controls back the way a presenter does: the pointer to the screen's left edge, where it can rest over them. */
export async function showControls(page: Page) {
  await page.mouse.move(0, 120);
  await expect(controls(page)).toHaveCSS("opacity", "1");
}

/** Clicks a control; the controls are hidden after 3 seconds, so the pointer goes to the edge first. */
export async function press(page: Page, button: Locator) {
  await showControls(page);
  await button.click();
}
