import type { UIMessageChunk } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createChatEndpoint, type ChatEndpointOptions } from "../../src/chat/hosted.ts";
import { bundleText, serveBundleSite, SHA_A, SHA_B, twoRevisions } from "../support/bundle-site.ts";
import { validWorkspace } from "../support/fixtures.ts";

const PUBLIC = "https://arch.example.com/";

type StepStream = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type StepPart = StepStream["stream"] extends ReadableStream<infer Part> ? Part : never;

const step = (unified: "stop" | "tool-calls", ...parts: StepPart[]): StepStream => ({
  stream: convertArrayToReadableStream<StepPart>([
    ...parts,
    {
      type: "finish",
      finishReason: { unified, raw: undefined },
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } },
    },
  ]),
});
const calls = (toolName: string, input: object) => step("tool-calls", { type: "tool-call", toolCallId: "call-1", toolName, input: JSON.stringify(input) });
const says = (text: string) => step("stop", { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: text }, { type: "text-end", id: "t" });

const question = { id: "q1", role: "user", parts: [{ type: "text", text: "What is shop:web?" }] };
const post = (body: unknown) => new Request("https://arch.example.com/chat", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

/** The UI message stream's chunks, as `useChat` reads them. */
async function chunks(response: Response): Promise<UIMessageChunk[]> {
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const data = (await response.text()).split("\n\n").filter((event) => event.startsWith("data: {"));
  return data.map((event) => JSON.parse(event.slice("data: ".length)) as UIMessageChunk);
}
const toolOutput = (all: UIMessageChunk[]) => all.find((c) => c.type === "tool-output-available")?.output;

describe("the Hosted Chat Endpoint", () => {
  it("streams an answer built from a read tool's result", async () => {
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const model = new MockLanguageModelV4({ doStream: [calls("get_element", { id: "shop:web" }), says("shop:web is Web.")] });
    const answer = await chunks(await createChatEndpoint({ url: site.url, model, access: "gated" })(post({ messages: [question] })));
    expect(toolOutput(answer)).toContain("shop:web");
    expect(answer).toContainEqual(expect.objectContaining({ type: "text-delta", delta: "shop:web is Web." }));
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).toContain(JSON.stringify(toolOutput(answer)));
  });

  it("reads the Revision the request names, unless the tool call names another point", async () => {
    const site = await twoRevisions();
    const model = () => new MockLanguageModelV4({ doStream: [calls("get_element", { id: "shop:web" }), says("Done.")] });
    const named = async (body: object, doStream = model()) => toolOutput(await chunks(await createChatEndpoint({ url: site.url, model: doStream, access: "gated" })(post({ messages: [question], ...body }))));
    expect(await named({})).toContain("Web shop");
    expect(await named({ at: SHA_A })).not.toContain("Web shop");
    expect(await named({ at: "v1" })).not.toContain("Web shop");
    expect(await named({ at: SHA_A }, new MockLanguageModelV4({ doStream: [calls("get_element", { id: "shop:web", at: SHA_B }), says("Done.")] }))).toContain("Web shop");
  });

  it("answers a probe with the provider and model names, as JSON", async () => {
    const probe = async (options: Partial<ChatEndpointOptions>) => {
      const endpoint = createChatEndpoint({ url: PUBLIC, model: new MockLanguageModelV4({ provider: "anthropic.messages", modelId: "claude" }), access: "gated", ...options });
      const response = await endpoint(new Request("https://anywhere.example/some/path"));
      expect(response.headers.get("content-type")).toContain("application/json");
      return response.json();
    };
    expect(await probe({})).toEqual({ endpoint: "archidocs/chat", provider: "anthropic.messages", model: "claude" });
    expect(await probe({ model: "openai/gpt-5" })).toEqual({ endpoint: "archidocs/chat", provider: "gateway", model: "openai/gpt-5" });
    expect(await probe({ names: { provider: "Anthropic", model: "Claude" } })).toEqual({ endpoint: "archidocs/chat", provider: "Anthropic", model: "Claude" });
  });

  it("refuses to build without an access choice", () => {
    const options = { url: PUBLIC, model: new MockLanguageModelV4() };
    // @ts-expect-error: `access` is required.
    expect(() => createChatEndpoint(options)).toThrow('"gated" or "public"');
    for (const access of ["gated", "public"] as const) expect(() => createChatEndpoint({ ...options, access })).not.toThrow();
  });

  it("refuses a request it can't read, before any model call", async () => {
    const model = new MockLanguageModelV4();
    const endpoint = createChatEndpoint({ url: PUBLIC, model, access: "gated" });
    const system = { ...question, role: "system" };
    for (const body of ["not json", {}, { messages: [] }, { messages: [{ role: "user" }] }, { messages: [question], at: 7 }, { messages: [system, question] }]) {
      const response = await endpoint(post(body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    }
    expect((await endpoint(new Request("https://arch.example.com/chat", { method: "PUT" }))).status).toBe(405);
    expect(model.doStreamCalls).toEqual([]);
  });

  it("never fetches a file a message links to", async () => {
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const model = new MockLanguageModelV4({ doStream: says("Hello.") });
    const file = { type: "file", mediaType: "image/png", url: `${site.url}secret.png` };
    await chunks(await createChatEndpoint({ url: site.url, model, access: "gated" })(post({ messages: [{ ...question, parts: [...question.parts, file] }] })));
    expect(model.doStreamCalls[0]!.prompt).toEqual([expect.objectContaining({ role: "user", content: [expect.objectContaining({ type: "text" })] })]);
    expect(site.requests).toEqual([]);
  });

  it("offers the read tools only", async () => {
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const model = new MockLanguageModelV4({ doStream: says("Hello.") });
    await chunks(await createChatEndpoint({ url: site.url, model, access: "gated" })(post({ messages: [question] })));
    const names = model.doStreamCalls[0]!.tools!.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["get_element", "find_paths", "get_impact", "list_history", "get_guide"]));
    expect(names).not.toContain("check");
    expect(names.filter((name) => /^(upsert|delete|remove|rename|move|set|add|create|update)_/.test(name))).toEqual([]);
  });

  it("reads a gated site through the fetch it is given, and names only the public URL", async () => {
    const inside = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const model = new MockLanguageModelV4({ doStream: [calls("get_workspace_info", {}), says("Done.")] });
    const fetch = (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(String(input).replace(PUBLIC, inside.url), init);
    const output = toolOutput(await chunks(await createChatEndpoint({ url: PUBLIC, fetch, model, access: "gated" })(post({ messages: [question] }))));
    expect(inside.requests).toEqual([expect.objectContaining({ path: "/site/workspace.bundle.json", status: 200 })]);
    expect(output).toContain(PUBLIC);
    expect(output).not.toContain(new URL(inside.url).host);
  });

  it("carries a follow-up question's history, tool results included, and drops an unfinished tool call", async () => {
    const tool = { type: "dynamic-tool", toolName: "get_element", input: { id: "shop:web" } };
    const history = [
      question,
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "step-start" },
          { ...tool, toolCallId: "done", state: "output-available", output: "Service shop:web" },
          { ...tool, toolCallId: "stopped", state: "input-available" },
          { type: "text", text: "It is Web." },
        ],
      },
      { id: "q2", role: "user", parts: [{ type: "text", text: "Who owns it?" }] },
    ];
    const model = new MockLanguageModelV4({ doStream: says("storefront-team.") });
    await chunks(await createChatEndpoint({ url: PUBLIC, model, access: "gated" })(post({ messages: history })));
    const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
    for (const kept of ["What is shop:web?", "Service shop:web", "It is Web.", "Who owns it?"]) expect(prompt).toContain(kept);
    expect(prompt).not.toContain("stopped");
  });

  it("reports a provider failure in the stream without its details", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const model = new MockLanguageModelV4({ doStream: () => Promise.reject(new Error("bad key sk-secret")) });
    const answer = await chunks(await createChatEndpoint({ url: PUBLIC, model, access: "gated" })(post({ messages: [question] })));
    expect(answer).toContainEqual(expect.objectContaining({ type: "error" }));
    expect(JSON.stringify(answer)).not.toContain("sk-secret");
  });
});
