# The Hosted MCP Endpoint has the Published Site's access, and ships as a platform-agnostic fetch handler

Teams want one shared MCP URL for a Published Site, some public and some private. A Published Site already serves every Workspace Bundle it holds as a static file. A token on `/mcp` alone would protect nothing, because the same Model can be downloaded next to it. So the Hosted MCP Endpoint has no auth of its own. Anyone who can reach the site can reach the endpoint. A team that wants the Workspace private gates the whole site at its host (Cloudflare Access, Vercel deployment protection, a proxy), and that one gate covers the viewer, the Bundles and `/mcp`. Rate limiting is the host's job for the same reason.

**Platform-agnostic.** Archidocs never targets a deployment platform. The endpoint ships as one web-standard handler, `(Request) => Promise<Response>`, with no `node:*` imports on its import graph. It is built once from the site's public URL. It answers every Revision the site holds, with read tools only: write tools and `check` are not registered. It ignores the request path: the host's wrapper mounts it, conventionally at `/mcp`, and adds any auth, CORS or limits the team wants. Per-host setups are docs snippets, not adapters. The handler makes no Host or Origin checks, because those exist to stop DNS rebinding against a loopback server and would refuse every legitimate public caller.

**The handler reads Bundles from inside the gate.** It is built once, so it can't forward a caller's credentials. A gate in front of the site therefore refuses the handler's own Bundle fetches. The handler takes a `fetch` for reading the site's files. Leaving it out uses the global `fetch`, which works only for an ungated site. A gated site's wrapper must pass one that reads from behind the gate, such as a Worker's assets binding, a bypass token, or a filesystem read. The site's public URL is the only location a response ever names. The `fetch` may read from elsewhere, but callers never see where.

**`mcp --http` stays loopback by default.** A server bound beyond loopback reads its Bundles with its own network identity. Callers on that network then reach a Model the site may not serve them, such as an intranet site, a VPN-only host, or a file on disk. Binding beyond loopback therefore needs both a URL `--bundle` source and an explicit `--public` flag, which says the site is reachable by everyone who can reach the server. A file-path Bundle and a checkout always bind loopback only.

## Consequences

The endpoint is shared and long-lived, so its memory must not grow with use. Past Bundles are held in a bounded cache, not kept for the life of the process. Each request's server is torn down by the handler itself, not left to the caller's request signal.

## Considered Options

- **A token or `authorize` hook on the endpoint.** Rejected: the token protects nothing while the Bundles stay public, and anyone can wrap a fetch handler in two lines without a hook.
- **A first-party Cloudflare Workers target.** Rejected: it ties archidocs to one host. The demos run on Workers as one wrapper among several.
- **Letting any Bundle source bind beyond loopback.** Rejected after interrogation: it serves file-path Bundles and sites the callers can't reach.
