import { describe, expect, it } from "vitest";
import { issueMessage } from "../../src/core/index.ts";
import { loadWorkspace, type Files } from "../support/workspace.ts";
import { deploymentWorkspace } from "../support/fixtures.ts";

describe("Deployment Targets", () => {
  it("nest region › cluster, with qualified ids, their own Owner, kind and tags", async () => {
    const { bundle, issues } = await loadWorkspace(deploymentWorkspace);

    expect(issues).toEqual([]);
    expect(bundle.targets).toEqual([
      {
        id: "platform:aws-eu",
        parent: null,
        name: "AWS eu-west-1",
        category: "location",
        kind: "region",
        description: null,
        address: null,
        connections: [],
        owner: "platform-team",
        tags: ["aws"],
        summary: null,
        size: null,
        os: null,
        scaling: null,
        links: [],
        source: { file: "archidocs/platform/targets.yaml", line: 2 },
      },
      expect.objectContaining({ id: "platform:eks-prod", parent: "platform:aws-eu", category: "hosting", kind: "cluster", owner: "storefront-team", tags: [] }),
      expect.objectContaining({ id: "platform:eks-staging", parent: "platform:aws-eu", kind: "cluster", owner: "platform-team" }),
      expect.objectContaining({ id: "shop:shop-edge", parent: null, kind: "cdn", owner: "storefront-team" }),
    ]);
  });
});

describe("Deployments", () => {
  it("place Services on Targets shared across Projects, in two Environments, with URLs and the Service's Owner", async () => {
    const { bundle, issues } = await loadWorkspace(deploymentWorkspace);

    expect(issues).toEqual([]);
    expect(bundle.deployments.map((d) => [d.service, d.environment, d.target, d.url, d.owner])).toEqual([
      ["payments:payments-api", "prod", "platform:eks-prod", null, "storefront-team"],
      ["shop:web", "prod", "platform:eks-prod", "https://shop.example.com", "storefront-team"],
      ["shop:web", "prod", "shop:shop-edge", null, "storefront-team"],
      ["shop:web", "staging", "platform:eks-staging", "https://staging.shop.example.com", "storefront-team"],
    ]);
    expect(bundle.deployments[1]).toEqual({
      service: "shop:web",
      environment: "prod",
      target: "platform:eks-prod",
      url: "https://shop.example.com",
      endpoints: [{ name: "health", url: "https://shop.example.com/healthz" }],
      instances: 1,
      networks: [],
      owner: "storefront-team",
      source: { file: "archidocs/shop/model.yaml", line: 11 },
    });
  });
});

const issuesOf = async (files: Files) =>
  (await loadWorkspace({ ...deploymentWorkspace, ...files })).issues.map((i) => [i.file, i.line, i.rule, issueMessage(i)]);

describe("duplicate-deployment", () => {
  it("is reported at the later location, matching bare and qualified ids, across files", async () => {
    expect(
      await issuesOf({
        "shop/zz-more.yaml": "deployments:\n  - { service: shop:web, environment: staging, target: platform:eks-staging, url: https://other.example.com }\n",
      }),
    ).toEqual([
      [
        "archidocs/shop/zz-more.yaml",
        2,
        "duplicate-deployment",
        'Service "shop:web" is already deployed to "platform:eks-staging" in Environment "staging" at archidocs/shop/model.yaml:10',
      ],
    ]);
  });
});

describe("a Deployment's references", () => {
  it("report an unknown Environment with the nearest id", async () => {
    expect(await issuesOf({ "shop/zz-more.yaml": "deployments:\n  - { service: web, environment: production, target: shop-edge }\n" })).toEqual([
      ["archidocs/shop/zz-more.yaml", 2, "unknown-environment", 'Unknown Environment "production"; did you mean "prod"?'],
    ]);
  });

  it("report an unknown Target, bare or in another Project, with the nearest id", async () => {
    expect(
      await issuesOf({
        "shop/zz-more.yaml": "deployments:\n  - { service: web, environment: prod, target: shop-egde }\n  - { service: web, environment: staging, target: platform:eks-stagin }\n",
      }),
    ).toEqual([
      ["archidocs/shop/zz-more.yaml", 2, "unknown-target", 'Unknown Deployment Target "shop-egde" in Project "shop"; did you mean "shop-edge"?'],
      ["archidocs/shop/zz-more.yaml", 3, "unknown-target", 'Unknown Deployment Target "eks-stagin" in Project "platform"; did you mean "eks-staging"?'],
    ]);
  });

  it("report a `service` naming no Element as unknown-element", async () => {
    expect(await issuesOf({ "shop/zz-more.yaml": "deployments:\n  - { service: payments:payment-api, environment: prod, target: shop-edge }\n" })).toEqual([
      ["archidocs/shop/zz-more.yaml", 2, "unknown-element", 'Unknown Element "payment-api" in Project "payments"; did you mean "payments-api"?'],
    ]);
  });

  it("report a `service` naming a Target or a non-Service Element as wrong-kind", async () => {
    expect(
      await issuesOf({
        "shop/zz-more.yaml":
          "people:\n  shopper:\n    name: Shopper\ndeployments:\n  - { service: shopper, environment: prod, target: shop-edge }\n  - { service: shop-edge, environment: prod, target: shop-edge }\n",
      }),
    ).toEqual([
      ["archidocs/shop/zz-more.yaml", 5, "wrong-kind", 'A Deployment\'s `service` must name a Service, but "shop:shopper" is a Person'],
      ["archidocs/shop/zz-more.yaml", 6, "wrong-kind", 'A Deployment\'s `service` must name a Service, but "shop:shop-edge" is a Deployment Target'],
    ]);
  });
});

describe("Deployment Target declarations", () => {
  it("share the Element id namespace within a Project", async () => {
    expect(await issuesOf({ "shop/zz-more.yaml": "targets:\n  web:\n    name: Web host\n    kind: vm\n    category: hosting\n" })).toEqual([
      ["archidocs/shop/zz-more.yaml", 2, "duplicate-id", 'Id "web" is already declared in Project "shop" at archidocs/shop/model.yaml:2'],
    ]);
  });

  it("may reuse an id declared in another Project", async () => {
    expect(await issuesOf({ "shop/zz-more.yaml": "targets:\n  aws-eu:\n    name: Shop's own region\n    kind: region\n    category: location\n" })).toEqual([]);
  });

  it("report an unknown owner, a missing category and kind and unknown fields at any depth", async () => {
    expect(
      await issuesOf({
        "shop/zz-more.yaml": "targets:\n  dc:\n    name: DC\n    kind: datacenter\n    category: location\n    owner: platfrom-team\n    targets:\n      rack:\n        name: Rack\n        knd: rack\n",
      }),
    ).toEqual([
      ["archidocs/shop/zz-more.yaml", 6, "unknown-team", 'Unknown Team "platfrom-team"; did you mean "platform-team"?'],
      ["archidocs/shop/zz-more.yaml", 8, "missing-field", 'Missing required field "category"'],
      ["archidocs/shop/zz-more.yaml", 8, "missing-field", 'Missing required field "kind"'],
      ["archidocs/shop/zz-more.yaml", 10, "unknown-field", 'Unknown field "knd"; did you mean "kind"?'],
    ]);
  });
});

describe("Deployment declarations", () => {
  it("report a malformed url, an unknown field and a missing field", async () => {
    expect(
      await issuesOf({
        "shop/zz-more.yaml": "deployments:\n  - { service: web, environment: staging, target: shop-edge, url: not-a-url }\n  - { service: web, environment: staging, targett: shop-edge }\n",
      }),
    ).toEqual([
      ["archidocs/shop/zz-more.yaml", 2, "invalid-value", 'Invalid value for "url": must be an http or https URL'],
      ["archidocs/shop/zz-more.yaml", 3, "missing-field", 'Missing required field "target"'],
      ["archidocs/shop/zz-more.yaml", 3, "unknown-field", 'Unknown field "targett"; did you mean "target"?'],
    ]);
  });
});

describe("instances", () => {
  const withInstances = (instances: string) => ({
    "payments/api.yaml": `services:
  payments-api:
    name: Payments API
    owner: storefront-team
deployments:
  - service: payments-api
    environment: prod
    target: platform:eks-prod
    instances: ${instances}
`,
  });
  const instancesOf = (bundle: { deployments: { service: string; instances: unknown }[] }, service: string) => bundle.deployments.find((d) => d.service === service)?.instances;

  it("loads a fixed count and an autoscale range onto the Bundle's Deployment, and 1 when absent", async () => {
    const fixed = await loadWorkspace({ ...deploymentWorkspace, ...withInstances("3") });
    expect(fixed.issues).toEqual([]);
    expect(instancesOf(fixed.bundle, "payments:payments-api")).toBe(3);
    expect(instancesOf(fixed.bundle, "shop:web")).toBe(1);

    const range = await loadWorkspace({ ...deploymentWorkspace, ...withInstances("{ min: 2, max: 10 }") });
    expect(range.issues).toEqual([]);
    expect(instancesOf(range.bundle, "payments:payments-api")).toEqual({ min: 2, max: 10 });
  });

  it.each([
    ["0", 'Invalid value for "instances": must be a whole number of at least 1'],
    ["2.5", 'Invalid value for "instances": must be a whole number of at least 1, or `{ min, max }` for an autoscale range'],
    ["many", 'Invalid value for "instances": must be a whole number of at least 1, or `{ min, max }` for an autoscale range'],
    ["{ min: 0, max: 4 }", 'Invalid value for "instances.min": must be a whole number of at least 1'],
    ["{ min: 5, max: 2 }", 'Invalid value for "instances.max": `max` must be at least `min`'],
  ])("reports instances: %s as an error", async (instances, message) => {
    expect(await issuesOf(withInstances(instances))).toEqual([["archidocs/payments/api.yaml", 9, "invalid-value", message]]);
  });
});

describe("invalid-target-nesting", () => {
  const nest = (parent: string, child: string) =>
    issuesOf({ "shop/zz-nest.yaml": `targets:\n  outer:\n    name: Outer\n    category: ${parent}\n    kind: x\n    targets:\n      inner:\n        name: Inner\n        category: ${child}\n        kind: y\n` });

  it.each([
    ["location", "location"],
    ["location", "network"],
    ["location", "hosting"],
    ["network", "network"],
    ["network", "hosting"],
    ["hosting", "hosting"],
  ])("lets a %s Target hold a %s Target", async (parent, child) => {
    expect(await nest(parent, child)).toEqual([]);
  });

  it.each([
    ["network", "location"],
    ["hosting", "location"],
    ["hosting", "network"],
  ])("reports a %s Target holding a %s Target, with a fix hint", async (parent, child) => {
    const issues = await nest(parent, child);
    expect(issues).toEqual([
      ["archidocs/shop/zz-nest.yaml", 7, "invalid-target-nesting", expect.stringContaining(`"inner" is a ${child} Target, which cannot be nested in "outer", a ${parent} Target. A ${child} Target nests in`)],
    ]);
  });
});
