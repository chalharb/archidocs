import { expect, test } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { node, nodeIds, open, renderedGeometry } from "./support.ts";

test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.networking}` });

const inside = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;

test.describe("Network Engineer: the Networking View", () => {
  test("draws a Deployment inside both of its subnets, with the subnet's address, and no hosting Targets", async ({ page }) => {
    await open(page, "#/view/networking/prod");
    await expect(page.getByRole("navigation", { name: "Breadcrumbs" })).toContainText("Production (Networking)");

    const boxes = new Map((await renderedGeometry(page)).nodes.map((n) => [n.id, n]));
    for (const [deployment, subnet, network, location] of [
      ["shop:web@platform:plan-eu@platform:snet-app", "platform:snet-app", "platform:vnet-eu", "platform:eu"],
      ["shop:web@platform:plan-eu@platform:snet-data", "platform:snet-data", "platform:vnet-eu", "platform:eu"],
    ] as const) {
      const chain = [deployment, subnet, network, location];
      for (let i = 0; i + 1 < chain.length; i++) expect(inside(boxes.get(chain[i]!)!, boxes.get(chain[i + 1]!)!), `${chain[i]} in ${chain[i + 1]}`).toBe(true);
    }
    await expect(node(page, "platform:snet-app")).toContainText("10.0.1.0/24");

    const ids = await nodeIds(page);
    expect(ids).not.toContain("platform:plan-eu");
    expect(ids).not.toContain("shop:worker@platform:plan-eu");
  });

  test("draws a peering line between two networks, labeled with its kind and with no arrowhead", async ({ page }) => {
    await open(page, "#/view/networking/prod");
    const peering = page.locator('path[data-edge-from="platform:vnet-eu"][data-edge-to="platform:vnet-us"]');
    await expect(peering).toHaveCount(1);
    await expect(peering).not.toHaveAttribute("marker-end", /.+/);
    await expect(page.locator(".arc-edge-label", { hasText: "peering" })).toHaveCount(1);
    expect(await page.locator("path[data-edge-from]").count()).toBe(2);
  });

  test("a peering line with a blank kind still has no arrowhead", async ({ page }) => {
    await page.route("**/workspace.bundle.json", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/("kind":\s*)"peering"/g, '$1""') });
    });
    await open(page, "#/view/networking/prod");
    const peering = page.locator('path[data-edge-from="platform:vnet-eu"][data-edge-to="platform:vnet-us"]');
    await expect(peering).toHaveCount(1);
    await expect(page.locator(".arc-edge-label", { hasText: "peering" })).toHaveCount(0);
    await expect(peering).not.toHaveAttribute("marker-end", /.+/);
  });

  test("the Infrastructure View draws a node pool with nothing on it, headed by its size, OS and scaling", async ({ page }) => {
    await open(page, "#/view/infrastructure/prod");
    await expect(node(page, "platform:pool").getByTestId("sublabel")).toHaveText("Standard_D4s_v5 · linux · 2–6");
    await expect(node(page, "platform:pool").getByTestId("kind")).toHaveText("node-pool");
  });

  test("selecting a subnet opens the Deployment Target panel with its address", async ({ page }) => {
    await open(page, "#/view/networking/prod");
    await node(page, "platform:snet-app").click({ position: { x: 12, y: 12 } });
    const panel = page.getByRole("complementary", { name: "Panel" });
    await expect(panel.getByRole("heading", { name: "App subnet" })).toBeVisible();
    await expect(panel.getByRole("definition").filter({ hasText: "10.0.1.0/24" })).toBeVisible();
    await expect(panel.getByRole("tablist", { name: "Element" })).toHaveCount(0);
  });
});

test("a collapsed Target's card writes in the theme's ink, as a Component's does", async ({ page }) => {
  await open(page, "#/view/infrastructure/prod");
  const card = page.locator(".arc-card.arc-target:not(.arc-container)").first();
  await expect(card).toBeVisible();
  const ink = await page.evaluate(() => getComputedStyle(document.documentElement).color);
  await expect(card.getByTestId("name")).toHaveCSS("color", ink);
});
