import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { hash, openOption, settled } from "./support.ts";

// The sequence chart scenario: `shop:full-checkout` (46 Steps; 37 and 42 are event Steps via the Event Bus) and `shop:pay` (4 Steps).
test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.checkout}` });

const FULL = "#/view/shop:full-checkout";
const PAY = "#/view/shop:pay";

/** Opens a Dynamic View and waits until its chart is drawn. */
async function openDynamic(page: Page, place: string) {
  await page.goto(`./${place}`);
  await settled(page);
}

/** The Step controls and "Step n of m", in the plate's state strip. */
const transport = (page: Page) => page.getByRole("group", { name: "Step controls" });
const outlineRow = (page: Page, n: number) => page.getByRole("list", { name: "Steps" }).locator(`[data-step="${n}"]`);
const arrow = (page: Page, key: string) => page.locator(`[data-step-edge="${key}"]`);
const tick = (page: Page, n: number) => page.getByRole("button", { name: `Go to Step ${n}`, exact: true });
/** The Panel: the walkthrough, or the Step, Element or ADR stacked on it. */
const detail = (page: Page) => page.getByRole("complementary", { name: "Panel" });
const heading = (page: Page) => detail(page).getByRole("heading", { level: 2 });
const backButton = (page: Page) => detail(page).getByRole("button", { name: /^← Back to / });
const panelWidth = async (page: Page) => Math.round((await detail(page).boundingBox())!.width);

const zoomControl = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const scale = (page: Page) => page.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);

/** The selected Step everywhere it shows: the URL, the strip, the chart, the progress bar and the Panel. */
async function expectSelected(page: Page, n: number) {
  expect(hash(page)).toContain(`step=${n}`);
  await expect(transport(page)).toContainText(`Step ${n} of`);
  await expect(page.locator("[data-step-edge][data-selected=true]").first()).toHaveAttribute("data-step", String(n));
  await expect(tick(page, n)).toHaveAttribute("aria-current", "step");
  await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText(`Step ${n}`);
}

test.describe("the walkthrough in the Panel", () => {
  test("is open on arrival, with no fixed columns beside the chart", async ({ page }) => {
    await openDynamic(page, FULL);
    await expect(heading(page)).toHaveText("Place order (full)");
    await expect(detail(page).getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(46);
    await expect(page.getByRole("complementary", { name: "Walkthrough" })).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Step detail" })).toHaveCount(0);
    await expect(detail(page).getByRole("button", { name: /Back to/ })).toHaveCount(0);
  });

  test("Walkthrough → Step → Element → ADR and Back again, naming the level below and keeping the width", async ({ page }) => {
    await openDynamic(page, PAY);
    const width = await panelWidth(page);

    await outlineRow(page, 2).click();
    await expect(heading(page)).toHaveText("Step 2");
    await expect(heading(page)).toBeFocused();
    await expect(backButton(page)).toHaveText("← Back to walkthrough");
    expect(await panelWidth(page)).toBe(width);

    const scorer = detail(page).getByRole("button", { name: "Fraud Scorer", exact: true });
    await scorer.click();
    expect(hash(page)).toBe(`${PAY}?sel=payments:fraud-scorer&step=2`);
    await expect(heading(page)).toHaveText("Fraud Scorer");
    await expect(backButton(page)).toHaveText("← Back to Step 2");
    expect(await panelWidth(page)).toBe(width);

    await detail(page).getByRole("tab", { name: "ADRs" }).click();
    const link = detail(page).getByRole("button", { name: /Score before charging/ });
    await link.click();
    await expect(heading(page)).toHaveText("Score before charging");
    await expect(backButton(page)).toHaveText("← Back to Fraud Scorer");
    expect(await panelWidth(page)).toBe(width);

    await backButton(page).click();
    await expect(heading(page)).toHaveText("Fraud Scorer");
    await expect(link).toBeFocused();
    await backButton(page).click();
    await expect(heading(page)).toHaveText("Step 2");
    await expect(scorer).toBeFocused();
    await backButton(page).click();
    expect(hash(page)).toBe(PAY);
    await expect(heading(page)).toHaveText("Pay for an order");
    await expect(outlineRow(page, 2)).toBeFocused();
  });

  test("Escape follows the Panel's stack down to the walkthrough, then hides it", async ({ page }) => {
    await openDynamic(page, `${PAY}?step=2&sel=payments:fraud-scorer&adr=payments:0001`);
    await expect(heading(page)).toHaveText("Score before charging");
    await page.keyboard.press("Escape");
    await expect(heading(page)).toHaveText("Fraud Scorer");
    await page.keyboard.press("Escape");
    await expect(heading(page)).toHaveText("Step 2");
    await page.keyboard.press("Escape");
    await expect(heading(page)).toHaveText("Pay for an order");
    expect(hash(page)).toBe(PAY);
    await page.keyboard.press("Escape");
    await expect(detail(page)).toHaveCount(0);
    expect(hash(page)).toBe(PAY);
  });

  test("Close on the walkthrough hides it across a reload, never in the URL, and the Walkthrough plate button reopens it", async ({ page }) => {
    await openDynamic(page, PAY);
    const toggle = page.getByRole("button", { name: "Walkthrough", exact: true });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await detail(page).getByRole("button", { name: "Close Pay for an order" }).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(hash(page)).toBe(PAY);

    await page.reload();
    await settled(page);
    await expect(detail(page)).toHaveCount(0);
    // A Step still opens the Panel; Back from it leaves the hidden walkthrough hidden.
    await transport(page).getByRole("button", { name: "Next Step" }).click();
    await expect(heading(page)).toHaveText("Step 1");
    await expect(backButton(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(detail(page)).toHaveCount(0);

    await page.getByRole("button", { name: "Walkthrough", exact: true }).click();
    await expect(heading(page)).toHaveText("Pay for an order");
    await page.reload();
    await settled(page);
    await expect(heading(page)).toHaveText("Pay for an order");
  });
});

test.describe("Dynamic View screen", () => {
  test("opens from the Views tree with the transport, the outline, the chart and the summary", async ({ page }) => {
    await page.goto("./#/view/c2");
    await settled(page);
    await page.getByRole("button", { name: "Views" }).click();
    const tree = page.getByRole("dialog", { name: "Views" });
    await tree.getByRole("button", { name: "Expand Dynamic Views" }).click();
    await tree.getByRole("button", { name: "Place order (full)" }).click();
    await settled(page);

    expect(hash(page)).toBe(FULL);
    await expect(transport(page)).toContainText("46 Steps");
    await expect(page.getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(46);
    await expect(page.locator("[data-step-edge]")).toHaveCount(46);
    await expect(page.locator("[data-participant]")).toHaveCount(16);
    await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText("Place order (full)");
    await expect(detail(page)).toContainText("Every Service in a real checkout.");
    await expect(detail(page).getByRole("heading", { name: "Legend" })).toHaveCount(0);
  });

  test("the same zoom stack sits bottom-right on a Structural View, the Step graph and the sequence chart", async ({ page }) => {
    const expectStack = async () => {
      const canvas = (await page.locator(".react-flow").first().boundingBox())!;
      for (const name of ["Zoom In", "Zoom Out", "Fit View"]) {
        const box = (await zoomControl(page, name).boundingBox())!;
        expect(box.x + box.width / 2).toBeGreaterThan(canvas.x + canvas.width / 2);
        expect(box.y + box.height / 2).toBeGreaterThan(canvas.y + canvas.height / 2);
      }
    };
    await openDynamic(page, "#/view/c2");
    await expectStack();
    await openDynamic(page, PAY);
    await expectStack();
    await expect(page.getByRole("button", { name: "Fit whole chart" })).toHaveCount(0);
    await page.getByRole("button", { name: "Graph", exact: true }).click();
    await expect(page.getByRole("button", { name: "1", exact: true })).toBeVisible();
    await expectStack();
  });

  test("zoom in and fit change the sequence chart's scale", async ({ page }) => {
    await openDynamic(page, FULL);
    const fitted = await scale(page);
    await zoomControl(page, "Zoom In").click();
    await expect(async () => expect(await scale(page)).toBeGreaterThan(fitted)).toPass();
    await zoomControl(page, "Fit View").click();
    await expect(async () => expect(await scale(page)).toBeCloseTo(fitted, 2)).toPass();
  });

  test("the Key lists the message styles and Fragment frames", async ({ page }) => {
    await openDynamic(page, FULL);
    const key = page.getByRole("list", { name: "Messages" });
    if (!(await key.isVisible())) await page.getByText("Key", { exact: true }).click();
    for (const text of ["Sync call", "Async", "Return", "Event", "Two-way", "Fragment", "Busy with a sync call"]) await expect(key).toContainText(text);
    // Each style is written beside its arrow, so the arrow is decorative and nothing is read twice.
    await expect(key.getByRole("img")).toHaveCount(0);
    await page.getByRole("button", { name: "Graph", exact: true }).click();
    await expect(page.getByText("Key", { exact: true })).toBeVisible();
  });

  test("shows the shared Location plate, whose Back and Forward walk between Views", async ({ page }) => {
    await openDynamic(page, PAY);
    await expect(page.getByRole("navigation", { name: "Breadcrumbs" }).getByRole("listitem").last()).toHaveText("Pay for an order");
    for (const name of ["Back", "Forward", "Copy link"]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    // A Dynamic View can't be saved yet (#466).
    await expect(page.getByRole("button", { name: "Save as View" })).toHaveCount(0);
    await page.getByRole("button", { name: "Options", exact: true }).click();
    await expect(page.getByRole("menu", { name: "Options" }).getByRole("menuitem")).toHaveText(["Recent", "Export"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Show brokers" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Chart" })).toBeVisible();
    // The separate Dynamic View header, with its own title, is gone: the breadcrumb names the View.
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);

    await page.goto("./#/view/c2");
    await settled(page);
    await page.goto(`./${FULL}`);
    await settled(page);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await settled(page);
    expect(hash(page)).toBe("#/view/c2");
    await page.getByRole("button", { name: "Forward", exact: true }).click();
    await settled(page);
    expect(hash(page)).toBe(FULL);
  });

  test("the Step controls in the state strip step through Steps and say which Step is shown", async ({ page }) => {
    await openDynamic(page, PAY);
    const strip = transport(page);
    await expect(strip.locator("[aria-live=polite]")).toHaveText("4 Steps");
    await strip.getByRole("button", { name: "Next Step" }).click();
    await expectSelected(page, 1);
    await strip.getByRole("button", { name: "Next Step" }).click();
    await expectSelected(page, 2);
    await expect(strip.locator("[aria-live=polite]")).toHaveText("Step 2 of 4");
    await strip.getByRole("button", { name: "Previous Step" }).click();
    await expectSelected(page, 1);
    await strip.getByRole("button", { name: "Next Step" }).click();
    await strip.getByRole("button", { name: "First Step" }).click();
    await expectSelected(page, 1);
  });

  test("draws sync solid with a filled head, async solid with an open head and returns dashed", async ({ page }) => {
    await openDynamic(page, FULL);
    const style = (key: string) =>
      arrow(page, key).evaluate((g) => {
        const line = g.querySelector("path.arc-step-line")!;
        return { dash: getComputedStyle(line).strokeDasharray, head: line.getAttribute("marker-end") };
      });

    expect(await style("2")).toEqual({ dash: "none", head: "url(#arc-head-filled)" });
    expect(await style("46")).toEqual({ dash: "none", head: "url(#arc-head-open)" });
    expect((await style("4")).dash).not.toBe("none");
    expect((await style("4")).head).toBe("url(#arc-head-open)");
    expect(await style("37")).toEqual({ dash: "2px, 4px", head: "url(#arc-head-open)" });
    await expect(arrow(page, "37")).toContainText("via Event Bus · payment-events");
  });

  test("selection is shared by the outline, the chart, the progress bar and the detail", async ({ page }) => {
    await openDynamic(page, FULL);

    await outlineRow(page, 5).click();
    await expectSelected(page, 5);
    await arrow(page, "7").locator(".arc-step-hit").dispatchEvent("click");
    await expectSelected(page, 7);
    await tick(page, 12).click();
    await expectSelected(page, 12);
    await expect(detail(page)).toContainText("All in stock");
    await expect(detail(page)).toContainText("Inventory API");
  });

  test("plays a Step about every 1.4 s, fading later Steps, and stops at the end", async ({ page }) => {
    await page.clock.install();
    await openDynamic(page, PAY);
    const play = transport(page).getByRole("button", { name: "Play" });

    await play.click();
    await expectSelected(page, 1);
    await expect(arrow(page, "3")).toHaveAttribute("data-later", "true");
    await page.clock.runFor(1400);
    await expectSelected(page, 2);
    await page.clock.runFor(2800);
    await expectSelected(page, 4);
    await expect(transport(page).getByRole("button", { name: "Play" })).toBeVisible();
    await expect(page.locator("[data-step-edge][data-later=true]")).toHaveCount(0);

    await transport(page).getByRole("button", { name: "First Step" }).click();
    await expectSelected(page, 1);
    await transport(page).getByRole("button", { name: "Play" }).click();
    await page.clock.runFor(1400);
    await transport(page).getByRole("button", { name: "Pause" }).click();
    await page.clock.runFor(5000);
    await expectSelected(page, 2);
  });

  test("keys: J and ↓ step forward, K and ↑ back, Space plays and pauses, Esc clears", async ({ page }) => {
    await page.clock.install();
    await openDynamic(page, FULL);

    await page.keyboard.press("j");
    await expectSelected(page, 1);
    await page.keyboard.press("j");
    await page.keyboard.press("ArrowDown");
    await expectSelected(page, 3);
    await page.keyboard.press("k");
    await expectSelected(page, 2);
    await page.keyboard.press("ArrowUp");
    await expectSelected(page, 1);

    await page.keyboard.press(" ");
    await expect(transport(page).getByRole("button", { name: "Pause" })).toBeVisible();
    await page.clock.runFor(1400);
    await expectSelected(page, 2);
    await page.keyboard.press(" ");
    await expect(transport(page).getByRole("button", { name: "Play" })).toBeVisible();

    await page.keyboard.press("Escape");
    expect(hash(page)).toBe(FULL);
    await expect(page.locator("[data-step-edge][data-selected=true]")).toHaveCount(0);
    await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText("Place order (full)");
  });

  test("Escape that closes a plate menu leaves playback running", async ({ page }) => {
    await page.clock.install();
    await openDynamic(page, FULL);
    await transport(page).getByRole("button", { name: "Play" }).click();
    await openOption(page, "Recent");
    await expect(page.getByRole("menu", { name: "Recent" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "Recent" })).toHaveCount(0);
    await expect(transport(page).getByRole("button", { name: "Pause" })).toBeVisible();
    await page.clock.runFor(1400);
    await expectSelected(page, 2);
  });

  test("Show brokers splits each event Step into legs na and nb through the broker, sharing Step n", async ({ page }) => {
    await openDynamic(page, FULL);
    const brokers = page.getByRole("button", { name: "Show brokers" });
    await expect(brokers).toHaveAttribute("aria-pressed", "false");
    await brokers.click();
    await settled(page);

    expect(hash(page)).toBe(`${FULL}?brokers=1`);
    await expect(brokers).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-participant]")).toHaveCount(17);
    await expect(page.locator('[data-participant="platform:event-bus"]')).toHaveCount(1);
    await expect(arrow(page, "37")).toHaveCount(0);
    for (const key of ["37a", "37b", "42a", "42b"]) await expect(arrow(page, key)).toHaveCount(1);
    await expect(page.getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(46);

    await arrow(page, "37b").locator(".arc-step-hit").dispatchEvent("click");
    expect(hash(page)).toContain("step=37");
    await expect(arrow(page, "37a")).toHaveAttribute("data-selected", "true");
    await expect(arrow(page, "37b")).toHaveAttribute("data-selected", "true");
    await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText("Step 37");
  });

  test("the Step detail shows its Relationship's summary above the description", async ({ page }) => {
    await page.route("**/workspace.bundle.json", async (route) => {
      const bundle = await (await route.fetch()).json();
      const r = bundle.relationships.find((r: { from: string; to: string }) => r.from === "payments:payments-api" && r.to === "payments:fraud-scorer");
      r.summary = "Rates each payment";
      await route.fulfill({ json: bundle });
    });
    await openDynamic(page, `${PAY}?step=2`);
    const facts = detail(page).locator(".arc-facts").first();
    await expect(facts.locator("dt")).toContainText(["Id", "Summary", "Description"]);
    await expect(facts).toContainText("Rates each payment");
  });

  test("the Step detail opens the Generated Views holding its Relationship, most specific first, and the other Dynamic Views using it", async ({ page }) => {
    await openDynamic(page, `${FULL}?step=27`);
    const views = detail(page).getByRole("list", { name: "Open in" }).getByRole("button");

    await expect(views).toHaveText(["Checkout (C2)", "Payments (C2)", "C2 Landscape", "C1 Landscape"]);
    await expect(detail(page).getByRole("list", { name: "Also in" }).getByRole("button")).toHaveText(["Pay for an order"]);

    await views.filter({ hasText: "Payments (C2)" }).click();
    await settled(page);
    // Both ends show: the consumer's System is opened, and the consumer is selected.
    expect(hash(page)).toBe("#/view/c2/payments:payments?open=shop:checkout&sel=shop:checkout-api");
    await page.goBack();
    await settled(page);
    await detail(page).getByRole("button", { name: "Pay for an order" }).click();
    await settled(page);
    expect(hash(page)).toBe(PAY);
  });

  test("Sequence | Graph shows the same Steps as a numbered graph with returns folded onto their call, keeping the selection", async ({ page }) => {
    await openDynamic(page, `${PAY}?step=4`);
    await page.getByRole("group", { name: "Chart" }).getByRole("button", { name: "Graph" }).click();
    await settled(page);

    expect(hash(page)).toBe(`${PAY}?step=4&mode=graph`);
    await expect(page.locator("[data-graph-node]")).toHaveCount(3);
    await expect(page.locator("path[data-edge-from]")).toHaveCount(2);
    await expect(page.locator("[data-graph-step]")).toHaveText(["1", "4", "2", "3"]);
    await expect(page.locator('[data-graph-step="4"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-graph-step="2"]').click();
    expect(hash(page)).toContain("step=2");
    await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText("Step 2");
  });

  test("keeps the headers pinned while scrolling and never zooms below 85%", async ({ page }) => {
    await openDynamic(page, FULL);
    const chart = page.locator(".arc-seq");
    const header = page.locator('[data-header="shop:checkout-api"]');
    const top = (await chart.boundingBox())!.y;

    await chart.hover();
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 400);
    await expect(async () => expect(Math.abs((await header.boundingBox())!.y - top)).toBeLessThan(2)).toPass();
    expect(await outlineRow(page, 1).isVisible()).toBe(true);

    await page.keyboard.down("Control");
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 400);
    await page.keyboard.up("Control");
    const zoom = await page.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
    expect(zoom).toBeGreaterThanOrEqual(0.85);

    // Sample the zoom on every frame while Fit animates: the camera must not dip below the floor mid-flight either.
    const sampling = page.locator(".react-flow__viewport").evaluate(
      (el) =>
        new Promise<number>((resolve) => {
          let least = Infinity;
          const start = performance.now();
          const frame = () => {
            least = Math.min(least, new DOMMatrix(getComputedStyle(el).transform).a);
            if (performance.now() - start < 600) requestAnimationFrame(frame);
            else resolve(least);
          };
          frame();
        }),
    );
    await zoomControl(page, "Fit View").click();
    expect(await sampling).toBeGreaterThanOrEqual(0.85);
  });
  test("Export → SVG downloads the sequence chart with every participant and Step label, and offers no picks", async ({ page }) => {
    await openDynamic(page, FULL);
    const names = await page.locator(".arc-seq-name").allTextContents();
    const labels = await page.getByRole("list", { name: "Steps" }).locator(".arc-outline-label").allTextContents();
    expect(names).toHaveLength(16);
    expect(labels).toHaveLength(46);

    await openOption(page, "Export");
    const menu = page.getByRole("menu", { name: "Export" });
    await expect(menu.getByRole("menuitem")).toHaveText(["View as SVG", "View as PNG"]);
    const [download] = await Promise.all([page.waitForEvent("download"), menu.getByRole("menuitem", { name: "View as SVG" }).click()]);
    expect(download.suggestedFilename()).toBe("shop_full-checkout.svg");

    const svg = await readFile((await download.path())!, "utf8");
    const texts = await page.evaluate((doc) => [...new DOMParser().parseFromString(doc, "image/svg+xml").querySelectorAll("text")].map((t) => t.textContent), svg);
    // A name too wide for its header box is cut with "…", as the chart and `archidocs export` draw it.
    const shown = (name: string) => texts.some((t) => t === name || (t?.endsWith("…") && t.length > 1 && name.startsWith(t.slice(0, -1))));
    for (const name of names) expect(shown(name), name).toBe(true);
    for (const label of labels) expect(texts).toContain(label);
  });
});

test.describe("Fragments in a Dynamic View", () => {
  test.use({ baseURL: `http://127.0.0.1:${PORT}${SITES.fragments}` });
  const BRANCHES = "#/view/shop:pay-branches";
  const frame = (page: Page, operator: string) => page.locator(`[data-operator="${operator}"]`);

  test("draws a frame per fragment with its tag and guards, numbers Steps through them, and plays them in order", async ({ page }) => {
    await page.clock.install();
    await openDynamic(page, BRANCHES);

    await expect(page.locator("[data-fragment]")).toHaveCount(3);
    await expect(frame(page, "alt")).toContainText("[risky order]");
    await expect(frame(page, "alt")).toContainText("[else]");
    await expect(frame(page, "loop")).toContainText("[each retry]");
    await expect(frame(page, "par")).toBeVisible();
    await expect(page.locator("[data-step-edge]")).toHaveCount(6);
    // The par frame lies inside the loop frame.
    const [loop, par] = await Promise.all([frame(page, "loop").boundingBox(), frame(page, "par").boundingBox()]);
    expect(par!.x).toBeGreaterThan(loop!.x);
    expect(par!.y).toBeGreaterThan(loop!.y);
    expect(par!.x + par!.width).toBeLessThan(loop!.x + loop!.width);
    expect(par!.y + par!.height).toBeLessThan(loop!.y + loop!.height);

    await transport(page).getByRole("button", { name: "Play" }).click();
    await expectSelected(page, 1);
    await expect(transport(page)).toContainText("Step 1 of 6");
    await page.clock.runFor(1400);
    await expectSelected(page, 2);
    await expect(transport(page)).toContainText("in alt [risky order]");
    await expect(detail(page)).toContainText("In alt [risky order]");
    await expect(frame(page, "alt")).toHaveAttribute("data-active", "true");
    await expect(frame(page, "loop")).not.toHaveAttribute("data-active");
    await page.clock.runFor(2800);
    await expectSelected(page, 4);
    await expect(detail(page)).toContainText("In alt else › loop [each retry] › par (branch 1 of 2)");
    await expect(frame(page, "par")).toHaveAttribute("data-active", "true");
    await page.clock.runFor(1400);
    await expectSelected(page, 5);
    await expect(detail(page)).toContainText("par (branch 2 of 2)");
    await page.clock.runFor(1400);
    await expectSelected(page, 6);
    await expect(page.locator("[data-step-fragment]")).toHaveCount(0);
  });

  test("the outline names each Step's fragments, and the graph still draws every Step", async ({ page }) => {
    await openDynamic(page, BRANCHES);
    await expect(page.getByRole("list", { name: "Steps" }).locator('[data-step="2"]')).toContainText("alt [risky order]");
    await expect(page.getByRole("list", { name: "Steps" }).locator('[data-step="1"]')).not.toContainText("alt");
    await page.getByRole("button", { name: "Graph" }).click();
    await settled(page);
    await expect(page.locator("[data-graph-step]")).toHaveCount(6);
  });
});
