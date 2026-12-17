// The demo sites' Worker: /mcp is the Hosted MCP Endpoint over the site's own files, and /chat the Assistant where the
// Worker has a model; everything else is a static asset.
import { createWorkersAI } from "workers-ai-provider";
import { createChatEndpoint } from "../src/chat/hosted.ts";
import { createMcpEndpoint } from "../src/mcp/hosted.ts";

interface Env {
  ASSETS: { fetch: typeof fetch };
  /** Workers AI. Only big-bank's production and staging have it, so only they have the Assistant. */
  AI?: { run(model: string, inputs: unknown, options?: unknown): Promise<unknown> };
  /** Limits the questions of one visitor. The Assistant is off without it: a public chat with no limit is one more bill. */
  CHAT_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/** The Workers AI model that answers. GLM-4.7-Flash and gpt-oss-120b also call the tools, but leave out or garble the ids that Place links need. */
const MODEL = { id: "@cf/google/gemma-4-26b-a4b-it", name: "Gemma 4 26B" };
/** The AI Gateway that logs the calls and holds the daily spend limit. */
const GATEWAY = "archidocs-demo";

/** What the limit counts as one visitor: an IPv4 address, or an IPv6 /64, since one connection can send from any address in its /64. */
function visitor(address: string): string {
  if (!address.includes(":")) return address;
  const [head = "", tail] = address.split("::");
  const start = head.split(":");
  const end = tail?.split(":") ?? [];
  return [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end].slice(0, 4).join(":");
}

const endpoints = new Map<string, ReturnType<typeof createMcpEndpoint>>();
const chats = new Map<string, ReturnType<typeof createChatEndpoint>>();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { origin, pathname } = new URL(request.url);
    // With no model or no limit, /chat is an asset: a 404, which the viewer reads as no Assistant.
    if (pathname === "/chat" && env.AI && env.CHAT_LIMIT) {
      // A browser sends a cross-site POST without asking first, so another site's page could spend the budget from its visitors' addresses.
      if (request.method === "POST" && (request.headers.get("origin") ?? origin) !== origin) {
        return Response.json({ error: "Ask from the demo's own page." }, { status: 403 });
      }
      // The limit counts per Cloudflare location, and only the question: the viewer's probe is a GET.
      if (request.method === "POST" && !(await env.CHAT_LIMIT.limit({ key: visitor(request.headers.get("cf-connecting-ip") ?? "unknown") })).success) {
        return Response.json({ error: "You've asked a lot of questions. Wait a minute and ask again." }, { status: 429, headers: { "retry-after": "60" } });
      }
      let chat = chats.get(origin);
      if (!chat) {
        chat = createChatEndpoint({
          url: `${origin}/`,
          fetch: (input, init) => env.ASSETS.fetch(new Request(input, init)),
          model: createWorkersAI({ binding: env.AI, gateway: { id: GATEWAY } })(MODEL.id),
          access: "public",
          names: { provider: "Cloudflare", model: MODEL.name },
        });
        chats.set(origin, chat);
      }
      return chat(request);
    }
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
