import { expect, test, type Page, type Request } from "@playwright/test";
import { PORT, SITES } from "./sites.ts";
import { exit, hash, open, present, rail, settled, startPresenting, press } from "./support.ts";

const PROBE = { endpoint: "archidocs/chat", provider: "anthropic", model: "claude-test" };

/** A UI message stream of one text answer, as the Hosted Chat Endpoint sends it. */
const answer = (text: string) =>
  [{ type: "start" }, { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: text }, { type: "text-end", id: "t" }, { type: "finish" }]
    .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
    .join("") + "data: [DONE]\n\n";

/** A provider failure: the endpoint answers 200 and puts an `error` chunk in the stream. */
const failure = [{ type: "start" }, { type: "error", errorText: "The provider is down" }]
  .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
  .join("");

const STREAM = { contentType: "text/event-stream", headers: { "x-vercel-ai-ui-message-stream": "v1" } };

type Reply = (n: number) => { status?: number; body: string; json?: boolean };

/** Stubs `chat` as an endpoint: GET answers the probe, each POST the next reply. Returns the POSTed bodies. */
async function endpoint(page: Page, reply: Reply = () => ({ body: answer("The cart is owned by **Team Shop**.") })) {
  const bodies: { messages: { role: string; parts: { type: string; text?: string }[] }[]; at?: string }[] = [];
  await page.route("**/chat", (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: PROBE });
    bodies.push(request.postDataJSON());
    const { status = 200, body } = reply(bodies.length);
    return route.fulfill({ status, body, ...STREAM });
  });
  return bodies;
}

const drawer = (page: Page) => page.getByRole("complementary", { name: "Assistant" });
const toggle = (page: Page) => rail(page).getByRole("button", { name: "Assistant" });
const question = (page: Page) => drawer(page).getByRole("textbox", { name: "Question" });

async function ask(page: Page, text: string) {
  await question(page).fill(text);
  await drawer(page).getByRole("button", { name: "Send" }).click();
}

const chatChunk = (request: Request) => /AssistantChat/.test(request.url());

test.describe("the Assistant drawer", () => {
  test("with no endpoint the viewer has no Assistant and loads no chat code", async ({ page }) => {
    const chunks: string[] = [];
    page.on("request", (r) => chatChunk(r) && chunks.push(r.url()));
    await open(page, "#/view/c2");
    await expect(toggle(page)).toHaveCount(0);
    await page.keyboard.press("a");
    await expect(drawer(page)).toHaveCount(0);
    expect(chunks).toEqual([]);
  });

  test("with `chat: false` the viewer never probes and has no Assistant, even on a past Revision", async ({ page }) => {
    await endpoint(page);
    await page.route("**/workspace.bundle.json", async (route) => {
      const bundle = await (await route.fetch()).json();
      await route.fulfill({ json: { ...bundle, viewer: { ...bundle.viewer, chat: false } } });
    });
    const probes: string[] = [];
    page.on("request", (r) => /\/chat$/.test(r.url()) && probes.push(r.url()));
    await page.goto(`http://127.0.0.1:${PORT}${SITES.history}#/view/c2?at=v1`);
    await settled(page);
    await expect(toggle(page)).toHaveCount(0);
    await page.keyboard.press("a");
    await expect(drawer(page)).toHaveCount(0);
    expect(probes).toEqual([]);
  });

  test("a static host's fallback page is not an endpoint", async ({ page }) => {
    await page.route("**/chat", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Not found</title>" }));
    await open(page, "#/view/c2");
    await expect(toggle(page)).toHaveCount(0);
  });

  test("a probe that names another endpoint is not an endpoint", async ({ page }) => {
    await page.route("**/chat", (route) => route.fulfill({ json: { endpoint: "something-else", provider: "x", model: "y" } }));
    await open(page, "#/view/c2");
    await expect(toggle(page)).toHaveCount(0);
  });

  test("the chat chunk loads only when the drawer first opens", async ({ page }) => {
    await endpoint(page);
    const chunks: string[] = [];
    page.on("request", (r) => chatChunk(r) && chunks.push(r.url()));
    await open(page, "#/view/c2");
    await expect(toggle(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
    expect(chunks).toEqual([]);
    await toggle(page).click();
    await expect(question(page)).toBeVisible();
    expect(chunks).toHaveLength(1);
  });

  test("a question streams an answer, rendered as Markdown, and the conversation is sent", async ({ page }) => {
    const bodies = await endpoint(page);
    await open(page, "#/view/c2");
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await ask(page, "Who owns the cart?");
    await expect(drawer(page).getByText("Who owns the cart?")).toBeVisible();
    await expect(drawer(page).locator("strong", { hasText: "Team Shop" })).toBeVisible();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.messages.at(-1)).toMatchObject({ role: "user", parts: [{ type: "text", text: "Who owns the cart?" }] });
    // The latest Revision: no `at`.
    expect(bodies[0]!.at).toBeUndefined();
    // A follow-up sends the whole conversation.
    await ask(page, "And the checkout?");
    await expect.poll(() => bodies.length).toBe(2);
    expect(bodies[1]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  test("a question names the Revision on screen", async ({ page }) => {
    const bodies = await endpoint(page);
    await page.goto(`http://127.0.0.1:${PORT}${SITES.history}#/view/c2?at=v1`);
    await settled(page);
    await toggle(page).click();
    await ask(page, "What is here?");
    await expect(drawer(page).locator("strong")).toBeVisible();
    expect(bodies[0]!.at).toBe("v1");
  });

  test("an id in an answer that the Bundle knows is a link to its Place, and a click keeps the drawer open", async ({ page }) => {
    await endpoint(page, () => ({ body: answer("Ask **`shop:cart`**, see shop:0001, not shop:nothing. Docs: [x](https://evil.test/x)") }));
    await page.goto(`http://127.0.0.1:${PORT}${SITES.decisions}#/view/c2`);
    await settled(page);
    await toggle(page).click();
    await ask(page, "Who owns the cart?");
    const log = drawer(page).getByRole("list", { name: "Conversation" });
    await expect(log.getByRole("link")).toHaveCount(2);
    await expect(log.getByText("shop:nothing")).toBeVisible();
    await expect(log.getByText("https://evil.test/x")).toBeVisible();
    const cart = log.getByRole("link", { name: "shop:cart" });
    expect(await cart.getAttribute("target")).toBeNull();
    await cart.click();
    expect(hash(page)).toContain("sel=shop:cart");
    await expect(drawer(page)).toBeVisible();
    await log.getByRole("link", { name: "shop:0001" }).click();
    expect(hash(page)).toContain("adr=shop:0001");
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page).getByRole("status")).toContainText("shop:cart");
  });

  test("the privacy line names the provider and is always in view", async ({ page }) => {
    await endpoint(page, () => ({ body: failure }));
    await open(page, "#/view/c2");
    await toggle(page).click();
    const line = drawer(page).getByText(/sent to anthropic/);
    await expect(line).toContainText("claude-test");
    await ask(page, "Hello?");
    await expect(drawer(page).getByRole("alert")).toBeVisible();
    await expect(line).toBeVisible();
  });

  test("a provider failure in the stream shows a message with a retry that asks again", async ({ page }) => {
    const bodies = await endpoint(page, (n) => (n === 1 ? { body: failure } : { body: answer("Back again.") }));
    await open(page, "#/view/c2");
    await toggle(page).click();
    await ask(page, "Hello?");
    const alert = drawer(page).getByRole("alert");
    await expect(alert).toContainText("The provider is down");
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(drawer(page).getByRole("list", { name: "Conversation" }).getByText("Back again.")).toBeVisible();
    await expect(drawer(page).getByRole("alert")).toHaveCount(0);
    expect(bodies).toHaveLength(2);
    // The retry sends the same question once, not twice.
    expect(bodies[1]!.messages.map((m) => m.role)).toEqual(["user"]);
  });

  test("an HTTP error shows the endpoint's message, and a network error a retry too", async ({ page }) => {
    const bodies = await endpoint(page, (n) => (n === 1 ? { status: 400, body: JSON.stringify({ error: "That question is too long." }) } : { body: answer("Fine.") }));
    await open(page, "#/view/c2");
    await toggle(page).click();
    await ask(page, "Hello?");
    await expect(drawer(page).getByRole("alert")).toContainText("That question is too long.");
    await drawer(page).getByRole("button", { name: "Retry" }).click();
    await expect(drawer(page).getByRole("list", { name: "Conversation" }).getByText("Fine.")).toBeVisible();
    expect(bodies).toHaveLength(2);

    await page.unroute("**/chat");
    await page.route("**/chat", (route) => (route.request().method() === "GET" ? route.fulfill({ json: PROBE }) : route.abort()));
    await ask(page, "Again?");
    await expect(drawer(page).getByRole("alert")).toBeVisible();
    await expect(drawer(page).getByRole("button", { name: "Retry" })).toBeVisible();
  });

  test("a streamed answer is announced once, when it is complete", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    await toggle(page).click();
    // The conversation is not itself a live region: each token would be announced.
    await expect(drawer(page).getByRole("log")).toHaveCount(0);
    expect(await drawer(page).locator("[aria-live]:not([role=status]):not([role=alert])").count()).toBe(0);
    await ask(page, "Who owns the cart?");
    await expect(drawer(page).getByRole("status")).toHaveText("The cart is owned by Team Shop.");
    await expect(drawer(page).locator("[aria-busy=true]")).toHaveCount(0);
  });

  test("the conversation and the drawer stay out of the link and the Preferences", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    const before = page.url();
    await toggle(page).click();
    await ask(page, "Who owns the cart?");
    await expect(drawer(page).locator("strong")).toBeVisible();
    expect(page.url()).toBe(before);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(/assistant|cart|drawer/i);
    expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toMatch(/assistant|cart|drawer/i);

    // The same link, opened fresh, has no drawer.
    const fresh = await page.context().newPage();
    await endpoint(fresh);
    await fresh.goto(before);
    await settled(fresh);
    await expect(drawer(fresh)).toHaveCount(0);
    await expect(toggle(fresh)).toHaveAttribute("aria-pressed", "false");
  });

  test("a reload clears the conversation and closes the drawer", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    await toggle(page).click();
    await ask(page, "Who owns the cart?");
    await expect(drawer(page).locator("strong")).toBeVisible();
    await page.reload();
    await settled(page);
    await expect(drawer(page)).toHaveCount(0);
    await toggle(page).click();
    await expect(drawer(page).getByText("Who owns the cart?")).toHaveCount(0);
  });

  test("the conversation survives a move of Place, a move to a Dynamic View and back, and closing the drawer", async ({ page }) => {
    await endpoint(page);
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/c2`);
    await settled(page);
    await toggle(page).click();
    await ask(page, "Who owns the cart?");
    await expect(drawer(page).locator("strong")).toBeVisible();

    await page.evaluate(() => (window.location.hash = "#/view/c1"));
    await settled(page);
    await expect(drawer(page).getByText("Who owns the cart?")).toBeVisible();

    await page.evaluate(() => (window.location.hash = "#/view/shop:full-checkout"));
    await expect(page.locator("main.arc-main-dynamic")).toBeVisible();
    await expect(drawer(page).getByText("Who owns the cart?")).toBeVisible();
    await expect(drawer(page)).toBeVisible();

    await page.evaluate(() => (window.location.hash = "#/view/c2"));
    await settled(page);
    await toggle(page).click();
    await expect(drawer(page)).toHaveCount(0);
    await toggle(page).click();
    await expect(drawer(page).getByText("Who owns the cart?")).toBeVisible();
    await expect(drawer(page).locator("strong")).toBeVisible();
  });

  test("opening the drawer refits the drawing into the narrower canvas, and closing refits it back", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c1");
    const inside = async () => {
      const canvas = await page.locator("[data-canvas]").evaluate((el) => el.getBoundingClientRect().toJSON() as { x: number; right: number });
      const boxes = await page.locator("[data-node]").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as { x: number; right: number }));
      return boxes.every((b) => b.x >= canvas.x - 1 && b.right <= canvas.right + 1);
    };
    const widthBefore = await page.locator("[data-canvas]").evaluate((el) => el.clientWidth);
    await toggle(page).click();
    await expect.poll(() => page.locator("[data-canvas]").evaluate((el) => el.clientWidth)).toBeLessThan(widthBefore);
    await expect.poll(inside).toBe(true);
    await toggle(page).click();
    await expect.poll(() => page.locator("[data-canvas]").evaluate((el) => el.clientWidth)).toBe(widthBefore);
    await expect.poll(inside).toBe(true);
  });

  test("the shortcut opens and closes the drawer, never while typing, and follows the Single-key switch", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    await expect(toggle(page)).toHaveAttribute("aria-keyshortcuts", "A");
    await page.keyboard.press("a");
    await expect(drawer(page)).toBeVisible();
    await expect(question(page)).toBeFocused();
    // Typing an "a" is typing.
    await page.keyboard.type("banana");
    await expect(drawer(page)).toBeVisible();
    await expect(question(page)).toHaveValue("banana");
    // Escape closes it and returns focus to the button that opens it.
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await page.keyboard.press("a");
    await expect(drawer(page)).toBeVisible();
    await drawer(page).getByRole("button", { name: "Close" }).click();
    await expect(drawer(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();

    // Find's input is typing too.
    await page.keyboard.press("/");
    await page.keyboard.type("a");
    await expect(drawer(page)).toHaveCount(0);
    await page.keyboard.press("Escape");

    await rail(page).getByRole("button", { name: "Preferences" }).click();
    await page.getByRole("switch", { name: "Single-key shortcuts" }).uncheck();
    await expect(page.getByRole("region", { name: "Keyboard shortcuts" }).getByText("Open or close the Assistant")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(toggle(page)).not.toHaveAttribute("aria-keyshortcuts");
    await page.keyboard.press("a");
    await expect(drawer(page)).toHaveCount(0);
    // The button still works.
    await toggle(page).click();
    await expect(drawer(page)).toBeVisible();
  });

  test("without an endpoint the shortcut list does not mention the Assistant", async ({ page }) => {
    await open(page, "#/view/c2");
    await rail(page).getByRole("button", { name: "Preferences" }).click();
    await expect(page.getByRole("region", { name: "Keyboard shortcuts" })).toBeVisible();
    await expect(page.getByText("Assistant")).toHaveCount(0);
  });

  test("Enter sends, Shift+Enter breaks the line, and Space in the drawer does not play a Dynamic View", async ({ page }) => {
    const bodies = await endpoint(page);
    await page.goto(`http://127.0.0.1:${PORT}${SITES.checkout}#/view/shop:pay`);
    await settled(page);
    await page.keyboard.press("a");
    await question(page).pressSequentially("one");
    await page.keyboard.press("Shift+Enter");
    await question(page).pressSequentially("two");
    await page.keyboard.press("Enter");
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]!.messages[0]!.parts[0]!.text).toBe("one\ntwo");
    await drawer(page).getByRole("button", { name: "Close" }).focus();
    await page.keyboard.press("Space");
    await expect(drawer(page)).toHaveCount(0);
    // Space pressed the button; it did not also start playback.
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  });

  test("Presentation mode hides the drawer, and Exit brings it back", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    await toggle(page).click();
    await expect(drawer(page)).toBeVisible();
    await present(page).click();
    await expect(exit(page)).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    await page.keyboard.press("a");
    await expect(drawer(page)).toHaveCount(0);
    await press(page, exit(page));
    await expect(drawer(page)).toBeVisible();
  });

  test("Presentation mode started with the drawer closed stays free of it", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    await startPresenting(page);
    await expect(drawer(page)).toHaveCount(0);
  });
});

test.describe("the Assistant drawer on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens above the tab bar, answers, and closes", async ({ page }) => {
    await endpoint(page);
    await open(page, "#/view/c2");
    await toggle(page).click();
    await expect(drawer(page)).toBeVisible();
    const box = (await drawer(page).boundingBox())!;
    const bar = (await rail(page).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(389);
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
    await ask(page, "Who owns the cart?");
    await expect(drawer(page).locator("strong")).toBeVisible();
    await drawer(page).getByRole("button", { name: "Close" }).click();
    await expect(drawer(page)).toHaveCount(0);
  });
});
