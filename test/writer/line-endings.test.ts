import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nodeFileSystem } from "../../src/core/index.ts";
import { write, type WriteRequest } from "../../src/writer/index.ts";
import { validWorkspace } from "../support/fixtures.ts";
import { writeWorkspace, type Files } from "../support/workspace.ts";

const BOM = "\uFEFF";
const crlf = (text: string) => text.replaceAll("\n", "\r\n");

const services = `services:
  web:
    name: Web
    owner: storefront-team
  orders-db:
    name: Orders DB
`;

const rename: WriteRequest = { op: "upsert-element", project: "shop", kind: "service", id: "web", fields: { name: "Storefront" } };
const renamed = services.replace("name: Web", "name: Storefront");

async function run(files: Files, request: WriteRequest, path = "shop/services.yaml") {
  const { repoRoot, root } = await writeWorkspace({ ...validWorkspace, ...files });
  const result = await write({ fs: nodeFileSystem(), root, repoRoot }, request);
  if (!result.ok) throw new Error(result.message);
  return { result, text: await readFile(join(root, path === "" ? result.files[0]!.replace("archidocs/", "") : path), "utf8") };
}

describe("line endings and the byte order mark", () => {
  it.each([
    ["CRLF", crlf],
    ["a byte order mark", (text: string) => BOM + text],
    ["both", (text: string) => BOM + crlf(text)],
  ])("changes only the edited line of a file with %s", async (_, form) => {
    const { result, text } = await run({ "shop/services.yaml": form(services) }, rename);
    expect(text).toBe(form(renamed));
    expect(result.diff.split("\n").filter((l) => /^[-+] /.test(l))).toHaveLength(2);
  });

  it("reports an edit that changes nothing as unchanged", async () => {
    const before = BOM + crlf(services);
    const { result, text } = await run({ "shop/services.yaml": before }, { ...rename, fields: { name: "Web" } });
    expect(result.action).toBe("unchanged");
    expect(text).toBe(before);
  });

  it("writes new lines, block scalars included, with CRLF", async () => {
    const { text } = await run({ "shop/services.yaml": crlf(services) }, { ...rename, fields: { description: "One.\nTwo." } });
    expect(text).toBe(crlf(services.replace("owner: storefront-team\n", "owner: storefront-team\n    description: |-\n      One.\n      Two.\n")));
  });

  it.each([
    ["CRLF", crlf(services), crlf(renamed)],
    ["LF", services, renamed],
  ])("gives a file with mixed line endings the majority one, here %s", async (_, majority, expected) => {
    const odd = majority.includes("\r\n") ? majority.replace("\r\n", "\n") : majority.replace("\n", "\r\n");
    const { text } = await run({ "shop/services.yaml": odd }, rename);
    expect(text).toBe(expected);
  });

  const propose: WriteRequest = { op: "propose-adr", project: "shop", title: "Use queues" };

  it.each<[string, Files, WriteRequest]>([
    ["a body with CRLF", {}, { ...propose, body: "## Context\r\n\r\nSlow.\r\n" }],
    ["a body with a byte order mark", {}, { ...propose, body: `${BOM}# Use queues\n` }],
    ["a template with CRLF and a byte order mark", { "shop/adr/template.md": BOM + crlf("---\ntags: [a]\n---\n\n# {{title}}\n") }, propose],
    ["a template with a byte order mark and no front matter", { "shop/adr/template.md": `${BOM}# {{title}}\r\n\r\nWhy.\r\n` }, propose],
  ])("writes a new ADR with LF and no mark from %s", async (_, files, request) => {
    const { text } = await run(files, request, "");
    expect(text).toMatch(/^---\n/);
    expect(text).not.toMatch(/[\r\uFEFF]/);
    expect(text.match(/^# Use queues$/gm)).toHaveLength(1);
  });
});

describe("indent of a file with a byte order mark", () => {
  it("is not read from the mark", async () => {
    const before = `${BOM}services:\n  web:\n    name: Web\n`;
    const { text } = await run({ "shop/services.yaml": before }, rename);
    expect(text).toBe(before.replace("name: Web", "name: Storefront"));
  });
});
