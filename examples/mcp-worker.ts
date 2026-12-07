// The demo sites' Worker: /mcp is the Hosted MCP Endpoint over the site's own files; everything else is a static asset.
import { createMcpEndpoint } from "../src/mcp/hosted.ts";

interface Env {
  ASSETS: { fetch: typeof fetch };
}

const endpoints = new Map<string, ReturnType<typeof createMcpEndpoint>>();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { origin, pathname } = new URL(request.url);
    if (pathname !== "/mcp") return env.ASSETS.fetch(request);
    // One isolate can serve the custom domain and a workers.dev Preview URL, so each origin gets its own endpoint naming it.
    let endpoint = endpoints.get(origin);
    if (!endpoint) {
      endpoint = createMcpEndpoint({ url: `${origin}/`, fetch: (input, init) => env.ASSETS.fetch(new Request(input, init)) });
      endpoints.set(origin, endpoint);
    }
    // Workers Logs keeps only the request line, so log each MCP message from the body.
    const body: unknown = await request.clone().json().catch(() => null);
    for (const msg of [body].flat() as { method?: string; params?: { name?: string; arguments?: unknown } }[]) {
      if (msg?.method) console.log({ mcp: msg.method, tool: msg.params?.name, args: msg.params?.arguments });
    }
    return endpoint(request);
  },
};
