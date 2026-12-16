import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { hash, node, nodeIds, open, settled } from "./support.ts";

/** The ids of the boxes stepped back, as a Lens steps them back: `data-hit="false"`. */
const dimmed = (page: Page) => page.locator('[data-node][data-hit="false"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-node")!).sort());
const exit = (page: Page) => page.getByRole("group", { name: "Presenting" }).getByRole("button", { name: "Exit" });
const edgeHit = (page: Page, id: string) => page.locator(`.arc-edge-hit[data-edge-hit="${id}"]`);

async function present(page: Page) {
  await page.getByRole("button", { name: "Present", exact: true }).click();
  await expect(exit(page)).toBeVisible();
  await settled(page);
}

/** Opens a place and presents it. */
async function presenting(page: Page, place: string) {
  await open(page, place);
  await present(page);
}

/** Clicks the middle of an edge. */
async function clickEdge(page: Page, id: string) {
  const spot = await edgeHit(page, id).evaluate((p: SVGPathElement) => {
    const at = p.getPointAtLength(p.getTotalLength() / 2);
    return new DOMPoint(at.x, at.y).matrixTransform(p.getScreenCTM()!);
  });
  await page.mouse.click(spot.x, spot.y);
}

const OPEN = "#/view/c2?open=shop:checkout";

test.describe("Focus while presenting", () => {
  test("an Element dims the boxes it has no drawn edge to, and keeps its neighbours and the boxes around them", async ({ page }) => {
    await presenting(page, `${OPEN}&sel=shop:cart`);

    // Cart draws edges to Web, Cart DB and the Payments API; Checkout and Payments hold them.
    expect(await dimmed(page)).toEqual(["shop:events", "shop:fraud-check", "shop:order-history", "shop:shopper"]);
    // Dimmed in the Lens's own look: stepped back to the ground.
    const ground = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--ground)";
      document.querySelector(".arc-flow")!.append(probe);
      const { backgroundColor } = getComputedStyle(probe);
      probe.remove();
      return backgroundColor;
    });
    await expect(node(page, "shop:shopper")).toHaveCSS("background-color", ground);
    await expect(node(page, "shop:web")).not.toHaveCSS("background-color", ground);
    // Nothing else changed: the same boxes are still drawn, and edges between dimmed boxes fade as they always did.
    expect(await nodeIds(page)).toHaveLength(10);
    await expect(page.locator('.arc-faded:has(path[data-edge-from="shop:shopper"])')).toHaveCount(1);
  });

  test("selecting an open box keeps what is inside it readable, and what its inner boxes draw edges to", async ({ page }) => {
    await presenting(page, `${OPEN}&sel=shop:checkout`);

    expect(await dimmed(page)).toEqual(["shop:events", "shop:shopper"]);
  });

  test("selecting an edge keeps its two ends and the boxes around them", async ({ page }) => {
    await presenting(page, OPEN);
    await clickEdge(page, "shop:cart>payments:payments-api>call");

    await expect(page.locator(".arc-edge-picked")).toHaveCount(1);
    expect(await dimmed(page)).toEqual(["shop:cart-db", "shop:events", "shop:fraud-check", "shop:order-history", "shop:shopper", "shop:web"]);
  });

  test("an Element with no edges dims every box but itself and the boxes around it", async ({ page }) => {
    await presenting(page, `${OPEN}&sel=shop:events`);

    expect(await dimmed(page)).not.toContain("shop:events");
    expect((await dimmed(page)).length).toBe(9);
  });

  test("a selected id the View doesn't draw dims nothing", async ({ page }) => {
    await presenting(page, "#/view/c2?closed=shop:checkout&sel=shop:cart");

    await expect(node(page, "shop:cart")).toHaveCount(0);
    await expect(page.locator("[data-node][data-hit]")).toHaveCount(0);
  });

  test("a dimmed box stays clickable, so the presenter can move on to it", async ({ page }) => {
    await presenting(page, `${OPEN}&sel=shop:cart`);
    await node(page, "shop:shopper").click();

    expect(hash(page)).toContain("sel=shop:shopper");
    expect(await dimmed(page)).toEqual(["payments:payments", "payments:payments-api", "shop:cart", "shop:cart-db", "shop:checkout", "shop:events", "shop:fraud-check", "shop:order-history"]);
  });

  test("clearing the selection, or leaving the mode, undims everything", async ({ page }) => {
    await presenting(page, `${OPEN}&sel=shop:cart`);
    expect((await dimmed(page)).length).toBeGreaterThan(0);

    await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
    await expect(page.locator("[data-node][data-hit]")).toHaveCount(0);

    await node(page, "shop:cart").click();
    expect((await dimmed(page)).length).toBeGreaterThan(0);
    await exit(page).click();
    await expect(page.locator("[data-node][data-hit]")).toHaveCount(0);
    expect(hash(page)).toContain("sel=shop:cart");
  });

  test("the normal viewer's selection dims no box", async ({ page }) => {
    await open(page, `${OPEN}&sel=shop:cart`);

    await expect(node(page, "shop:cart")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-node][data-hit]")).toHaveCount(0);
  });

  test("with a Lens on, the Lens alone decides what is dimmed", async ({ page }) => {
    await open(page, `${OPEN}&sel=shop:cart&impact=shop:cart&way=both`);
    const lens = await dimmed(page);
    expect(lens.length).toBeGreaterThan(0);

    await present(page);
    expect(await dimmed(page)).toEqual(lens);
    await node(page, "shop:events").click();
    expect(await dimmed(page)).toEqual(lens);
  });

  test("on the Infrastructure View a Deployment keeps the Targets that hold it", async ({ page }) => {
    await presenting(page, "#/view/infrastructure/prod?sel=shop:cart@platform:eks-prod");

    expect(await dimmed(page)).toEqual(["payments:payments-api@platform:eks-prod", "payments:payments@platform:eks-prod"]);
  });
});

test.describe("Focus while presenting, on the Networking View", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.networking}` });

  test("on the Networking View a Network keeps the Network it connects to and the boxes around it", async ({ page }) => {
    await presenting(page, "#/view/networking/prod?sel=platform:vnet-eu");

    const ids = await nodeIds(page);
    const dim = await dimmed(page);
    // The Network's own subnets are inside it, and the Network it draws an edge to, with its Region, is connected.
    for (const kept of ["platform:vnet-eu", "platform:snet-app", "platform:eu", "platform:vnet-us", "platform:us", "shop:api@platform:plan-eu@platform:snet-app"]) expect(dim).not.toContain(kept);
    expect(dim).toContain("platform:global");
    expect(dim.length).toBeLessThan(ids.length);
  });
});

test.describe("Focus while presenting, in Compare", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.history}` });

  test("a dimmed added, changed or removed box keeps its own mark", async ({ page }) => {
    await presenting(page, "#/view/c2?vs=v1&sel=shop:shopper");

    for (const [id, change] of [
      ["shop:wishlist", "added"],
      ["shop:legacy", "removed"],
    ] as const) {
      await expect(node(page, id)).toHaveAttribute("data-hit", "false");
      await expect(node(page, id)).toHaveAttribute("data-change", change);
    }
    await expect(node(page, "shop:wishlist").getByTestId("added")).toBeVisible();
    await expect(node(page, "shop:legacy")).toHaveClass(/arc-removed/);
    // Web is the Shopper's neighbour: it stays undimmed and keeps its changed dot.
    await expect(node(page, "shop:web")).not.toHaveAttribute("data-hit", /.*/);
    await expect(node(page, "shop:web").getByTestId("changed")).toBeVisible();
  });
});

test.describe("Focus on a large View", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.big}` });

  test("selecting dims the boxes the selection isn't connected to and stays quick", async ({ page }) => {
    await presenting(page, "#/view/c2");
    const first = (await nodeIds(page)).find((id) => id.includes("-svc-"))!;
    const started = Date.now();
    await node(page, first).click();
    await expect.poll(() => dimmed(page).then((d) => d.length)).toBeGreaterThan(50);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(await dimmed(page)).not.toContain(first);
  });
});
