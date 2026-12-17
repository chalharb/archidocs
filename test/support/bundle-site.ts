import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { onTestFinished } from "vitest";
import { INDEX_PATH, LATEST_BUNDLE_PATH, pastBundlePath, serializeBundle, serializeIndex } from "../../src/revisions/index.ts";
import { validWorkspace } from "./fixtures.ts";
import { loadWorkspace, type Files } from "./workspace.ts";

/** Builds the Bundle for a fixture Workspace, as `archidocs build --bundle-only` writes it. */
export async function bundleText(files: Files, commit: string): Promise<string> {
  const { bundle } = await loadWorkspace(files);
  return serializeBundle({ ...bundle, commit, builtAt: "2026-11-22T00:00:00Z" });
}

export interface SiteOptions {
  /** Validator headers the host sends: an ETag, a Last-Modified date, or neither. */
  validators?: "etag" | "last-modified" | "none";
  /** Other files the site serves, by path below the site root, such as `bundles/index.json`. */
  files?: Record<string, string>;
  /** Behind a login, as Access or deployment protection put a site: every file redirects to an HTML sign-in page. */
  gated?: boolean;
}

/**
 * A published site serving `workspace.bundle.json` and `files` on localhost,
 * as a Pages host would: it answers conditional requests for any file with
 * 304 when nothing changed. `publish` swaps in a new Bundle; `requests`
 * records every request's headers.
 */
export async function serveBundleSite(initial: string, { validators = "etag", files = {}, gated = false }: SiteOptions = {}) {
  const served = new Map<string, { body: string; version: number }>(Object.entries(files).map(([path, body]) => [path, { body, version: 1 }]));
  served.set(LATEST_BUNDLE_PATH, { body: initial, version: 1 });
  let up = true;
  const requests: { path: string; headers: IncomingHttpHeaders; status: number }[] = [];
  const etag = (version: number) => `"v${version}"`;
  const lastModified = (version: number) => new Date(Date.UTC(2026, 10, 22, 0, version)).toUTCString();

  const server = createServer((req, res) => {
    const record = (status: number) => requests.push({ path: req.url ?? "", headers: req.headers, status });
    if (!up) {
      record(503);
      res.writeHead(503).end();
      return;
    }
    if (gated) {
      record(req.url === "/login" ? 200 : 302);
      if (req.url === "/login") res.writeHead(200, { "content-type": "text/html" }).end("<html>Sign in</html>");
      else res.writeHead(302, { location: "/login" }).end();
      return;
    }
    const file = req.url?.startsWith("/site/") ? served.get(req.url.slice("/site/".length)) : undefined;
    if (!file) {
      record(404);
      res.writeHead(404).end();
      return;
    }
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (validators === "etag") headers.etag = etag(file.version);
    if (validators === "last-modified") headers["last-modified"] = lastModified(file.version);
    const fresh =
      (validators === "etag" && req.headers["if-none-match"] === etag(file.version)) ||
      (validators === "last-modified" && req.headers["if-modified-since"] === lastModified(file.version));
    if (fresh) {
      record(304);
      res.writeHead(304, headers).end();
      return;
    }
    record(200);
    res.writeHead(200, headers).end(file.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const { port } = server.address() as AddressInfo;

  return {
    /** The site root; the Bundle is at `workspace.bundle.json` beneath it. */
    url: `http://127.0.0.1:${port}/site/`,
    requests,
    /** Swaps in a new Bundle, or another file's new text, with new validators. */
    publish(next: string, path: string = LATEST_BUNDLE_PATH) {
      const file = served.get(path);
      served.set(path, { body: next, version: (file?.version ?? 0) + 1 });
    },
    setUp(value: boolean) {
      up = value;
    },
  };
}

export const [SHA_A, SHA_B] = ["a".repeat(40), "b".repeat(40)] as const;

/** A site with two Revisions: SHA_A, tagged v1, where shop:web is "Web", and SHA_B, the latest, where it is "Web shop". */
export async function twoRevisions() {
  const revision = (sha: string, date: string, tags: string[]) => ({
    sha,
    date,
    subject: `Revision ${sha[0]}`,
    author: "Ana Author",
    tags,
    counts: { added: 0, removed: 0, changed: 1 },
    changedIds: ["shop:web"],
    bundle: true,
  });
  const latest = await bundleText({ ...validWorkspace, "shop/services.yaml": validWorkspace["shop/services.yaml"]!.replace("name: Web", "name: Web shop") }, SHA_B);
  return serveBundleSite(latest, {
    files: {
      [pastBundlePath(SHA_A)]: await bundleText(validWorkspace, SHA_A),
      [INDEX_PATH]: serializeIndex({ schemaVersion: 1, revisions: [revision(SHA_B, "2026-02-10T12:00:00Z", []), revision(SHA_A, "2026-01-10T12:00:00Z", ["v1"])] }),
    },
  });
}
