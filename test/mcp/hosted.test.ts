import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it, onTestFinished } from "vitest";
import worker from "../../examples/mcp-worker.ts";
import { createMcpEndpoint } from "../../src/mcp/hosted.ts";
import { INDEX_PATH, pastBundlePath, serializeIndex } from "../../src/revisions/index.ts";
import { bundleText, serveBundleSite } from "../support/bundle-site.ts";
import { validWorkspace } from "../support/fixtures.ts";
import { tools } from "../support/mcp.ts";

const [SHA_A, SHA_B] = ["a".repeat(40), "b".repeat(40)];
const PUBLIC = "https://arch.example.com/";

/** A `fetch` that reads `from`'s files from `to`, as an assets binding or an internal origin would. */
const readingFrom = (from: string, to: string) => (input: RequestInfo | URL, init?: RequestInit) => fetch(String(input).replace(from, to), init);

/** A site with two Revisions: SHA_A, tagged v1, where shop:web is "Web", and SHA_B, the latest, where it is "Web shop". */
async function twoRevisions() {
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

/** An MCP client whose transport calls `handler` directly with a plain `Request`, as a platform hands one over: its signal never aborts. */
async function connectHandler(handler: (request: Request) => Promise<Response>, url = "https://arch.example.com/mcp") {
  const client = new Client({ name: "archidocs-test", version: "0.0.0" });
  const fetch = (url: string | URL, init?: RequestInit) => handler(new Request(url, { ...init, signal: null }));
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { fetch }));
  onTestFinished(() => client.close());
  return { client, ...tools(client) };
}

describe("the Hosted MCP Endpoint", () => {
  it("lists the read tools only", async () => {
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const { client, call } = await connectHandler(createMcpEndpoint({ url: site.url }));
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_element", "find_paths", "get_impact", "list_history", "get_guide"]));
    expect(names).not.toContain("check");
    expect(names).not.toContain("upsert_element");
    expect((await call("get_element", { id: "shop:web" })).structuredContent).toMatchObject({ element: { name: "Web" } });
  });

  it("answers any path, Host and Origin, and sends no CORS headers", async () => {
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const endpoint = createMcpEndpoint({ url: site.url });
    const response = await endpoint(
      new Request("https://anywhere.example/some/path", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", origin: "https://other.example" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("get_element");
    expect([...response.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);
  });

  it("answers every Revision the site holds", async () => {
    const site = await twoRevisions();
    const { call } = await connectHandler(createMcpEndpoint({ url: site.url }));
    expect((await call("get_element", { id: "shop:web" })).structuredContent).toMatchObject({ element: { name: "Web shop" } });
    expect((await call("get_element", { id: "shop:web", at: "v1" })).structuredContent).toMatchObject({ element: { name: "Web" } });
    expect((await call("get_changes", { from: "v1" })).structuredContent).toMatchObject({ from: { commit: SHA_A }, to: { commit: SHA_B }, total: 1 });
    expect((await call("list_history")).structuredContent).toMatchObject({ revisions: [{ sha: SHA_B }, { sha: SHA_A }] });
  });

  it("reads the site only through the fetch it is given", async () => {
    const text = await bundleText(validWorkspace, SHA_A);
    const asked: string[] = [];
    const fetch = async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return String(input).endsWith("/workspace.bundle.json") ? new Response(text, { headers: { "content-type": "application/json" } }) : new Response(null, { status: 404 });
    };
    const { call } = await connectHandler(createMcpEndpoint({ url: PUBLIC, fetch }));
    expect((await call("get_workspace_info")).structuredContent).toMatchObject({ commit: SHA_A, source: { kind: "bundle", location: `${PUBLIC}workspace.bundle.json` } });
    expect(asked).toEqual([`${PUBLIC}workspace.bundle.json`]);
  });

  it("reads a gated site only through the fetch it is given", async () => {
    const text = await bundleText(validWorkspace, SHA_A);
    const gated = await serveBundleSite(text, { gated: true });
    const inside = await serveBundleSite(text);
    const outside = await connectHandler(createMcpEndpoint({ url: gated.url }));
    expect((await outside.call("get_workspace_info")).structuredContent).toMatchObject({ code: "source_unavailable", message: expect.stringContaining("the site may be gated or redirected") });
    const { call } = await connectHandler(createMcpEndpoint({ url: gated.url, fetch: readingFrom(gated.url, inside.url) }));
    expect((await call("get_workspace_info")).structuredContent).toMatchObject({ commit: SHA_A, source: { location: `${gated.url}workspace.bundle.json` } });
  });

  it("names only the public URL, wherever the fetch reads from", async () => {
    const site = await twoRevisions();
    const { call, text } = await connectHandler(createMcpEndpoint({ url: PUBLIC, fetch: readingFrom(PUBLIC, site.url) }));
    site.setUp(false);
    const answers = [await call("get_workspace_info")];
    site.setUp(true);
    answers.push(await call("get_workspace_info"), await call("get_element", { id: "shop:web", at: "v1" }), await call("list_history"));
    expect(answers[0]!.structuredContent).toMatchObject({ code: "source_unavailable", message: expect.stringContaining(PUBLIC) });
    expect(answers[1]!.structuredContent).toMatchObject({ source: { location: `${PUBLIC}workspace.bundle.json` } });
    const said = answers.map((a) => `${text(a)}\n${JSON.stringify(a.structuredContent)}`).join("\n");
    expect(said).not.toContain(new URL(site.url).host);
  });

  it("names only the public URL when the fetch it is given redirects or fails", async () => {
    const gated = await serveBundleSite("", { gated: true });
    const internal = "http://10.0.0.5:8080/";
    const failing = () => Promise.reject(new Error(`connect ECONNREFUSED ${internal}`));
    for (const fetch of [readingFrom(PUBLIC, gated.url), failing]) {
      const { call } = await connectHandler(createMcpEndpoint({ url: PUBLIC, fetch }));
      const answer = JSON.stringify((await call("get_workspace_info")).structuredContent);
      expect(answer).toContain(`${PUBLIC}workspace.bundle.json`);
      expect(answer).not.toContain(new URL(gated.url).host);
      expect(answer).not.toContain(internal);
    }
  });

  it("tears down each request's server once the response is done, though the Request never aborts", async () => {
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as () => void;
    const heapMb = () => (gc(), process.memoryUsage().heapUsed / 2 ** 20);
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const { client } = await connectHandler(createMcpEndpoint({ url: site.url }));
    await client.listTools();
    const before = heapMb();
    for (let i = 0; i < 300; i++) await client.listTools();
    // A retained server is about 0.4 MB, so 300 of them would add over 100 MB.
    expect(heapMb() - before).toBeLessThan(30);
  });
});

describe("the demo sites' Worker", () => {
  it("names each request's own origin, though one isolate serves several", async () => {
    const site = await serveBundleSite(await bundleText(validWorkspace, SHA_A));
    const env = { ASSETS: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(new URL(new URL(new Request(input, init).url).pathname.slice(1), site.url), init) } };
    for (const origin of ["https://demo.example.com", "https://demo.preview.workers.dev"]) {
      const { call } = await connectHandler((request) => worker.fetch(request, env), `${origin}/mcp`);
      expect((await call("get_workspace_info")).structuredContent).toMatchObject({ source: { location: `${origin}/workspace.bundle.json` } });
    }
  });
});
