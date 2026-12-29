import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load, loadDetailed } from "../../src/core/load.ts";
import { nodeFileSystem } from "../../src/core/index.ts";
import type { ParsedYaml } from "../../src/core/yaml.ts";
import { serializeBundle } from "../../src/revisions/index.ts";
import { Bundle } from "../../src/schema/bundle.ts";
import { loadWorkspace, writeWorkspace, type Files } from "../support/workspace.ts";
import { relationshipWorkspace, validWorkspace } from "../support/fixtures.ts";

describe("Load of a valid Workspace", () => {
  it("builds a Bundle with qualified ids and source locations, and no issues", async () => {
    const { bundle, issues } = await loadWorkspace(validWorkspace);

    expect(issues).toEqual([]);
    expect(bundle.projects).toEqual([
      { id: "payments", name: "Payments", owner: "payments-team", folder: "archidocs/payments", source: { file: "archidocs/payments/project.yaml", line: 1 } },
      { id: "shop", name: "Shop", owner: "storefront-team", folder: "archidocs/shop", source: { file: "archidocs/shop/project.yaml", line: 1 } },
    ]);
    expect(bundle.elements.map((e) => [e.id, e.kind, e.owner, e.source])).toEqual([
      ["payments:payments-api", "service", "payments-team", { file: "archidocs/payments/model/api.yaml", line: 3 }],
      ["payments:stripe", "service", "storefront-team", { file: "archidocs/payments/model/api.yaml", line: 10 }],
      ["shop:orders-db", "service", "storefront-team", { file: "archidocs/shop/services.yaml", line: 6 }],
      ["shop:web", "service", "storefront-team", { file: "archidocs/shop/services.yaml", line: 2 }],
    ]);
  });
});

describe("Bundle stability", () => {
  it("is byte-identical when the same Workspace is built twice", async () => {
    const { repoRoot, root } = await writeWorkspace(validWorkspace);
    const header = { commit: "0123abc", builtAt: "2026-11-22T10:00:00Z" };
    const first = await load({ fs: nodeFileSystem(), root, repoRoot, ...header });
    const second = await load({ fs: nodeFileSystem(), root, repoRoot, ...header });

    expect(serializeBundle(second.bundle)).toBe(serializeBundle(first.bundle));
  });

  it("reuses an earlier Load's parses for files whose text is unchanged, and matches a fresh Load", async () => {
    const { repoRoot, root } = await writeWorkspace(validWorkspace);
    const parses = new Map<string, ParsedYaml>();
    const first = await loadDetailed({ fs: nodeFileSystem(), root, repoRoot, parses });
    await writeFile(join(root, "shop/services.yaml"), "services:\n  web:\n    name: Website\n");
    const second = await loadDetailed({ fs: nodeFileSystem(), root, repoRoot, parses });
    const fresh = await load({ fs: nodeFileSystem(), root, repoRoot });

    const parsedOf = (r: typeof first, path: string) => r.workspace.files.find((f) => f.path === path)!.parsed;
    expect(parsedOf(second, "archidocs/payments/model/api.yaml")).toBe(parsedOf(first, "archidocs/payments/model/api.yaml"));
    expect(parsedOf(second, "archidocs/shop/services.yaml")).not.toBe(parsedOf(first, "archidocs/shop/services.yaml"));
    expect(serializeBundle(second.bundle)).toBe(serializeBundle(fresh.bundle));
    expect(second.issues).toEqual(fresh.issues);
    expect(Object.isFrozen(parsedOf(first, "archidocs/payments/model/api.yaml").data)).toBe(true);
  });

  it("writes keys in the contract's fixed order", async () => {
    const { bundle } = await loadWorkspace(validWorkspace);
    const json = JSON.parse(serializeBundle(bundle));

    expect(Object.keys(json)).toEqual([
      "schemaVersion", "commit", "builtAt", "teams", "environments", "viewer", "projects", "elements", "relationships", "targets", "deployments", "views", "adrs", "tours",
    ]);
    expect(Object.keys(json.elements[0])).toEqual([
      "id", "kind", "parent", "name", "summary", "description", "owner", "tags", "links", "metadata", "type", "technology", "external", "repository", "source",
    ]);
  });
});

describe("Load of a Workspace with problems", () => {
  it("reports a YAML syntax error as an issue and still checks the other files", async () => {
    const { bundle, issues } = await loadWorkspace({
      ...validWorkspace,
      "shop/broken.yaml": "services:\n  cart: {name: Cart\n",
      "payments/more.yaml": "services:\n  refunds:\n    name: Refunds\n    owner: payment-team\n    type: queue\n",
    });

    expect(issues).toEqual([
      expect.objectContaining({ file: "archidocs/payments/more.yaml", line: 4, column: 12, rule: "unknown-team", message: 'Unknown Team "payment-team"; did you mean "payments-team"?' }),
      expect.objectContaining({ file: "archidocs/payments/more.yaml", line: 5, column: 11, rule: "invalid-value", message: 'Invalid value for "type": expected one of "app"|"web"|"mobile"|"datastore"|"cache"|"storage"|"search"|"broker"' }),
      expect.objectContaining({ file: "archidocs/shop/broken.yaml", rule: "yaml-syntax", severity: "error" }),
    ]);
    expect(bundle.elements.map((e) => e.id)).toContain("shop:web");
  });

  it("still registers the id of an Element that fails the schema, so only the root cause is reported", async () => {
    const { issues } = await loadWorkspace({
      ...validWorkspace,
      "shop/more.yaml": "services:\n  web:\n    nme: Web again\n",
    });

    expect(issues.map((i) => [i.file, i.line, i.rule])).toEqual([
      ["archidocs/shop/more.yaml", 2, "missing-field"],
      ["archidocs/shop/more.yaml", 3, "unknown-field"],
      ["archidocs/shop/services.yaml", 2, "duplicate-id"],
    ]);
  });

  it("reports an issue involving two places once, at the later path, naming the other", async () => {
    const { issues } = await loadWorkspace({
      ...validWorkspace,
      "shop/z-more.yaml": "services:\n  web:\n    name: Web again\n",
    });

    expect(issues).toEqual([
      { file: "archidocs/shop/z-more.yaml", line: 2, column: 3, rule: "duplicate-id", severity: "error", message: 'Id "web" is already declared in Project "shop"', duplicateOf: { file: "archidocs/shop/services.yaml", line: 2 } },
    ]);
  });
});

describe("All-digit ids", () => {
  it("keep their exact text, and issues point at their own lines", async () => {
    const { bundle, issues } = await loadWorkspace({
      ...validWorkspace,
      "shop/digits.yaml": "services:\n  2024:\n    name: A\n  0123:\n    nme: B\n",
    });

    expect(bundle.elements.map((e) => e.id)).toEqual(expect.arrayContaining(["shop:2024", "shop:0123"]));
    expect(issues.map((i) => [i.file, i.line, i.rule])).toEqual([
      ["archidocs/shop/digits.yaml", 4, "missing-field"],
      ["archidocs/shop/digits.yaml", 5, "unknown-field"],
    ]);
  });
});

describe("URL fields", () => {
  const issuesOf = async (files: Record<string, string>) => (await loadWorkspace({ ...validWorkspace, ...files })).issues.map((i) => [i.file, i.line, i.rule, i.message]);

  it("accept only http and https, so javascript:, data: and mailto: are errors", async () => {
    expect(
      await issuesOf({
        "shop/more.yaml": [
          "services:",
          "  docs:",
          "    name: Docs",
          "    repository: mailto:dev@example.com",
          "    links:",
          "      - { label: Runbook, url: 'javascript:alert(1)' }",
          "deployments:",
          "  - { service: web, environment: staging, target: shop-edge, url: 'data:text/html,hi' }",
          "",
        ].join("\n"),
      }),
    ).toEqual([
      ["archidocs/shop/more.yaml", 4, "invalid-value", 'Invalid value for "repository": must be an http or https URL'],
      ["archidocs/shop/more.yaml", 6, "invalid-value", 'Invalid value for "links.0.url": must be an http or https URL'],
      ["archidocs/shop/more.yaml", 8, "invalid-value", 'Invalid value for "url": must be an http or https URL'],
      ["archidocs/shop/more.yaml", 8, "unknown-target", 'Unknown Deployment Target "shop-edge" in Project "shop"'],
    ]);
  });

  it("still accept an https URL", async () => {
    expect(await issuesOf({ "shop/more.yaml": "services:\n  docs:\n    name: Docs\n    repository: https://github.com/acme/docs\n    links:\n      - { label: Runbook, url: https://wiki.example.com/runbook }\n" })).toEqual([]);
  });
});

describe("an Element's summary", () => {
  it("is carried in the Bundle, and null when absent", async () => {
    const { bundle, issues } = await loadWorkspace({ ...validWorkspace, "shop/more.yaml": "services:\n  docs:\n    name: Docs\n    summary: Serves the developer docs\n" });

    expect(issues).toEqual([]);
    expect(bundle.elements.find((e) => e.id === "shop:docs")?.summary).toBe("Serves the developer docs");
    expect(bundle.elements.find((e) => e.id === "shop:web")?.summary).toBeNull();
  });

  it("is an error when it has a line break", async () => {
    const { issues } = await loadWorkspace({ ...validWorkspace, "shop/more.yaml": "services:\n  docs:\n    name: Docs\n    summary: |\n      Two\n      lines\n" });

    expect(issues.map((i) => [i.file, i.line, i.rule, i.message])).toEqual([["archidocs/shop/more.yaml", 4, "invalid-value", 'Invalid value for "summary": must be one line, with no line break']]);
  });

  it("defaults to null in a Bundle written before it existed", async () => {
    const { bundle } = await loadWorkspace(validWorkspace);
    const old = JSON.parse(serializeBundle(bundle));
    for (const e of old.elements) delete e.summary;

    expect(Bundle.parse(old).elements.every((e) => e.summary === null)).toBe(true);
  });
});

describe("a Team's, Environment's, View's and Tour's summary", () => {
  const summaryOf = (files: Files) =>
    loadWorkspace({ ...validWorkspace, "shop/services.yaml": validWorkspace["shop/services.yaml"]!.replace("    tags: [frontend]\n", "    tags: [frontend]\n    relationships:\n      - to: orders-db\n"), ...files });
  /** `summary: <text>` at an indent; a block scalar's lines go two deeper. */
  const line = (indent: number, text: string) => `${" ".repeat(indent)}summary: ${text.startsWith("|") ? `|\n${" ".repeat(indent + 2)}Two\n${" ".repeat(indent + 2)}lines` : text}\n`;
  const views = (text: string) =>
    `views:\n  structural:\n    all:\n      title: All\n      level: c1\n${line(6, text)}  dynamic:\n    walk:\n      title: Walk\n${line(6, text)}      steps:\n        - from: web\n          to: orders-db\n`;
  const tours = (text: string) => `tours:\n  t:\n    title: T\n${line(4, text)}    stops:\n      - place: c1\n        say: Look.\n`;
  const workspaceYaml = (text: string) =>
    validWorkspace["workspace.yaml"]!.replace("    name: Payments\n", `    name: Payments\n${line(4, text)}`).replace("    name: Staging\n", `    name: Staging\n${line(4, text)}`);

  it("is carried in the Bundle for each kind, and null when absent", async () => {
    const { bundle, issues } = await summaryOf({
      "workspace.yaml": workspaceYaml("One line"),
      "shop/views.yaml": views("One line"),
      "shop/tours.yaml": tours("One line"),
    });

    expect(issues).toEqual([]);
    expect(bundle.teams.map((t) => [t.id, t.summary])).toEqual([["payments-team", "One line"], ["storefront-team", null]]);
    expect(bundle.environments.map((e) => [e.id, e.summary])).toEqual([["prod", null], ["staging", "One line"]]);
    expect(bundle.views.map((v) => [v.id, v.summary])).toEqual([["shop:all", "One line"], ["shop:walk", "One line"]]);
    expect(bundle.tours.map((t) => t.summary)).toEqual(["One line"]);
  });

  it("is an error with a line break, for each kind", async () => {
    const { issues } = await summaryOf({ "workspace.yaml": workspaceYaml("|"), "shop/views.yaml": views("|"), "shop/tours.yaml": tours("|") });
    const summaryErrors = issues.filter((i) => /summary": must be one line, with no line break$/.test(i.message));

    expect(summaryErrors.map((i) => i.file).sort()).toEqual(["archidocs/shop/tours.yaml", "archidocs/shop/views.yaml", "archidocs/shop/views.yaml", "archidocs/workspace.yaml", "archidocs/workspace.yaml"]);
  });

  it("defaults to null in a Bundle written before it existed", async () => {
    const { bundle } = await summaryOf({ "shop/views.yaml": views("x"), "shop/tours.yaml": tours("x") });
    const old = JSON.parse(serializeBundle(bundle));
    for (const kind of ["teams", "environments", "views", "tours"]) for (const x of old[kind]) delete x.summary;
    const parsed = Bundle.parse(old);

    expect([...parsed.teams, ...parsed.environments, ...parsed.views, ...parsed.tours].every((x) => x.summary === null)).toBe(true);
  });
});

describe("a Relationship's summary", () => {
  const rel = (fields: string) => ({ ...relationshipWorkspace, "shop/people.yaml": `people:\n  shopper:\n    name: Shopper\n    relationships:\n      - to: web\n${fields}` });

  it("is carried in the Bundle, and null when absent", async () => {
    const { bundle, issues } = await loadWorkspace(rel("        summary: Browses\n        description: Long write-up\n"));

    expect(issues).toEqual([]);
    expect(bundle.relationships.find((r) => r.from === "shop:shopper")).toMatchObject({ summary: "Browses", description: "Long write-up" });
    expect(bundle.relationships.find((r) => r.from === "shop:cart")?.summary).toBeNull();
  });

  it("is an error when it has a line break", async () => {
    const { issues } = await loadWorkspace(rel("        summary: |\n          Two\n          lines\n"));

    expect(issues.map((i) => [i.rule, i.message])).toEqual([["invalid-value", 'Invalid value for "relationships.0.summary": must be one line, with no line break']]);
  });

  it("defaults to null in a Bundle written before it existed", async () => {
    const { bundle } = await loadWorkspace(relationshipWorkspace);
    const old = JSON.parse(serializeBundle(bundle));
    for (const r of old.relationships) delete r.summary;

    expect(Bundle.parse(old).relationships.every((r) => r.summary === null)).toBe(true);
  });
});

describe("the Workspace's viewer settings", () => {
  const files = (viewer: string) => ({ ...validWorkspace, "workspace.yaml": `${validWorkspace["workspace.yaml"]}${viewer}` });

  it("default to brokers off, and read `viewer: brokers`", async () => {
    expect((await loadWorkspace(validWorkspace)).bundle.viewer).toEqual({ brokers: false, chat: true, owners: true });
    const on = await loadWorkspace(files("viewer:\n  brokers: true\n"));
    expect(on.issues).toEqual([]);
    expect(on.bundle.viewer).toEqual({ brokers: true, chat: true, owners: true });
  });

  it("read `viewer: chat: false`, and reject a non-boolean", async () => {
    const off = await loadWorkspace(files("viewer:\n  chat: false\n"));
    expect(off.issues).toEqual([]);
    expect(off.bundle.viewer).toEqual({ brokers: false, chat: false, owners: true });
    expect((await loadWorkspace(files("viewer:\n  chat: nope\n"))).issues).not.toEqual([]);
  });

  it("read `viewer: owners: false`, and default it to true in a Bundle written before it existed", async () => {
    const off = await loadWorkspace(files("viewer:\n  owners: false\n"));
    expect(off.issues).toEqual([]);
    expect(off.bundle.viewer.owners).toBe(false);
    const old = JSON.parse(serializeBundle(off.bundle));
    delete old.viewer.owners;
    expect(Bundle.parse(old).viewer.owners).toBe(true);
  });

  it("reject an unknown setting", async () => {
    const { issues } = await loadWorkspace(files("viewer:\n  brokrs: true\n"));
    expect(issues.map((i) => i.rule)).toEqual(["unknown-field"]);
  });
});
