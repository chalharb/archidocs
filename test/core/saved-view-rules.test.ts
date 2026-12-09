import { describe, expect, it } from "vitest";
import { loadWorkspace, type Files } from "../support/workspace.ts";
import { landscapeWorkspace } from "../support/fixtures.ts";

/** The landscape fixture plus `views: structural:` in the shop Project, given as YAML under it. */
const withViews = (views: string, extra: Files = {}): Files => ({
  ...landscapeWorkspace,
  "shop/views.yaml": `views:\n  structural:\n${views.replace(/^/gm, "    ")}\n`,
  ...extra,
});

const issuesOf = async (views: string, extra: Files = {}) => (await loadWorkspace(withViews(views, extra))).issues.map(({ line, rule, severity, message }) => ({ line, rule, severity, message }));

describe("Saved View schema", () => {
  it("checks each selector against the form it is written in", async () => {
    expect(await issuesOf(`v:\n  title: V\n  level: c2\n  include:\n    - { element: web, upstream: some }\n    - { team: payments-team, owner: x }\n    - 42`)).toEqual([
      { line: 7, rule: "invalid-value", severity: "error", message: 'Invalid value for "upstream": must be a number of hops, or `all`' },
      { line: 8, rule: "unknown-field", severity: "error", message: 'Unknown field "owner"' },
      { line: 9, rule: "invalid-value", severity: "error", message: 'Invalid value for "include.2": a selector is an id, or a map with `element`, `team`, `tag` or `from` and `to`' },
    ]);
  });

  it("needs an environment for an Infrastructure or Networking View, and takes environment and targets only there", async () => {
    expect(await issuesOf(`v:\n  title: V\n  level: infrastructure\nw:\n  title: W\n  level: c2\n  environment: prod`)).toEqual([
      { line: 3, rule: "missing-field", severity: "error", message: 'Missing required field "environment": an Infrastructure or Networking View names its Environment' },
      { line: 9, rule: "invalid-value", severity: "error", message: 'Invalid value for "environment": only a `level: infrastructure` or `networking` View takes `environment`' },
    ]);
  });

  it("rejects level: deployment with a hint to use infrastructure, and nothing about its environment and targets", async () => {
    expect(await issuesOf(`v:\n  title: V\n  level: deployment\n  environment: prod\n  targets: [platform:eks-prod]`)).toEqual([
      { line: 5, rule: "invalid-value", severity: "error", message: 'Invalid value for "level": `deployment` is no longer a level; use `infrastructure` for where Deployments run, or `networking` for the subnets they attach to' },
    ]);
  });
});

describe("references in Saved Views", () => {
  it("reports unknown Elements in selectors, expand, collapse and the Lens", async () => {
    const issues = await issuesOf(`v:
  title: V
  level: c2
  include: [wbe, { element: payments:payment-api }, { from: web, to: crat }]
  exclude: [{ element: crt-db }]
  expand: [chekout]
  collapse: [payments:paymnts]
  lens: { impact: crt }`);

    expect(issues.filter((i) => i.rule === "unknown-element").map((i) => i.message)).toEqual([
      'Unknown Element "wbe" in Project "shop"; did you mean "web"?',
      'Unknown Element "payment-api" in Project "payments"; did you mean "payments:payments-api"?',
      'Unknown Element "crat" in Project "shop"; did you mean "cart"?',
      'Unknown Element "crt-db" in Project "shop"; did you mean "cart-db"?',
      'Unknown Element "chekout" in Project "shop"; did you mean "checkout"?',
      'Unknown Element "paymnts" in Project "payments"; did you mean "payments:payments"?',
      'Unknown Element "crt" in Project "shop"; did you mean "cart"?',
    ]);
  });

  it("reports unknown Projects, own-Project prefixes, unknown Teams, Environments and Targets", async () => {
    const issues = await issuesOf(`v:
  title: V
  level: c2
  include: [paymnts:payments-api, shop:web, { team: payment-team }]
d:
  title: D
  level: infrastructure
  environment: prd
  targets: [platform:eks-prd]`);

    expect(issues.map((i) => [i.rule, i.message])).toEqual([
      ["own-project-prefix", 'Write "web", not "shop:web", inside Project "shop"'],
      ["unknown-project", 'Unknown Project "paymnts" in "paymnts:payments-api"; did you mean "payments:payments-api"?'],
      ["unknown-team", 'Unknown Team "payment-team"; did you mean "payments-team"?'],
      ["unknown-environment", 'Unknown Environment "prd"; did you mean "prod"?'],
      ["unknown-target", 'Unknown Deployment Target "eks-prd" in Project "platform"; did you mean "eks-prod"?'],
    ]);
  });
});

describe("View rules", () => {
  it("duplicate-view-id: a View id repeats in a Project, across files too", async () => {
    const { issues } = await loadWorkspace(withViews(`v:\n  title: V\n  level: c1`, { "shop/more.yaml": "views:\n  structural:\n    v:\n      title: Again\n      level: c1\n" }));

    expect(issues).toEqual([
      { file: "archidocs/shop/views.yaml", line: 3, column: 5, rule: "duplicate-view-id", severity: "error", message: 'View id "v" is already used in Project "shop"', duplicateOf: { file: "archidocs/shop/more.yaml", line: 3 } },
    ]);
  });

  it("target-outside-environment: a targets entry has no Deployment in the View's Environment", async () => {
    const extra = { "platform/more.yaml": "targets:\n  eks-staging:\n    name: EKS staging\n    kind: cluster\n    category: hosting\n" };
    const issues = await issuesOf(`d:\n  title: D\n  level: infrastructure\n  environment: prod\n  targets: [platform:aws-eu, platform:eks-prod, platform:eks-staging]`, extra);

    expect(issues).toEqual([
      { line: 7, rule: "target-outside-environment", severity: "error", message: 'Deployment Target "platform:eks-staging" has no Deployment in Environment "prod"' },
    ]);
  });

  it("target-outside-environment: a duplicate Target id resolves to the same Target as its Deployment", async () => {
    const extra = { "platform/zz-targets.yaml": "targets:\n  eks-prod:\n    name: EKS prod copy\n    kind: cluster\n    category: hosting\n" };
    const issues = await issuesOf(`d:\n  title: D\n  level: infrastructure\n  environment: prod\n  targets: [platform:eks-prod]`, extra);

    expect(issues.filter((i) => i.rule === "target-outside-environment")).toEqual([]);
  });

  it("bad-expand: an expand or collapse id is not in the View, or has no children", async () => {
    const issues = await issuesOf(`v:\n  title: V\n  level: c1\n  include: [web, checkout]\n  expand: [web, checkout, payments:payments]\n  collapse: [checkout]`);

    expect(issues).toEqual([
      { line: 7, rule: "bad-expand", severity: "error", message: 'Can\'t expand "shop:web": it has no children' },
      { line: 7, rule: "bad-expand", severity: "error", message: 'Can\'t expand "payments:payments": it is not in the View' },
    ]);
  });

  it("bad-expand: nothing is reported for nested boxes written deepest first", async () => {
    const issues = await issuesOf(`v:\n  title: V\n  level: c1\n  include: [checkout]\n  expand: [cart, checkout]`);

    expect(issues.filter((i) => i.rule === "bad-expand")).toEqual([]);
  });

  it("bad-expand: issues point at the entries as written, in written order, whatever their depth", async () => {
    const issues = await issuesOf(`v:\n  title: V\n  level: c1\n  include: [checkout]\n  expand:\n    - checkout-ui\n    - payments:payments`);

    expect(issues).toEqual([
      { line: 8, rule: "bad-expand", severity: "error", message: 'Can\'t expand "shop:checkout-ui": it is not in the View' },
      { line: 9, rule: "bad-expand", severity: "error", message: 'Can\'t expand "payments:payments": it is not in the View' },
    ]);
  });

  it("empty-view: a Saved View resolves to no nodes", async () => {
    const issues = await issuesOf(`v:\n  title: V\n  level: c1\n  include: [{ tag: nothing-has-this }]`);

    expect(issues).toEqual([{ line: 3, rule: "empty-view", severity: "warning", message: 'Saved View "shop:v" resolves to no nodes' }]);
  });

  it("unresolved-path: a path selector or path Lens finds no path", async () => {
    const issues = await issuesOf(`v:\n  title: V\n  level: c2\n  include: [web, { from: events, to: shopper }]\n  lens: { path: { from: events, to: web } }`);

    expect(issues).toEqual([
      { line: 6, rule: "unresolved-path", severity: "warning", message: 'No path between "shop:events" and "shop:shopper"' },
      { line: 7, rule: "unresolved-path", severity: "warning", message: 'No path between "shop:events" and "shop:web"' },
    ]);
  });

  it("oversized-view: a Saved View over 150 nodes", async () => {
    const many = Array.from({ length: 151 }, (_, i) => `  s${i}: { name: S${i}, tags: [big] }\n`).join("");
    const issues = await issuesOf(`v:\n  title: V\n  level: c2\n  include: [{ tag: big }]`, { "shop/many.yaml": `services:\n${many}` });

    expect(issues).toContainEqual({ line: 3, rule: "oversized-view", severity: "warning", message: 'Saved View "shop:v" has 151 nodes, more than the 150 a diagram stays readable at' });
  });
});

describe("paths: n", () => {
  /** 30 Services, each calling the next five round the ring: dense enough that path counts grow fast with n. */
  const dense = `services:\n${Array.from({ length: 30 }, (_, i) => `  d${i}:\n    name: D${i}\n    relationships: [${[1, 2, 3, 5, 8].map((k) => `{ to: d${(i + k) % 30} }`).join(", ")}]\n`).join("")}`;

  it("is capped at 6 hops, and the error names the cap", async () => {
    expect(await issuesOf(`v:\n  title: V\n  level: c2\n  include: [{ from: web, to: cart, paths: 7 }]`)).toEqual([
      { line: 6, rule: "invalid-value", severity: "error", message: 'Invalid value for "paths": must be at most 6 hops' },
    ]);
  });

  it("at the cap, resolves a dense Workspace within the test's timeout", async () => {
    const issues = await issuesOf(`v:\n  title: V\n  level: c2\n  include: [{ from: d0, to: d15, paths: 6 }]\n  lens: { path: { from: d0, to: d15, paths: 6 } }`, { "shop/dense.yaml": dense });

    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  }, 5_000);
});
