import { describe, expect, it } from "vitest";
import { issueMessage, listViews } from "../../src/core/index.ts";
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
