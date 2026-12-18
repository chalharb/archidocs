import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { landscapeWorkspace } from "../support/fixtures.ts";
import { connect } from "../support/mcp.ts";
import type { Files } from "../support/workspace.ts";

/** The landscape fixture with a commented file of Saved Views in an `architecture` Project. */
const workspace: Files = {
  ...landscapeWorkspace,
  "architecture/project.yaml": "id: architecture\nname: Architecture\nowner: platform-team\n",
  "architecture/views.yaml": `# Views the architecture group curates.
views:
  structural:
    purchase:
      title: Purchase # shown in the Views tree
      summary: From the shopper to the money
      description: |
        Every hop of a purchase.

        With the Lens on the cart.
      level: c2
      include:
        # Everything between the shopper and the money.
        - { from: shop:shopper, to: payments:payments-api }
      direction: TB
      lens: { impact: shop:cart, direction: upstream }
    runtime:
      title: Runtime
      level: infrastructure
      environment: prod
`,
};

async function setup(files: Files = workspace) {
  const session = await connect(files);
  const read = (path: string) => readFile(join(session.root, path), "utf8");
  return { ...session, read };
}

describe("list_views", () => {
  it("lists Saved Views after the Generated ones, under their level, each with its short text and no description", async () => {
    const { call } = await setup({ ...workspace, "architecture/views.yaml": workspace["architecture/views.yaml"]!.replace("      title: Runtime\n", "      title: Runtime\n      description: |\n        Where it **runs**.\n\n        Per Environment.\n") });

    expect((await call("list_views", { kind: "infrastructure" })).structuredContent).toEqual({
      total: 2,
      truncated: false,
      views: [
        { id: "infrastructure/prod", kind: "infrastructure", title: "Production (Infrastructure)" },
        { id: "architecture:runtime", kind: "infrastructure", title: "Runtime", folder: null, summary: "Where it runs." },
      ],
    });
    expect((await call("list_views", { element: "shop:web" })).structuredContent).toMatchObject({ views: expect.arrayContaining([{ id: "architecture:purchase", kind: "c2", title: "Purchase", folder: null, summary: "From the shopper to the money" }]) });
  });

  it("lists only each View's summary fields when filtered by Element, as its output schema declares", async () => {
    const { call } = await setup(workspace);
    const { views } = (await call("list_views", { element: "shop:web" })).structuredContent as { views: object[] };
    expect(views.length).toBeGreaterThan(1);
    for (const v of views) expect(Object.keys(v).filter((k) => !["id", "kind", "title", "folder", "summary"].includes(k))).toEqual([]);
  });

  it("returns a Saved View's folder, and shows it in the text", async () => {
    const { call, text } = await setup({ ...workspace, "architecture/views.yaml": workspace["architecture/views.yaml"]!.replace("    runtime:\n      title: Runtime\n", "    runtime:\n      title: Runtime\n      folder: Ops/Prod\n") });
    const result = await call("list_views", { kind: "infrastructure" });

    expect(result.structuredContent).toMatchObject({ views: [{ id: "infrastructure/prod" }, { id: "architecture:runtime", folder: "Ops/Prod" }] });
    expect(text(result)).toContain("- architecture:runtime: Runtime [Ops/Prod]");
  });
});

describe("get_view", () => {
  it("carries a Saved View's summary and description, and leaves them out when it has none", async () => {
    const { call } = await setup();
    expect((await call("get_view", { id: "architecture:purchase" })).structuredContent).toMatchObject({ summary: "From the shopper to the money", description: "Every hop of a purchase.\n\nWith the Lens on the cart.\n" });
    expect(Object.keys((await call("get_view", { id: "architecture:runtime" })).structuredContent!)).not.toContain("summary");
  });

  it("returns a Saved View with its Lens, a mark per node and lit per edge", async () => {
    const { call, text } = await setup();
    const result = await call("get_view", { id: "architecture:purchase" });

    expect(result.isError).toBeFalsy();
    const view = result.structuredContent as { nodes: { id: string; mark: unknown }[]; edges: { from: string; to: string; lit: boolean }[] };
    expect(result.structuredContent).toMatchObject({ id: "architecture:purchase", kind: "c2", title: "Purchase", direction: "TB", lens: { impact: "shop:cart", direction: "upstream" } });
    expect(view.nodes.map((n) => [n.id, n.mark])).toEqual([
      ["payments:payments-api", { hit: false }],
      ["shop:cart", { hit: true, distance: 0, side: "origin" }],
      ["shop:shopper", { hit: true, distance: 2, side: "upstream" }],
      ["shop:web", { hit: true, distance: 1, side: "upstream" }],
    ]);
    expect(view.edges.map((e) => [e.from, e.to, e.lit])).toEqual([
      ["shop:cart", "payments:payments-api", false],
      ["shop:shopper", "shop:web", true],
      ["shop:web", "shop:cart", true],
    ]);
    expect(text(result)).toContain("Lens: Impact of Cart, upstream.");
    expect(text(result)).toContain("- shop:web (Web): Service, hit at distance 1");
  });

  it("opens and closes boxes on a Saved View with expand and collapse, as the viewer does", async () => {
    const { call } = await setup();
    const nodes = async (args: object) => ((await call("get_view", { id: "architecture:purchase", ...args })).structuredContent as { nodes: { id: string }[] }).nodes.map((n) => n.id);

    expect(await nodes({ expand: ["shop:cart"] })).toContain("shop:checkout-ui");
    expect(await nodes({ expand: ["shop:cart"], collapse: ["shop:cart"] })).not.toContain("shop:checkout-ui");
  });

  it("resolves a Saved Infrastructure View over its Environment: Targets, System boxes and Deployments", async () => {
    const { call, text } = await setup();
    const result = await call("get_view", { id: "architecture:runtime" });

    expect(result.isError).toBeFalsy();
    const view = result.structuredContent as { nodes: { id: string; kind: string; parent: string | null; element?: string }[]; edges: { from: string; to: string }[] };
    expect(result.structuredContent).toMatchObject({ id: "architecture:runtime", kind: "infrastructure", title: "Runtime", direction: "TB" });
    expect(view.nodes.map((n) => [n.id, n.kind, n.parent])).toEqual([
      ["payments:payments-api@platform:eks-prod", "deployment", "payments:payments@platform:eks-prod"],
      ["payments:payments@platform:eks-prod", "system", "platform:eks-prod"],
      ["platform:aws-eu", "target", null],
      ["platform:eks-prod", "target", "platform:aws-eu"],
      ["shop:cart@platform:eks-prod", "deployment", "shop:checkout@platform:eks-prod"],
      ["shop:checkout@platform:eks-prod", "system", "platform:eks-prod"],
    ]);
    expect(view.nodes[0]).toMatchObject({ element: "payments:payments-api" });
    expect(view.edges).toEqual([]);
    expect(text(result)).toContain("- shop:cart@platform:eks-prod (Cart): Deployment of shop:cart in shop:checkout@platform:eks-prod");
    expect(text(result)).toContain("- platform:eks-prod (EKS prod): Deployment Target in platform:aws-eu");
  });
});

describe("the retired Deployment View", () => {
  it("is no View id, no listed kind and no Saved View level", async () => {
    const { call, text } = await setup();

    const got = await call("get_view", { id: "deployment/prod" });
    expect(got.isError).toBe(true);
    expect(text(got)).toContain("deployment/prod");
    expect((await call("list_views", { kind: "deployment" })).isError).toBe(true);
    const upserted = await call("upsert_view", { project: "shop", id: "v", definition: { title: "V", level: "deployment", environment: "prod" } });
    expect(upserted.isError).toBe(true);
    expect(text(upserted)).toContain("use `infrastructure`");
  });
});

describe("upsert_view", () => {
  it("adds a View to model.yaml, and get_view resolves it", async () => {
    const { call, read } = await setup();
    const result = await call("upsert_view", {
      project: "shop",
      id: "front-door",
      definition: { title: "Front door", level: "c2", include: ["shopper", { element: "web", downstream: 1 }] },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ action: "created", id: "shop:front-door", files: ["archidocs/shop/model.yaml"] });
    expect(await read("shop/model.yaml")).toBe(`views:
  structural:
    front-door:
      title: Front door
      level: c2
      include:
        - shopper
        - element: web
          downstream: 1
`);
    const view = await call("get_view", { id: "shop:front-door" });
    expect((view.structuredContent as { nodes: { id: string }[] }).nodes.map((n) => n.id)).toEqual(["shop:cart", "shop:shopper", "shop:web"]);
  });

  it("updates a View in place, keeping comments and the keys it leaves unchanged", async () => {
    const { call, read } = await setup();
    const result = await call("upsert_view", {
      project: "architecture",
      id: "purchase",
      definition: {
        title: "Purchase",
        level: "c1",
        include: [{ from: "shop:shopper", to: "payments:payments-api" }],
        direction: "TB",
      },
    });

    expect(result.structuredContent).toMatchObject({ action: "updated", id: "architecture:purchase" });
    expect(await read("architecture/views.yaml")).toBe(`# Views the architecture group curates.
views:
  structural:
    purchase:
      title: Purchase # shown in the Views tree
      level: c1
      include:
        # Everything between the shopper and the money.
        - { from: shop:shopper, to: payments:payments-api }
      direction: TB
    runtime:
      title: Runtime
      level: infrastructure
      environment: prod
`);
  });

  it("round-trips: writing back the definition it read changes nothing", async () => {
    const { call, read } = await setup();
    const before = await read("architecture/views.yaml");
    const result = await call("upsert_view", {
      project: "architecture",
      id: "purchase",
      definition: { title: "Purchase", summary: "From the shopper to the money", description: "Every hop of a purchase.\n\nWith the Lens on the cart.\n", level: "c2", include: [{ from: "shop:shopper", to: "payments:payments-api" }], direction: "TB", lens: { impact: "shop:cart", direction: "upstream" } },
    });

    expect(result.structuredContent).toMatchObject({ action: "unchanged", diff: "" });
    expect(await read("architecture/views.yaml")).toBe(before);
  });

  it("refuses a definition that doesn't match the schema", async () => {
    const { call } = await setup();
    const result = await call("upsert_view", { project: "shop", id: "v", definition: { title: "V", level: "c4" } });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "invalid_input" });
  });

  it("refuses a View that would introduce an error, with the issues", async () => {
    const { call, read } = await setup();
    const result = await call("upsert_view", { project: "shop", id: "v", definition: { title: "V", level: "c2", include: ["wbe"] } });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "validation_failed", issues: [{ rule: "unknown-element", file: "archidocs/shop/model.yaml" }] });
    await expect(read("shop/model.yaml")).rejects.toThrow();
  });

  it("writes a new View into the file given", async () => {
    const { call } = await setup();
    const result = await call("upsert_view", { project: "shop", id: "v", definition: { title: "V", level: "c1" }, file: "views.yaml", dry_run: true });

    expect(result.structuredContent).toMatchObject({ action: "created", files: ["archidocs/shop/views.yaml"], dryRun: true });
  });
});

describe("remove_view", () => {
  it("removes a View, keeping the rest of the file", async () => {
    const { call, read } = await setup();
    const result = await call("remove_view", { project: "architecture", id: "runtime" });

    expect(result.structuredContent).toMatchObject({ action: "removed", id: "architecture:runtime" });
    expect(await read("architecture/views.yaml")).not.toContain("runtime:");
    expect(await read("architecture/views.yaml")).toContain("# Everything between the shopper and the money.");
  });

  it("gives not_found for an unknown View, with a suggestion", async () => {
    const { call } = await setup();
    const result = await call("remove_view", { project: "architecture", id: "purchse" });

    expect(result.structuredContent).toEqual({ code: "not_found", message: 'No View "architecture:purchse".', suggestions: ["architecture:purchase"] });
  });
});
