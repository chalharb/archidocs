import { collectGarbage } from "../support/gc.ts";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Every read server the endpoint built, with a spy on its close. */
const closed = vi.hoisted(() => [] as ReturnType<typeof vi.fn>[]);

vi.mock("../../src/mcp/read-server.ts", async (original) => {
  const real = await original<typeof import("../../src/mcp/read-server.ts")>();
  return {
    ...real,
    createReadServer: (options: Parameters<typeof real.createReadServer>[0]) => {
      const server = real.createReadServer(options);
      const onclose = vi.fn();
      server.server.onclose = onclose;
      closed.push(onclose);
      return server;
    },
  };
});

const { createChatEndpoint } = await import("../../src/chat/hosted.ts");

const request = (init: RequestInit = {}) =>
  new Request("https://arch.example.com/chat", { method: "POST", body: JSON.stringify({ messages: [{ id: "q1", role: "user", parts: [{ type: "text", text: "Hi" }] }] }), ...init });

/** An endpoint whose model starts an answer and never ends it, and that model call's signal. */
function unfinished() {
  const model = new MockLanguageModelV4({ doStream: { stream: new ReadableStream({ start: (controller) => controller.enqueue({ type: "text-start", id: "t" }) }) } });
  return { endpoint: createChatEndpoint({ url: "https://arch.example.com/", model, access: "gated" }), signal: () => model.doStreamCalls[0]!.abortSignal! };
}

describe("the Hosted Chat Endpoint's teardown", () => {
  beforeEach(() => void (closed.length = 0));

  it("closes the request's server once the answer is read", async () => {
    const model = new MockLanguageModelV4({ doStream: { stream: convertArrayToReadableStream([]) } });
    const response = await createChatEndpoint({ url: "https://arch.example.com/", model, access: "gated" })(request());
    expect(closed).toHaveLength(1);
    expect(closed[0]).not.toHaveBeenCalled();
    await response.text();
    await vi.waitFor(() => expect(closed[0]).toHaveBeenCalledOnce());
  });

  it("closes the server and stops the model when the client cancels the response body, though the Request never aborts", async () => {
    const { endpoint, signal } = unfinished();
    const reader = (await endpoint(request())).body!.getReader();
    await reader.read();
    await vi.waitFor(() => expect(signal().aborted).toBe(false));
    await reader.cancel("gone");
    expect(signal().aborted).toBe(true);
    await vi.waitFor(() => expect(closed[0]).toHaveBeenCalledOnce());
  });

  it("closes the server and stops the model when the Request aborts", async () => {
    const { endpoint, signal } = unfinished();
    const client = new AbortController();
    const reader = (await endpoint(request({ signal: client.signal }))).body!.getReader();
    await reader.read();
    await vi.waitFor(() => expect(signal().aborted).toBe(false));
    client.abort();
    expect(signal().aborted).toBe(true);
    await vi.waitFor(() => expect(closed[0]).toHaveBeenCalledOnce());
  });

  it("still stops the model when the Request aborts after a garbage collection", async () => {
    const { endpoint, signal } = unfinished();
    const client = new AbortController();
    const reader = (await endpoint(request({ signal: client.signal }))).body!.getReader();
    await reader.read();
    await vi.waitFor(() => expect(signal().aborted).toBe(false));
    await collectGarbage();
    client.abort();
    expect(signal().aborted).toBe(true);
    await reader.cancel();
  });
});
