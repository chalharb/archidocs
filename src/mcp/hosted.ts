import { createMcpHandler } from "@modelcontextprotocol/server";
import { fetchReader } from "../revisions/index.ts";
import { readerSource } from "./bundle-source.ts";
import { createReadServer, type ReadServerOptions } from "./read-server.ts";

export interface McpEndpointOptions {
  /** The Published Site's public URL: the only location responses name. */
  url: string;
  /** Reads the site's files, such as a Worker's assets binding; the global `fetch` unless given, which works only for an ungated site. */
  fetch?: typeof globalThis.fetch;
}

/**
 * The Hosted MCP Endpoint: the read-only server over the site at `url`, as
 * stateless Streamable HTTP for every request, whatever its path. Build it
 * once and reuse it, so the site's Bundles stay cached across requests. It
 * makes no Host or Origin checks and sends no CORS headers: access is the
 * host's job (ADR 0008).
 */
export function createMcpEndpoint({ url, fetch }: McpEndpointOptions): (request: Request) => Promise<Response> {
  return readOnlyEndpoint({ source: readerSource(fetchReader(url, fetch)) });
}

/** The read-only server over `options.source` as {@link createMcpEndpoint} serves it, for `mcp --http --public`. */
export function readOnlyEndpoint(options: ReadServerOptions): (request: Request) => Promise<Response> {
  const handler = createMcpHandler(() => createReadServer(options));
  return async (request) => {
    // The SDK tears a server down when the request's signal aborts, and a platform's Request may never abort, so this one does once the response is done.
    const done = new AbortController();
    const finish = () => done.abort();
    try {
      const response = await handler.fetch(new Request(request, { signal: AbortSignal.any([request.signal, done.signal]) }));
      if (!response.body) {
        finish();
        return response;
      }
      const reader = response.body.getReader();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done: end, value } = await reader.read();
            if (end) {
              finish();
              controller.close();
            } else controller.enqueue(value);
          } catch (error) {
            finish();
            controller.error(error);
          }
        },
        cancel(reason) {
          finish();
          return reader.cancel(reason);
        },
      });
      return new Response(body, response);
    } catch (error) {
      finish();
      throw error;
    }
  };
}
