// The demo sites' Worker: /mcp is the Hosted MCP Endpoint over the site's own files; everything else is a static asset.
import { createMcpEndpoint } from "../src/mcp/hosted.ts";

interface Env {
  ASSETS: { fetch: typeof fetch };
}

let endpoint: ReturnType<typeof createMcpEndpoint> | undefined;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== "/mcp") return env.ASSETS.fetch(request);
    // The request's own origin names the site, so Previews, staging and production each describe themselves.
    endpoint ??= createMcpEndpoint({ url: new URL("/", request.url).href, fetch: (input, init) => env.ASSETS.fetch(new Request(input, init)) });
    return endpoint(request);
  },
};
