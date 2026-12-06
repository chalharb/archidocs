import { describe, expect, it, vi } from "vitest";

/** The SDK handler's last request signal and the body it answers with; each test sets `body`. */
const sdk = vi.hoisted(() => ({ signal: undefined as AbortSignal | undefined, body: undefined as ReadableStream<Uint8Array> | undefined }));

vi.mock("@modelcontextprotocol/server", async (original) => ({
  ...(await original<typeof import("@modelcontextprotocol/server")>()),
  createMcpHandler: () => ({
    fetch: async (request: Request) => {
      sdk.signal = request.signal;
      return new Response(sdk.body);
    },
  }),
}));

const { createMcpEndpoint } = await import("../../src/mcp/hosted.ts");

/** A plain Request whose own signal never aborts, as a platform hands one over. */
const request = () => new Request("https://arch.example.com/mcp", { method: "POST", body: "{}" });

describe("the Hosted MCP Endpoint's teardown", () => {
  it("tears the request's server down when the client cancels the response body", async () => {
    const cancelled = vi.fn();
    sdk.body = new ReadableStream({ cancel: cancelled });
    const response = await createMcpEndpoint({ url: "https://arch.example.com/" })(request());
    expect(sdk.signal!.aborted).toBe(false);
    await response.body!.cancel("gone");
    expect(sdk.signal!.aborted).toBe(true);
    expect(cancelled).toHaveBeenCalledWith("gone");
  });

  it("tears the request's server down when the response body errors", async () => {
    sdk.body = new ReadableStream({
      pull(controller) {
        controller.error(new Error("broken"));
      },
    });
    const response = await createMcpEndpoint({ url: "https://arch.example.com/" })(request());
    await expect(response.text()).rejects.toThrow("broken");
    expect(sdk.signal!.aborted).toBe(true);
  });
});
