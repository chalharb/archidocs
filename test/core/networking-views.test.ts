import { describe, expect, it } from "vitest";
import { issueMessage, listViews } from "../../src/core/index.ts";
import { networkingWorkspace } from "../support/networking.ts";
import { structuralView } from "../support/views.ts";
import { loadWorkspace, type Files } from "../support/workspace.ts";

describe("the Networking View of an Environment", () => {
  it("draws Locations and Network Targets with each Deployment inside every subnet it lists, and no edges", async () => {
    const { bundle, issues } = await loadWorkspace(networkingWorkspace);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    const view = structuralView(bundle, "networking/prod");

    expect(view).toMatchObject({ id: "networking/prod", kind: "networking", title: "Production (Networking)", direction: "TB", environment: "prod" });
    expect(view?.nodes.map((n) => [n.id, n.kind, n.parent])).toEqual([
      ["platform:eu", "target", null],
      ["platform:global", "target", null],
      ["platform:snet-app", "target", "platform:vnet-eu"],
      ["platform:snet-data", "target", "platform:vnet-eu"],
      ["platform:snet-edge", "target", "platform:global"],
      ["platform:us", "target", null],
      ["platform:vnet-eu", "target", "platform:eu"],
      ["platform:vnet-us", "target", "platform:us"],
      ["shop:api@platform:plan-eu@platform:snet-app", "deployment", "platform:snet-app"],
      ["shop:web@platform:plan-eu@platform:snet-app", "deployment", "platform:snet-app"],
      ["shop:web@platform:plan-eu@platform:snet-data", "deployment", "platform:snet-data"],
    ]);
    expect(view?.nodes.find((n) => n.id === "platform:snet-app")?.address).toBe("10.0.1.0/24");
    expect(view?.nodes.find((n) => n.id === "platform:snet-edge")?.address).toBeUndefined();
    expect(view?.edges.every((e) => e.relationships.length === 0)).toBe(true);
  });

  it("attaches a Deployment on a Hosting Target inside a subnet to that subnet, once, and leaves the Hosting Target undrawn", async () => {
    const model = networkingWorkspace["shop/model.yaml"]!
      .replace("  worker:\n    name: Worker\n", "  worker:\n    name: Worker\n  cache:\n    name: Cache\n")
      .concat("  - { service: cache, environment: prod, target: platform:pool }\n  - { service: api, environment: prod, target: platform:pool, networks: [platform:snet-data] }\n");
    const { bundle, issues } = await loadWorkspace({ ...networkingWorkspace, "shop/model.yaml": model });
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    const nodes = structuralView(bundle, "networking/prod")!.nodes;

    expect(nodes.filter((n) => n.kind === "deployment").map((n) => [n.id, n.parent, n.target])).toEqual([
      ["shop:api@platform:plan-eu@platform:snet-app", "platform:snet-app", "platform:plan-eu"],
      ["shop:api@platform:pool@platform:snet-data", "platform:snet-data", "platform:pool"],
      ["shop:cache@platform:pool@platform:snet-data", "platform:snet-data", "platform:pool"],
      ["shop:web@platform:plan-eu@platform:snet-app", "platform:snet-app", "platform:plan-eu"],
      ["shop:web@platform:plan-eu@platform:snet-data", "platform:snet-data", "platform:plan-eu"],
    ]);
    expect(nodes.some((n) => n.id === "platform:pool")).toBe(false);
  });

  it("draws two Deployments of one Service in one subnet, on different Hosting Targets, as two nodes", async () => {
    const model = networkingWorkspace["shop/model.yaml"]!.concat("  - { service: web, environment: prod, target: platform:pool }\n");
    const { bundle } = await loadWorkspace({ ...networkingWorkspace, "shop/model.yaml": model });
    const nodes = structuralView(bundle, "networking/prod")!.nodes.filter((n) => n.parent === "platform:snet-data");
    expect(nodes.map((n) => [n.id, n.target])).toEqual([
      ["shop:web@platform:plan-eu@platform:snet-data", "platform:plan-eu"],
      ["shop:web@platform:pool@platform:snet-data", "platform:pool"],
    ]);
  });

  it("draws the Network Targets this Environment uses and those no Environment uses, not those only another Environment uses", async () => {
    const { bundle } = await loadWorkspace(networkingWorkspace);
    const ids = structuralView(bundle, "networking/staging")!.nodes.map((n) => n.id);
    // snet-app: used in staging; snet-edge: unused; snet-data: used in prod only.
    expect(ids).toContain("platform:snet-app");
    expect(ids).toContain("platform:snet-edge");
    expect(ids).not.toContain("platform:snet-data");
  });

  it("draws each Network Connection as an edge labeled with its kind, and no Relationship edges", async () => {
    const { bundle } = await loadWorkspace(networkingWorkspace);
    const view = structuralView(bundle, "networking/prod");
    expect(view?.edges.map((e) => [e.from, e.to, e.connection])).toEqual([
      ["platform:vnet-eu", "platform:vnet-us", { kind: "peering", description: "Cross-region" }],
      ["platform:vnet-us", "platform:global", { kind: "hub" }],
    ]);
    expect(view?.edges.every((e) => e.relationships.length === 0)).toBe(true);
    expect(bundle.targets.find((t) => t.id === "platform:vnet-eu")?.connections).toEqual([{ to: "platform:vnet-us", kind: "peering", description: "Cross-region" }]);
  });

  it("draws a connection declared on both sides, or twice, as one line with the kinds merged", async () => {
    const targets = networkingWorkspace["platform/targets.yaml"]!.replace("          - { to: global, kind: hub }\n", "          - { to: global, kind: hub }\n          - { to: vnet-eu, kind: vpn }\n");
    const { bundle } = await loadWorkspace({ ...networkingWorkspace, "platform/targets.yaml": targets });
    const pair = structuralView(bundle, "networking/prod")?.edges.filter((e) => [e.from, e.to].includes("platform:vnet-eu"));
    expect(pair?.map((e) => [e.from, e.to, e.connection?.kind])).toEqual([["platform:vnet-eu", "platform:vnet-us", "peering, vpn"]]);
  });

  it("keeps each side's description of a connection declared on both sides, once each", async () => {
    const targets = networkingWorkspace["platform/targets.yaml"]!.replace(
      "          - { to: global, kind: hub }\n",
      "          - { to: global, kind: hub }\n          - { to: vnet-eu, kind: peering, description: Backup }\n          - { to: vnet-eu, kind: peering, description: Cross-region }\n",
    );
    const { bundle } = await loadWorkspace({ ...networkingWorkspace, "platform/targets.yaml": targets });
    const pair = structuralView(bundle, "networking/prod")?.edges.filter((e) => [e.from, e.to].includes("platform:vnet-eu"));
    expect(pair?.map((e) => e.connection)).toEqual([{ kind: "peering", description: "Cross-region, Backup" }]);
  });

  it("labels a merged connection with each declaration's short text: its summary, else its description's first paragraph", async () => {
    const targets = networkingWorkspace["platform/targets.yaml"]!.replace(
      "          - { to: global, kind: hub }\n",
      "          - { to: global, kind: hub }\n          - { to: vnet-eu, kind: peering, summary: Backup link, description: 'Long write-up.' }\n          - { to: vnet-eu, kind: peering, description: \"**Cross-region**\\n\\nMore.\" }\n",
    );
    const { bundle, issues } = await loadWorkspace({ ...networkingWorkspace, "platform/targets.yaml": targets });
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    const pair = structuralView(bundle, "networking/prod")?.edges.filter((e) => [e.from, e.to].includes("platform:vnet-eu"));
    expect(pair?.map((e) => e.connection)).toEqual([{ kind: "peering", description: "Cross-region, Backup link" }]);
    expect(bundle.targets.find((t) => t.id === "platform:vnet-us")?.connections[1]).toEqual({ to: "platform:vnet-eu", kind: "peering", summary: "Backup link", description: "Long write-up." });
  });

  it("is a Generated View per Environment, and a Saved View may use `level: networking`", async () => {
    const files: Files = { ...networkingWorkspace, "shop/views.yaml": "views:\n  structural:\n    net:\n      title: Net\n      level: networking\n      environment: prod\n      targets: [platform:snet-data]\n" };
    const { bundle, issues } = await loadWorkspace(files);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);

    expect(listViews(bundle).map((v) => v.id)).toContain("networking/prod");
    expect(listViews(bundle).find((v) => v.id === "networking/prod")).toMatchObject({ kind: "networking", title: "Production (Networking)" });
    expect(structuralView(bundle, "shop:net")?.nodes.map((n) => n.id)).toEqual(["platform:snet-data", "platform:vnet-eu", "platform:eu", "shop:web@platform:plan-eu@platform:snet-data"].sort());
    expect(structuralView(bundle, "shop:net")?.edges).toEqual([]);
    expect(structuralView(bundle, "networking/dev")).toBeUndefined();
  });

  it("counts a node-pool Deployment in a subnet for a Saved View's `targets`, though it has no `networks`", async () => {
    const files: Files = {
      "shop/model.yaml": networkingWorkspace["shop/model.yaml"]!.replace(/ {2}- \{ service: (web|api), environment: prod.*\n/g, "").concat("  - { service: api, environment: prod, target: platform:pool }\n"),
      "shop/views.yaml": "views:\n  structural:\n    net:\n      title: Net\n      level: networking\n      environment: prod\n      targets: [platform:snet-data]\n",
    };
    expect(await issuesOf(files)).toEqual([]);
  });
});

const issuesOf = async (files: Files) => (await loadWorkspace({ ...networkingWorkspace, ...files })).issues.map((i) => [i.file, i.line, i.rule, issueMessage(i)]);

describe("`address` and `networks`", () => {
  it("reject an address on a Target that is not a Network Target", async () => {
    const issues = await issuesOf({ "platform/targets.yaml": networkingWorkspace["platform/targets.yaml"]!.replace("    kind: region\n    targets:\n      vnet-eu", "    kind: region\n    address: 10.0.0.0/8\n    targets:\n      vnet-eu") });
    expect(issues.map((i) => [i[2], i[3]])).toEqual([["address-on-non-network", 'Deployment Target "eu" is a location Target; only a network Target has an `address`']]);
  });

  it.each(["10.0.0.0", "10.0.0.0/33", "256.0.0.0/8", "10.0.0/8", "abc/8", "fd00::/129", "fd00:::1/64", "10.0.0.0/016"])("reject %s, which is not a CIDR", async (address) => {
    const issues = await issuesOf({ "platform/targets.yaml": networkingWorkspace["platform/targets.yaml"]!.replace("10.0.0.0/16", address) });
    expect(issues.map((i) => i[2])).toEqual(["invalid-value"]);
  });

  it.each(["0.0.0.0/0", "10.0.0.0/32", "fd00::/8", "2001:db8::/128", "::ffff:10.0.0.0/104"])("accept %s", async (address) => {
    expect(await issuesOf({ "platform/targets.yaml": networkingWorkspace["platform/targets.yaml"]!.replace("10.0.0.0/16", address) })).toEqual([]);
  });

  it("report a network that is unknown, not a Network Target, or listed twice", async () => {
    const issues = await issuesOf({
      "shop/model.yaml": networkingWorkspace["shop/model.yaml"]!.replace("networks: [platform:snet-app, platform:snet-data] }", "networks: [platform:snet-app, platform:plan-eu, platform:snet-ap, platform:snet-app] }"),
    });
    expect(issues.map((i) => [i[2], i[3]])).toEqual([
      ["invalid-network", 'Deployment Target "platform:plan-eu" is a hosting Target, not a Network Target; `networks` lists Network Targets'],
      ["invalid-network", 'Network Target "platform:snet-app" is listed twice in `networks`'],
      ["unknown-target", 'Unknown Deployment Target "snet-ap" in Project "platform"; did you mean "snet-app"?'],
    ]);
  });
});

describe("`connections`", () => {
  const withConnection = (to: string) => networkingWorkspace["platform/targets.yaml"]!.replace("to: vnet-us", `to: ${to}`);

  it("reject a connection whose `to` is not a Network Target", async () => {
    const issues = await issuesOf({ "platform/targets.yaml": withConnection("plan-eu") });
    expect(issues.map((i) => [i[2], i[3]])).toEqual([["invalid-connection", 'Deployment Target "platform:plan-eu" is a hosting Target, not a Network Target; `connections` join Network Targets']]);
  });

  it("reject a connection to the Target that declares it", async () => {
    const issues = await issuesOf({ "platform/targets.yaml": withConnection("vnet-eu") });
    expect(issues.map((i) => [i[2], i[3]])).toEqual([["invalid-connection", 'Deployment Target "platform:vnet-eu" has a connection to itself; `connections` join two Network Targets']]);
  });

  it("report a connection to an unknown Target", async () => {
    const issues = await issuesOf({ "platform/targets.yaml": withConnection("vnet-uk") });
    expect(issues.map((i) => [i[2], i[3]])).toEqual([["unknown-target", 'Unknown Deployment Target "vnet-uk" in Project "platform"; did you mean "vnet-us"?']]);
  });

  it("reject connections on a Target that is not a Network Target", async () => {
    const issues = await issuesOf({ "platform/targets.yaml": networkingWorkspace["platform/targets.yaml"]!.replace("      plan-eu:\n        name: Plan EU\n", "      plan-eu:\n        name: Plan EU\n        connections: [{ to: vnet-us, kind: peering }]\n") });
    expect(issues.map((i) => i[2])).toEqual(["connections-on-non-network"]);
  });
});

describe("a Deployment Target's and a Network Connection's `summary`", () => {
  const withSummaries = (targets: string) => loadWorkspace({ ...networkingWorkspace, "platform/targets.yaml": targets });
  const base = networkingWorkspace["platform/targets.yaml"]!;

  it("is carried in the Bundle on a Target, and null when absent", async () => {
    const { bundle, issues } = await withSummaries(base.replace("        name: VNet EU\n", "        name: VNet EU\n        summary: The EU network\n"));
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(bundle.targets.find((t) => t.id === "platform:vnet-eu")?.summary).toBe("The EU network");
    expect(bundle.targets.find((t) => t.id === "platform:vnet-us")?.summary).toBeNull();
  });

  it("is an error with a line break, on a Target and on a connection", async () => {
    const target = await withSummaries(base.replace("        name: VNet EU\n", "        name: VNet EU\n        summary: |\n          Two\n          lines\n"));
    expect(target.issues.map((i) => [i.rule, i.message])).toEqual([["invalid-value", 'Invalid value for "summary": must be one line, with no line break']]);
    const connection = await withSummaries(base.replace("kind: peering, description: Cross-region", 'kind: peering, summary: "A\\nB"'));
    expect(connection.issues.map((i) => i.rule)).toEqual(["invalid-value"]);
  });
});
