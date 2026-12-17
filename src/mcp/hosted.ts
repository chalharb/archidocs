import { createMcpHandler } from "@modelcontextprotocol/server";
import { fetchReader } from "../revisions/index.ts";
import { readerSource } from "./bundle-source.ts";
import { createReadServer } from "./read-server.ts";
import { whenDone } from "./when-done.ts";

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
  const source = readerSource(fetchReader(url, fetch));
  const handler = createMcpHandler(() => createReadServer({ source }));
  return async (request) => {
    // The SDK tears a server down when the request's signal aborts, and a platform's Request may never abort, so this one does once the response is done.
    const done = new AbortController();
    const finish = () => done.abort();
    try {
      return whenDone(request, await handler.fetch(new Request(request, { signal: AbortSignal.any([request.signal, done.signal]) })), finish);
    } catch (error) {
      finish();
      throw error;
    }
  };
}
