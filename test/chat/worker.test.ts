import { beforeEach, describe, expect, it } from "vitest";
import worker from "../../examples/mcp-worker.ts";
import { bundleText, serveBundleSite, SHA_A } from "../support/bundle-site.ts";
import { validWorkspace } from "../support/fixtures.ts";

// The Worker keeps an endpoint per origin, so each test has an origin of its own.
let tests = 0;
let SITE = "";
beforeEach(() => {
  SITE = `https://demo-${++tests}.example.com`;
});
const ask = { id: "q1", role: "user", parts: [{ type: "text", text: "What is shop:web?" }] };

const toolCall = { id: "call-1", type: "function", function: { name: "get_element", arguments: JSON.stringify({ id: "shop:web" }) } };
const reply = (message: object, finish: string) => ({ choices: [{ message, finish_reason: finish }] });

/** Workers AI's binding with a script for a model: its answers in order, and each call's inputs. */
function binding(...answers: object[]) {
  const calls: { model: string; inputs: { messages: { role: string; content?: string }[] }; options: unknown }[] = [];
  return { calls, run: async (model: string, inputs: never, options: unknown) => (calls.push({ model, inputs, options }), answers[calls.length - 1] ?? reply({ content: "" }, "stop")) };
}

/** A limit that lets `allowed` questions through and records each key. */
function limit(allowed = Infinity) {
  const keys: string[] = [];
  return { keys, limit: async ({ key }: { key: string }) => (keys.push(key), { success: keys.length <= allowed }) };
}

/** The Worker's assets: the demo site's files, and a 404 page for what is not one. */
async function assets() {
  const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
  return { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(String(new Request(input, init).url).replace(SITE, site.url.replace(/\/$/, "")), init) };
}

const post = (headers: HeadersInit = {}) =>
  new Request(`${SITE}/chat`, { method: "POST", headers: { "cf-connecting-ip": "203.0.113.7", ...headers }, body: JSON.stringify({ messages: [ask] }) });

describe("the demo Worker's /chat", () => {
  it("answers the probe naming Cloudflare, and a POST with an answer built from the Bundles", async () => {
    const ai = binding(reply({ content: null, tool_calls: [toolCall] }, "tool_calls"), reply({ content: "shop:web is Web." }, "stop"));
    const env = { ASSETS: await assets(), AI: ai, CHAT_LIMIT: limit() };
    const probe = await worker.fetch(new Request(`${SITE}/chat`), env);
    expect(await probe.json()).toEqual({ endpoint: "archidocs/chat", provider: "Cloudflare", model: "Gemma 4 26B" });
    expect(ai.calls).toEqual([]);

    const text = await (await worker.fetch(post(), env)).text();
    expect(text).toContain("shop:web is Web.");
    // The tool's result came from the site's own Bundle, and both calls went through the gateway.
    expect(JSON.stringify(ai.calls[1]!.inputs.messages)).toContain("Web");
    expect(ai.calls.map((call) => call.options)).toEqual(Array(2).fill(expect.objectContaining({ gateway: { id: "archidocs-demo" } })));
    expect(ai.calls[0]!.model).toBe("@cf/google/gemma-4-26b-a4b-it");
  });

  it("limits a visitor's questions by their address, with a 429 and no model call", async () => {
    const ai = binding(reply({ content: "Hello." }, "stop"));
    const gate = limit(1);
    const env = { ASSETS: await assets(), AI: ai, CHAT_LIMIT: gate };
    const allowed = await worker.fetch(post(), env);
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toContain("Hello.");
    const refused = await worker.fetch(post(), env);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(await refused.json()).toEqual({ error: expect.stringContaining("Wait a minute") });
    expect(ai.calls).toHaveLength(1);
    expect(gate.keys).toEqual(["203.0.113.7", "203.0.113.7"]);
  });

  it("counts a question, not the viewer's probe", async () => {
    const gate = limit(0);
    const env = { ASSETS: await assets(), AI: binding(), CHAT_LIMIT: gate };
    expect((await worker.fetch(new Request(`${SITE}/chat`), env)).status).toBe(200);
    expect(gate.keys).toEqual([]);
  });

  // Kitchen-sink has neither binding, and a Preview is given neither: the Assistant must not start on one alone.
  it.each([
    ["no AI binding", { AI: undefined, CHAT_LIMIT: limit() }],
    ["no rate limit binding", { AI: binding(), CHAT_LIMIT: undefined }],
    ["neither binding", {}],
  ])("answers no probe and no question with %s, and /mcp and the assets still work", async (_, bindings) => {
    const env = { ASSETS: await assets(), ...bindings };
    const probe = await worker.fetch(new Request(`${SITE}/chat`), env);
    expect(probe.status).toBe(404);
    expect((await worker.fetch(post(), env)).status).toBe(404);
    expect((await worker.fetch(new Request(`${SITE}/workspace.bundle.json`), env)).status).toBe(200);
    const mcp = await worker.fetch(
      new Request(`${SITE}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
      env,
    );
    expect(await mcp.text()).toContain("get_element");
  });
});
