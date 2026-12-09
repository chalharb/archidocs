import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load, loadDetailed } from "../../src/core/load.ts";
import { nodeFileSystem } from "../../src/core/index.ts";
import type { ParsedYaml } from "../../src/core/yaml.ts";
import { serializeBundle } from "../../src/revisions/index.ts";
import { loadWorkspace, writeWorkspace } from "../support/workspace.ts";
import { acceptedColors, rejectedColors, validWorkspace } from "../support/fixtures.ts";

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
      "schemaVersion", "commit", "builtAt", "teams", "environments", "viewer", "projects", "elements", "relationships", "targets", "deployments", "views", "adrs",
    ]);
    expect(Object.keys(json.elements[0])).toEqual([
      "id", "kind", "parent", "name", "description", "owner", "tags", "links", "metadata", "type", "technology", "external", "repository", "source",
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
      expect.objectContaining({ file: "archidocs/payments/more.yaml", line: 5, column: 11, rule: "invalid-value", message: 'Invalid value for "type": expected one of "app"|"datastore"|"broker"' }),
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


describe("the Workspace's viewer settings", () => {
  const files = (viewer: string) => ({ ...validWorkspace, "workspace.yaml": `${validWorkspace["workspace.yaml"]}${viewer}` });

  it("default to brokers off, and read `viewer: brokers`", async () => {
    expect((await loadWorkspace(validWorkspace)).bundle.viewer).toEqual({ brokers: false });
    const on = await loadWorkspace(files("viewer:\n  brokers: true\n"));
    expect(on.issues).toEqual([]);
    expect(on.bundle.viewer).toEqual({ brokers: true });
  });

  it("reject an unknown setting", async () => {
    const { issues } = await loadWorkspace(files("viewer:\n  brokrs: true\n"));
    expect(issues.map((i) => i.rule)).toEqual(["unknown-field"]);
  });

  it("fill in the defaults of `twoWay` and `flow` when they are given, and leave them out when not", async () => {
    const on = await loadWorkspace(files("viewer:\n  twoWay:\n    combine: true\n  flow:\n    style: dots\n"));
    expect(on.issues).toEqual([]);
    expect(on.bundle.viewer).toEqual({
      brokers: false,
      twoWay: { combine: true, marker: "ends", label: "none" },
      flow: { style: "dots", speed: "normal", ease: "linear", relay: true, dots: { rate: 3 }, pulse: { size: "m", glow: "soft" } },
    });
  });

  it("read every `twoWay` and `flow` setting", async () => {
    const all = await loadWorkspace(
      files(
        "viewer:\n  twoWay:\n    combine: true\n    marker: mid\n    label: stack\n  flow:\n    style: pulse\n    speed: 300\n    ease: ease-out\n    relay: false\n    dots:\n      rate: 5\n    pulse:\n      size: l\n      color: '#7c3aed'\n      glow: strong\n",
      ),
    );
    expect(all.issues).toEqual([]);
    expect(all.bundle.viewer).toEqual({
      brokers: false,
      twoWay: { combine: true, marker: "mid", label: "stack" },
      flow: { style: "pulse", speed: 300, ease: "ease-out", relay: false, dots: { rate: 5 }, pulse: { size: "l", color: "#7c3aed", glow: "strong" } },
    });
  });

  it.each(acceptedColors)("accept the pulse colour %s", async (color) => {
    const { issues, bundle } = await loadWorkspace(files(`viewer:\n  flow:\n    pulse:\n      color: '${color}'\n`));
    expect(issues).toEqual([]);
    expect(bundle.viewer.flow?.pulse.color).toBe(color);
  });

  it.each(rejectedColors)("reject the pulse colour %s with a clear message", async (color) => {
    const { issues } = await loadWorkspace(files(`viewer:\n  flow:\n    pulse:\n      color: '${color}'\n`));
    expect(issues.map((i) => [i.rule, i.message])).toEqual([
      ["invalid-value", 'Invalid value for "viewer.flow.pulse.color": must be a hex colour (#rgb, #rgba, #rrggbb or #rrggbbaa) or an rgb() or rgba() value'],
    ]);
  });

  it("reject a dot rate outside 1 to 5, an unknown style and a speed outside 10 to 2000 px/s", async () => {
    const { issues } = await loadWorkspace(files("viewer:\n  flow:\n    style: ripple\n    speed: 5\n    dots:\n      rate: 6\n"));
    expect(issues.map((i) => i.rule)).toEqual(["invalid-value", "invalid-value", "invalid-value"]);
    expect((await loadWorkspace(files("viewer:\n  flow:\n    speed: 2001\n"))).issues.map((i) => i.rule)).toEqual(["invalid-value"]);
    expect((await loadWorkspace(files("viewer:\n  flow:\n    speed: 2000\n"))).issues).toEqual([]);
  });
});
