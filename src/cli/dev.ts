import { watch, type FSWatcher } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { localhostAllowedHostnames, validateHostHeader } from "@modelcontextprotocol/server";
import { toRequest, send as sendResponse } from "../mcp/http.ts";
import { extname, join, normalize, sep } from "node:path";
import type { Issue } from "../core/index.ts";
import { formatText } from "./format.ts";
import { isWorkspaceFile, type Checkout } from "../workspace/index.ts";
import { INDEX_PATH, INDEX_VERSION, LATEST_BUNDLE_PATH, serializeBundle, serializeIndex, serializeSiteFile, SITE_FILE_PATH } from "../revisions/index.ts";

export const DEFAULT_DEV_PORT = 4321;

/** Binds where only this machine can connect; the Host check applies there, and nowhere else. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
export const isLoopback = (host: string) => LOOPBACK.has(host);

/** The path of the Hosted Chat Endpoint, where the viewer probes for it. */
const CHAT = "/chat";

/** Builds the Hosted Chat Endpoint over the site at `url`, reading its files with `fetch`. */
export type ChatEndpoint = (site: { url: string; fetch: typeof globalThis.fetch }) => (request: Request) => Promise<Response>;

/** The path the page listens on for reloads; under `__archidocs/` so it can't clash with a site file. */
const EVENTS = "/__archidocs/events";

/**
 * How long the Workspace must be quiet before it is read again, so an agent's
 * run of MCP edits, seconds apart, makes one new Bundle, not one per edit.
 */
export const QUIET_MS = 1000;
/** The longest a burst of changes holds a rebuild back, so a long agent session still shows progress. */
export const MAX_WAIT_MS = 5000;

export interface DevOptions {
  /** The Workspace to serve. Its root is watched for changes, and its name is how the viewer's exports name the Workspace, as `site.json` does in a built site. */
  checkout: Checkout;
  /** The prebuilt viewer to serve. */
  viewerDir: string;
  host?: string;
  /** 0 picks a free port. */
  port?: number;
  /** Serves the Assistant at `/chat`, over the Bundle as last loaded. Only on a loopback `host`: its answers are paid for by the user. */
  chat?: ChatEndpoint;
  /** Called after each load with the Workspace's issues; `kept` when errors kept the last good Bundle. */
  onLoad?: (result: { issues: Issue[]; kept: boolean; first: boolean }) => void;
}

export interface DevServer {
  url: string;
  /** Re-reads the Workspace now, as a file change would. */
  reload(): Promise<void>;
  close(): Promise<void>;
}

const HTML_TYPE = "text/html; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";

const TYPES: Record<string, string> = {
  ".html": HTML_TYPE,
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": JSON_TYPE,
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".png": "image/png",
};

/**
 * The page's side of dev mode: on a new Bundle, have the viewer swap it in
 * place (keeping the camera, selection and open boxes), or reload the page
 * when it can't (hash routing keeps the place); and show the Workspace's
 * errors in a banner while they last.
 */
const CLIENT = `<script>
(() => {
  window.__archidocsDev = true;
  let banner;
  const events = new EventSource(".${EVENTS}");
  events.addEventListener("reload", async () => {
    const swapped = await Promise.resolve(window.__archidocsSwap?.()).catch(() => false);
    if (!swapped) location.reload();
  });
  events.addEventListener("errors", (e) => {
    banner ??= Object.assign(document.body.appendChild(document.createElement("pre")), { id: "archidocs-dev-errors" });
    banner.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;margin:0;max-height:40vh;overflow:auto;padding:12px 14px;border-radius:8px;background:#2b0f12;color:#ffd7d9;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;box-shadow:0 6px 24px rgba(0,0,0,.35)";
    banner.textContent = "The Workspace has errors; showing the last good Bundle.\\n\\n" + JSON.parse(e.data);
  });
  events.addEventListener("ok", () => { banner?.remove(); banner = undefined; });
})();
</script>`;

/**
 * Serves the viewer with the Workspace's Bundle built in memory, and re-reads
 * the Workspace on every file change. A Workspace with errors keeps serving
 * its last good Bundle and shows the errors in the page instead.
 */
export async function serveDev({ checkout, viewerDir, host = "127.0.0.1", port = DEFAULT_DEV_PORT, chat, onLoad }: DevOptions): Promise<DevServer> {
  let bundleJson: string | undefined;
  let errors: string | undefined;
  const clients = new Set<ServerResponse>();
  const broadcast = (event: string, data = "") => {
    for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // Built again after each new Bundle: the endpoint caches the Bundle it reads.
  let endpoint: ((request: Request) => Promise<Response>) | undefined;
  let first = true;
  const rebuild = async () => {
    const { bundle, issues } = await checkout.load();
    const failed = issues.filter((i) => i.severity === "error");
    const kept = failed.length > 0 && bundleJson !== undefined;
    onLoad?.({ issues, kept, first });
    first = false;
    if (failed.length > 0) {
      errors = formatText(failed).trimEnd();
      bundleJson ??= serializeBundle(bundle);
      broadcast("errors", errors);
      return;
    }
    const next = serializeBundle(bundle);
    const hadErrors = errors !== undefined;
    errors = undefined;
    if (next !== bundleJson) {
      bundleJson = next;
      endpoint = undefined;
      broadcast("reload");
    } else if (hadErrors) broadcast("ok");
  };

  let timer: NodeJS.Timeout | undefined;
  let burstStart: number | undefined;
  let running: Promise<void> = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    burstStart ??= Date.now();
    const wait = Math.max(0, Math.min(QUIET_MS, burstStart + MAX_WAIT_MS - Date.now()));
    timer = setTimeout(() => {
      burstStart = undefined;
      running = running.then(rebuild).catch((e: unknown) => {
        errors = e instanceof Error ? e.message : String(e);
        broadcast("errors", errors);
      });
    }, wait);
  };

  // Watch before the first load: the native watcher starts asynchronously, so one
  // started last would miss an edit made just as dev comes up.
  const watcher: FSWatcher = watch(checkout.root, { recursive: true }, (_event, name) => {
    // Only a Workspace file feeds the Bundle. Some platforms give no name, so reload then.
    if (name && !isWorkspaceFile(name)) return;
    schedule();
  });

  const stopWatching = () => {
    clearTimeout(timer);
    watcher.close();
  };
  // Read for each page: the viewer can be rebuilt while dev runs, and an old page names assets that are gone.
  const index = async () => (await readFile(join(viewerDir, "index.html"), "utf8")).replace("</body>", `${CLIENT}</body>`);
  let site: string;
  try {
    await (running = rebuild());
    site = serializeSiteFile({ workspace: await checkout.name() });
  } catch (e) {
    stopWatching();
    throw e;
  }
  const noHistory = serializeIndex({ schemaVersion: INDEX_VERSION, revisions: [] });

  /** Gives the endpoint the Bundle as last loaded, in this process. */
  const readSite: typeof globalThis.fetch = async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname.slice(1);
    const text = path === LATEST_BUNDLE_PATH ? bundleJson : path === INDEX_PATH ? noHistory : undefined;
    return text === undefined ? new Response("Not found", { status: 404 }) : new Response(text, { headers: { "content-type": JSON_TYPE } });
  };

  const allowedHosts = LOOPBACK.has(host) ? localhostAllowedHostnames() : undefined;
  let baseUrl = "";
  const server = createServer((req, res) => {
    void (async () => {
      // DNS rebinding: a page on another domain pointed at 127.0.0.1 sends its own Host.
      if (allowedHosts && !validateHostHeader(req.headers.host, allowedHosts).ok) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const path = decodeURIComponent(new URL(req.url ?? "/", "http://dev").pathname);
      const send = (body: string | Buffer, type: string) => {
        res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
        res.end(body);
      };
      if (chat && path === CHAT) {
        // A web page in another origin can POST here without a preflight, and an answer costs money: only this page's own origin may ask.
        const origin = req.headers.origin;
        if (origin !== undefined && origin !== `http://${req.headers.host}`) {
          res.writeHead(403).end("Forbidden");
          return;
        }
        const abort = new AbortController();
        res.on("close", () => abort.abort());
        endpoint ??= chat({ url: baseUrl, fetch: readSite });
        await sendResponse(await endpoint(toRequest(req, baseUrl.slice(0, -1), abort.signal)), res);
        return;
      }
      if (path === EVENTS) {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(": connected\n\n");
        if (errors !== undefined) res.write(`event: errors\ndata: ${JSON.stringify(errors)}\n\n`);
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return;
      }
      if (path === "/" || path === "/index.html") return send(await index(), HTML_TYPE);
      if (path === `/${LATEST_BUNDLE_PATH}`) return send(bundleJson!, JSON_TYPE);
      if (path === `/${SITE_FILE_PATH}`) return send(site, JSON_TYPE);
      // Dev mode shows the working tree only; the viewer reads an empty index as no history.
      if (path === `/${INDEX_PATH}`) return send(noHistory, JSON_TYPE);
      const file = normalize(join(viewerDir, path));
      if (!file.startsWith(normalize(viewerDir + sep)) || !(await stat(file).catch(() => undefined))?.isFile()) {
        res.writeHead(404).end("Not found");
        return;
      }
      send(await readFile(file), TYPES[extname(file)] ?? "application/octet-stream");
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  await new Promise<void>((done, fail) => {
    server.once("error", (e) => (stopWatching(), fail(e)));
    server.listen(port, host, () => done());
  });

  const { port: bound } = server.address() as AddressInfo;
  baseUrl = `http://${host.includes(":") ? `[${host}]` : host}:${bound}/`;
  return {
    url: baseUrl,
    reload: async () => {
      await running;
      await rebuild();
    },
    close: async () => {
      stopWatching();
      for (const res of clients) res.end();
      const closed = new Promise<void>((done) => server.close(() => done()));
      // A browser holds idle keep-alive sockets open; without this, close waits on them.
      server.closeAllConnections();
      await closed;
    },
  };
}
