import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { createMcpEndpoint } from "./hosted.ts";
import { createServer, type ServerOptions } from "./server.ts";

export interface ServeHttpOptions extends ServerOptions {
  /** A loopback name: `127.0.0.1` (the default), `localhost` or `::1`. Anything else is refused unless `public` is set. */
  host?: string;
  /**
   * Serve a URL Bundle's site as the Hosted MCP Endpoint: read tools only, no Host
   * or Origin checks, and any `host`. It has no auth, so the site must be reachable
   * by everyone who can reach this server (ADR 0008). Refused for a file-path Bundle or a checkout.
   */
  public?: boolean;
  /** The port to listen on; 0 picks a free one. */
  port?: number;
  /** Write tools are off over HTTP unless this is true. */
  allowWrites?: boolean;
}

export interface HttpServer {
  /** The MCP endpoint, e.g. `http://127.0.0.1:3737/mcp`. */
  url: string;
  close(): Promise<void>;
}

/** The hosts the HTTP server will bind to. It has no auth, so it never listens beyond this machine. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

export const DEFAULT_PORT = 3737;

/**
 * Serves the MCP server over Streamable HTTP at `/mcp`, bound to localhost.
 * Each request gets a fresh, stateless server instance over the one shared
 * Source. Requests whose Host or Origin header isn't localhost are refused,
 * so a web page can't reach the server through DNS rebinding. Write tools
 * are off unless `allowWrites` is set.
 */
export async function serveHttp({ host = "127.0.0.1", port = DEFAULT_PORT, allowWrites = false, public: hosted = false, ...options }: ServeHttpOptions): Promise<HttpServer> {
  const { source } = options;
  const siteUrl = source.kind === "bundle" && /^https?:\/\//i.test(source.location) ? source.location : undefined;
  if (hosted && siteUrl === undefined) {
    const what = source.kind === "checkout" ? "a checkout" : "a file-path Bundle";
    throw new Error(`--public needs a URL --bundle: ${what} is only served on this machine, and a public server would show it to everyone who can reach it.`);
  }
  if (!hosted && !LOOPBACK.has(host)) {
    const hint = siteUrl === undefined ? "" : " Add --public if the site is reachable by everyone who can reach this server.";
    throw new Error(`The HTTP server only binds to localhost (127.0.0.1, localhost or ::1), not "${host}": it has no authentication.${hint}`);
  }
  const handler = createMcpHandler(() => createServer({ ...options, allowWrites }));
  // shortcut: the endpoint serves the site's latest Bundle (workspace.bundle.json), whatever Bundle file `--bundle` named; upgrade if createMcpEndpoint takes a bundle path.
  const endpoint = hosted ? createMcpEndpoint({ url: new URL(/\.json$/.test(new URL(siteUrl!).pathname) ? "./" : "", siteUrl).href }) : undefined;
  const allowedHosts = localhostAllowedHostnames();
  const allowedOrigins = localhostAllowedOrigins();

  const server = createHttpServer((req, res) => {
    void (async () => {
      const abort = new AbortController();
      res.on("close", () => abort.abort());
      const request = toRequest(req, boundOrigin, abort.signal);
      const response =
        (endpoint ? undefined : (hostHeaderValidationResponse(request, allowedHosts) ?? originValidationResponse(request, allowedOrigins))) ??
        (new URL(request.url).pathname !== "/mcp" ? new Response("Not found", { status: 404 }) : endpoint ? await endpoint(request) : await handler.fetch(request));
      await send(response, res);
    })().catch((error: unknown) => {
      options.log?.(`mcp http error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const bound = (server.address() as AddressInfo).port;
  const boundOrigin = `http://${host.includes(":") ? `[${host}]` : host}:${bound}`;

  return {
    url: `${boundOrigin}/mcp`,
    async close() {
      await handler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** The URL is built on the bound address, never on the client's Host header. */
function toRequest(req: IncomingMessage, boundOrigin: string, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v);
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(new URL(req.url ?? "/", boundOrigin), {
    method: req.method,
    headers,
    signal,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: "half" } : {}),
  } as RequestInit);
}

async function send(response: Response, res: ServerResponse): Promise<void> {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) {
    res.end();
    return;
  }
  for await (const chunk of response.body) {
    if (res.destroyed) break;
    res.write(chunk);
  }
  res.end();
}
