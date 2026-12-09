import { describe, expect, it } from "vitest";
import { issueMessage, listViews } from "../../src/core/index.ts";
import { infrastructureWorkspace } from "../support/fixtures.ts";
import { structuralView } from "../support/views.ts";
import { loadWorkspace, type Files } from "../support/workspace.ts";

/** Locations, a plan with scaling, a node pool in a subnet, and an App Service-style Deployment on the plan. */
const infra: Files = {
  "workspace.yaml": `teams:
  platform-team:
    name: Platform
environments:
  prod:
    name: Production
  staging:
    name: Staging
`,
  "platform/project.yaml": `id: platform
name: Platform
owner: platform-team
`,
  "platform/targets.yaml": `targets:
  eu:
    name: EU West
    category: location
    kind: region
    targets:
      vnet:
        name: Hub network
        category: network
        kind: network
        targets:
          snet-aks:
            name: AKS subnet
            category: network
            kind: subnet
            targets:
              pool:
                name: User pool
                category: hosting
                kind: node-pool
                size: Standard_D4s_v5
                os: linux
                scaling: { min: 2, max: 6, rules: CPU above 70% for 5 minutes }
      plan:
        name: Web plan
        category: hosting
        kind: plan
        size: P1v3
        os: windows
        scaling: 3
  global-plan:
    name: Global plan
    category: hosting
    kind: plan
`,
  "shop/project.yaml": `id: shop
name: Shop
owner: platform-team
`,
  "shop/model.yaml": `services:
  web:
    name: Web
    relationships:
      - to: api
        description: Calls
  api:
    name: Api
  cron:
    name: Cron
deployments:
  - { service: web, environment: prod, target: platform:plan }
  - { service: api, environment: prod, target: platform:pool, instances: 4 }
  - { service: cron, environment: prod, target: platform:global-plan }
  - { service: web, environment: staging, target: platform:plan }
`,
};

const load = async (files: Files = {}) => loadWorkspace({ ...infra, ...files });

describe("the Infrastructure View of an Environment", () => {
  it("draws Locations, then Hosting Targets, then Deployments, with no edges", async () => {
    const { bundle, issues } = await load();
    expect(issues).toEqual([]);
    const view = structuralView(bundle, "infrastructure/prod");

    expect(view).toMatchObject({ id: "infrastructure/prod", kind: "infrastructure", title: "Production (Infrastructure)", direction: "TB", environment: "prod" });
    expect(view?.nodes.map((n) => [n.id, n.kind, n.parent])).toEqual([
      ["platform:eu", "target", null],
      ["platform:global-plan", "target", null],
      ["platform:plan", "target", "platform:eu"],
      // The pool sits in a subnet in a network: it moves up to its Location.
      ["platform:pool", "target", "platform:eu"],
      ["shop:api@platform:pool", "deployment", "platform:pool"],
      ["shop:cron@platform:global-plan", "deployment", "platform:global-plan"],
      ["shop:web@platform:plan", "deployment", "platform:plan"],
    ]);
    expect(view?.edges).toEqual([]);
  });

  it("draws the Hosting Targets this Environment uses and those no Environment uses, not those only another Environment uses", async () => {
    const { bundle } = await load({ "platform/spare.yaml": "targets:\n  spare:\n    name: Spare plan\n    category: hosting\n    kind: plan\n" });
    // plan: used in staging; spare: unused; pool and global-plan: used in prod only.
    expect(structuralView(bundle, "infrastructure/staging")?.nodes.map((n) => [n.id, n.parent])).toEqual([
      ["platform:eu", null],
      ["platform:plan", "platform:eu"],
      ["platform:spare", null],
      ["shop:web@platform:plan", "platform:plan"],
    ]);
  });

  it("is listed for every Environment and resolves by id", async () => {
    const { bundle } = await load();
    expect(listViews(bundle).filter((v) => v.id.startsWith("infrastructure/"))).toEqual([
      { id: "infrastructure/prod", kind: "infrastructure", title: "Production (Infrastructure)" },
      { id: "infrastructure/staging", kind: "infrastructure", title: "Staging (Infrastructure)" },
    ]);
    expect(structuralView(bundle, "infrastructure/nowhere")).toBeUndefined();
  });

  it("is a Saved View at `level: infrastructure`, narrowed by `targets`", async () => {
    const { bundle, issues } = await load({
      "shop/views.yaml": "views:\n  structural:\n    plans:\n      title: Plans\n      level: infrastructure\n      environment: prod\n      targets: [platform:plan]\n",
    });
    expect(issues).toEqual([]);
    expect(structuralView(bundle, "shop:plans")?.nodes.map((n) => n.id)).toEqual(["platform:eu", "platform:plan", "shop:web@platform:plan"]);
  });
});

describe("Hosting Target fields", () => {
  it("carry size, os and scaling into the Bundle", async () => {
    const { bundle } = await load();
    expect(bundle.targets.find((t) => t.id === "platform:pool")).toMatchObject({ size: "Standard_D4s_v5", os: "linux", scaling: { min: 2, max: 6, rules: "CPU above 70% for 5 minutes" } });
    expect(bundle.targets.find((t) => t.id === "platform:plan")).toMatchObject({ size: "P1v3", os: "windows", scaling: 3 });
    expect(bundle.targets.find((t) => t.id === "platform:eu")).toMatchObject({ size: null, os: null, scaling: null });
  });

  it("are rejected on a Target that is not hosting", async () => {
    const { issues } = await load({ "platform/more.yaml": "targets:\n  lab:\n    name: Lab\n    category: location\n    kind: region\n    size: P1v3\n    scaling: 2\n" });
    expect(issues.map((i) => [i.rule, issueMessage(i)])).toEqual([
      ["hosting-field-on-wrong-category", expect.stringContaining('"size"')],
      ["hosting-field-on-wrong-category", expect.stringContaining('"scaling"')],
    ]);
  });
});

describe("a Deployment's target", () => {
  it("must be a Hosting Target", async () => {
    const { issues } = await load({ "shop/more.yaml": "deployments:\n  - { service: cron, environment: staging, target: platform:eu }\n" });
    expect(issues.map((i) => [i.rule, issueMessage(i)])).toEqual([["target-not-hosting", expect.stringContaining("a location Target")]]);
  });
});

describe("the Infrastructure View over nested Hosting Targets", () => {
  const nested = async (files: Files = {}) => {
    const { bundle, issues } = await loadWorkspace({ ...infrastructureWorkspace, ...files });
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    return bundle;
  };

  it("nests Targets as containers, with each System's Deployments in a System box inside each Target, and no logical nodes", async () => {
    const view = structuralView(await nested(), "infrastructure/prod");

    expect(view?.nodes.map((n) => [n.id, n.kind, n.parent, n.element ?? null, n.target ?? null])).toEqual([
      ["payments:payments-api@platform:eks-us", "deployment", "platform:eks-us", "payments:payments-api", "platform:eks-us"],
      ["payments:payments-api@platform:ns-pay", "deployment", "platform:ns-pay", "payments:payments-api", "platform:ns-pay"],
      ["platform:aws-eu", "target", null, null, null],
      ["platform:aws-us", "target", null, null, null],
      ["platform:dc", "target", null, null, null],
      ["platform:eks-eu", "target", "platform:aws-eu", null, null],
      ["platform:eks-us", "target", "platform:aws-us", null, null],
      ["platform:ns-pay", "target", "platform:eks-eu", null, null],
      ["platform:ns-shop", "target", "platform:eks-eu", null, null],
      ["shop:analytics@platform:dc", "deployment", "platform:dc", "shop:analytics", "platform:dc"],
      ["shop:cart@platform:eks-us", "deployment", "shop:checkout@platform:eks-us", "shop:cart", "platform:eks-us"],
      ["shop:cart@platform:ns-shop", "deployment", "shop:checkout@platform:ns-shop", "shop:cart", "platform:ns-shop"],
      ["shop:checkout@platform:eks-us", "system", "platform:eks-us", "shop:checkout", null],
      ["shop:checkout@platform:ns-shop", "system", "platform:ns-shop", "shop:checkout", null],
      ["shop:web@platform:eks-us", "deployment", "shop:checkout@platform:eks-us", "shop:web", "platform:eks-us"],
      ["shop:web@platform:ns-shop", "deployment", "shop:checkout@platform:ns-shop", "shop:web", "platform:ns-shop"],
    ]);
    expect(view?.edges).toEqual([]);
  });

  it("holds only that Environment's Deployments, and is listed for a Service deployed there", async () => {
    const bundle = await nested();

    expect(structuralView(bundle, "infrastructure/staging")?.nodes.map((n) => n.id)).toEqual(["platform:aws-eu", "platform:eks-eu", "shop:checkout@platform:eks-eu", "shop:web@platform:eks-eu"]);
    expect(listViews(bundle, { element: "shop:analytics" }).map((v) => v.id)).toContain("infrastructure/prod");
    expect(listViews(bundle, { element: "shop:analytics" }).map((v) => v.id)).not.toContain("infrastructure/staging");
  });

  it("as a Saved View, draws the Deployments of the Services `include` selects, less what `exclude` selects", async () => {
    const bundle = await nested({ "shop/views.yaml": "views:\n  structural:\n    checkout:\n      title: Checkout runtime\n      level: infrastructure\n      environment: prod\n      include: [checkout]\n      exclude: [cart]\n      direction: LR\n" });
    const view = structuralView(bundle, "shop:checkout");

    expect(view).toMatchObject({ kind: "infrastructure", environment: "prod", direction: "LR" });
    expect(view?.nodes.filter((n) => n.kind === "deployment").map((n) => n.id)).toEqual(["shop:web@platform:eks-us", "shop:web@platform:ns-shop"]);
  });

  it("with a Team Lens, rings the Deployment Targets the Team owns", async () => {
    const view = structuralView(await nested(), "infrastructure/prod", { lens: { team: "platform-team" } });

    expect(view?.nodes.filter((n) => n.mark?.hit).map((n) => n.id)).toEqual(["platform:aws-eu", "platform:aws-us", "platform:dc", "platform:eks-eu", "platform:eks-us", "platform:ns-pay", "platform:ns-shop"]);
  });

  it("carries a scaled Deployment's `instances` on its node; an unscaled one, even at `instances: 1`, carries none", async () => {
    const bundle = await nested({
      "shop/model.yaml": infrastructureWorkspace["shop/model.yaml"]!
        .replace("target: platform:ns-shop, url: https://shop.example.com }", "target: platform:ns-shop, url: https://shop.example.com, instances: 3 }")
        .replace("{ service: cart, environment: prod, target: platform:ns-shop }", "{ service: cart, environment: prod, target: platform:ns-shop, instances: { min: 2, max: 10 } }")
        .replace("{ service: cart, environment: prod, target: platform:eks-us }", "{ service: cart, environment: prod, target: platform:eks-us, instances: 1 }"),
    });
    const nodes = structuralView(bundle, "infrastructure/prod")!.nodes;

    expect(nodes.find((n) => n.id === "shop:web@platform:ns-shop")?.instances).toBe(3);
    expect(nodes.find((n) => n.id === "shop:cart@platform:ns-shop")?.instances).toEqual({ min: 2, max: 10 });
    expect(nodes.find((n) => n.id === "shop:cart@platform:eks-us")).not.toHaveProperty("instances");
  });
});
