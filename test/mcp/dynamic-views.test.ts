import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { connect } from "../support/mcp.ts";
import type { Files } from "../support/workspace.ts";

/** web calls api; orders publishes `order-placed` on the bus broker, which mailer subscribes to; a Dynamic View walks through it. */
const workspace: Files = {
  "workspace.yaml": "teams:\n  core:\n    name: Core\n",
  "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
  "shop/model.yaml": `services:
  web:
    name: Web
    relationships:
      - to: api
        description: Places an order
  api:
    name: API
    relationships:
      - to: orders
        description: Records the order
  orders:
    name: Orders
  bus:
    name: Bus
    type: broker
  mailer:
    name: Mailer
    relationships:
      - id: order-mail
        to: orders
        interaction: async
        via: bus
        channel: order-placed
        description: Emails a confirmation
`,
  "shop/views.yaml": `# Scenarios.
views:
  dynamic:
    purchase:
      title: Purchase
      steps:
        - { from: web, to: api }
        - { from: api, to: orders, note: In one transaction }
        - { from: api, to: web, return: true }
        - { from: orders, to: mailer }
`,
};

async function setup(files: Files = workspace) {
  const session = await connect(files);
  const read = (path: string) => readFile(join(session.root, path), "utf8");
  return { ...session, read };
}

const purchase = { id: "shop:purchase", kind: "dynamic", title: "Purchase" };
const listed = { ...purchase, folder: null };

describe("get_view for a Dynamic View", () => {
  it("returns participants and Steps, an event drawn publisher → subscriber with its broker and channel", async () => {
    const { call } = await setup();
    const result = await call("get_view", { id: "shop:purchase" });

    expect(result.isError).toBeFalsy();
    const view = result.structuredContent as { participants: string[]; steps: Record<string, unknown>[] };
    expect(view).toMatchObject({ ...purchase, participants: ["shop:web", "shop:api", "shop:orders", "shop:mailer"] });
    expect(view.steps.map(({ relationship, ...s }) => ({ ...s, relationship: (relationship as { from: string; to: string }).from + " → " + (relationship as { to: string }).to }))).toEqual([
      { n: 1, kind: "call", from: "shop:web", to: "shop:api", relationship: "shop:web → shop:api", interaction: "sync", description: "Places an order", path: [] },
      { n: 2, kind: "call", from: "shop:api", to: "shop:orders", relationship: "shop:api → shop:orders", interaction: "sync", description: "Records the order", note: "In one transaction", path: [] },
      { n: 3, kind: "return", from: "shop:api", to: "shop:web", relationship: "shop:web → shop:api", interaction: "sync", description: "Places an order", path: [] },
      { n: 4, kind: "event", from: "shop:orders", to: "shop:mailer", relationship: "shop:mailer → shop:orders", interaction: "async", via: "shop:bus", channel: "order-placed", description: "order-placed", path: [] },
    ]);
  });

  it("tells the Steps in text, one line each", async () => {
    const { call, text } = await setup();
    const out = text(await call("get_view", { id: "shop:purchase" }));
    expect(out).toContain("Purchase (shop:purchase): 4 participants, 4 Steps.");
    expect(out).toContain("3. shop:api ⇠ shop:web (return): Places an order");
    expect(out).toContain("4. shop:orders → shop:mailer (event via shop:bus · order-placed): order-placed");
  });

  it("marks a Step over a bidirectional Relationship two-way, whichever way it goes", async () => {
    const live = "  live:\n    name: Live\n    relationships:\n      - to: orders\n        description: Streams order updates\n        interaction: bidirectional\n";
    const views = "views:\n  dynamic:\n    stream:\n      title: Stream\n      steps:\n        - { from: live, to: orders }\n        - { from: orders, to: live }\n";
    const { call, text } = await setup({ ...workspace, "shop/model.yaml": workspace["shop/model.yaml"] + live, "shop/views.yaml": views });
    const out = text(await call("get_view", { id: "shop:stream" }));
    expect(out).toContain("1. shop:live → shop:orders (bidirectional): Streams order updates");
    expect(out).toContain("2. shop:orders → shop:live (bidirectional): Streams order updates");
  });
});

describe("fragments in a Dynamic View", () => {
  const definition = {
    title: "Maybe",
    steps: [
      { from: "web", to: "api" },
      { alt: [{ when: "stock", steps: [{ from: "api", to: "orders" }] }, { else: true, steps: [{ from: "api", to: "web", return: true }] }] },
      { loop: { when: "each item", steps: [{ opt: { steps: [{ from: "orders", to: "mailer" }] } }] } },
    ],
  };

  it("writes nested fragments, and get_view returns them with each Step's path, in text and structure", async () => {
    const { call, read, text } = await setup();
    const result = await call("upsert_view", { project: "shop", id: "maybe", definition, file: "views.yaml" });
    expect(result.isError).toBeFalsy();
    expect(await read("shop/views.yaml")).toContain("        - alt:\n            - when: stock\n");

    const view = await call("get_view", { id: "shop:maybe" });
    expect(view.isError).toBeFalsy();
    expect(view.structuredContent).toMatchObject({
      fragments: [
        { operator: "alt", operands: [{ when: "stock", first: 2, last: 2 }, { else: true, first: 3, last: 3 }] },
        { operator: "loop", operands: [{ when: "each item", first: 4, last: 4 }] },
        { operator: "opt", parent: 1, operands: [{ first: 4, last: 4 }] },
      ],
      steps: [{ n: 1, path: [] }, { n: 2, path: [{ fragment: 0, operand: 0 }] }, { n: 3, path: [{ fragment: 0, operand: 1 }] }, { n: 4, path: [{ fragment: 1, operand: 0 }, { fragment: 2, operand: 0 }] }],
    });
    expect(text(view).split("\n").slice(2)).toEqual([
      "Steps:",
      "1. shop:web → shop:api: Places an order",
      "alt [stock]",
      "  2. shop:api → shop:orders: Records the order",
      "else",
      "  3. shop:api ⇠ shop:web (return): Places an order",
      "loop [each item]",
      "  opt",
      "    4. shop:orders → shop:mailer (event via shop:bus · order-placed): order-placed",
    ]);
  });

  it("returns every written operand, one whose Steps don't resolve without a range, numbering Steps by position", async () => {
    const views = "views:\n  dynamic:\n    odd:\n      title: Odd\n      steps:\n        - alt:\n            - when: stock\n              steps:\n                - { from: mailer, to: web }\n            - else: true\n              steps:\n                - { from: web, to: api }\n";
    const { call } = await setup({ ...workspace, "shop/views.yaml": views });
    const view = await call("get_view", { id: "shop:odd" });
    expect(view.isError).toBeFalsy();
    expect(view.structuredContent).toMatchObject({ fragments: [{ operator: "alt", operands: [{ when: "stock" }, { else: true, first: 2, last: 2 }] }], steps: [{ n: 2, path: [{ fragment: 0, operand: 1 }] }] });
  });

  it("refuses an else that isn't on the last alt operand, and a Step problem inside a fragment, with the issue", async () => {
    const { call } = await setup();
    const early = await call("upsert_view", { project: "shop", id: "maybe", definition: { title: "M", steps: [{ alt: [{ else: true, steps: [] }, { steps: [] }] }] } });
    expect(early.isError).toBe(true);
    expect(JSON.stringify(early.structuredContent)).toContain("`else` belongs on the last operand of an alt only");
    const bad = await call("upsert_view", { project: "shop", id: "maybe", definition: { title: "M", steps: [{ opt: { steps: [{ from: "mailer", to: "web" }] } }] } });
    expect(bad.structuredContent).toMatchObject({ code: "validation_failed", issues: [{ rule: "missing-step" }] });
  });
});

describe("list_views and get_element for a Dynamic View", () => {
  it("lists a Dynamic View under `dynamic`, and for a broker that only routes its events", async () => {
    const { call } = await setup();
    expect((await call("list_views", { kind: "dynamic" })).structuredContent).toEqual({ total: 1, truncated: false, views: [listed] });
    expect((await call("list_views", { element: "shop:bus" })).structuredContent).toMatchObject({ views: expect.arrayContaining([listed]) });
    expect((await call("list_views", { element: "shop:bus", kind: "dynamic" })).structuredContent).toEqual({ total: 1, truncated: false, views: [listed] });
  });

  it("gives each Element the Dynamic Views it takes part in", async () => {
    const { call } = await setup();
    expect((await call("get_element", { id: "shop:bus" })).structuredContent).toMatchObject({ dynamicViews: [{ id: "shop:purchase", title: "Purchase" }] });
    expect((await call("get_element", { id: "shop:mailer" })).structuredContent).toMatchObject({ dynamicViews: [{ id: "shop:purchase", title: "Purchase" }] });
  });
});

describe("upsert_view for a Dynamic View", () => {
  it("adds a Dynamic View under `views: dynamic:`, and get_view resolves it", async () => {
    const { call, read } = await setup();
    const result = await call("upsert_view", {
      project: "shop",
      id: "mail",
      definition: { title: "Mail", steps: [{ from: "orders", to: "mailer", description: "Order confirmed" }] },
      file: "views.yaml",
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ action: "created", id: "shop:mail", files: ["archidocs/shop/views.yaml"] });
    expect(await read("shop/views.yaml")).toContain(`    mail:
      title: Mail
      steps:
        - from: orders
          to: mailer
          description: Order confirmed
`);
    const view = await call("get_view", { id: "shop:mail" });
    expect(view.structuredContent).toMatchObject({ steps: [{ n: 1, kind: "event", description: "Order confirmed" }] });
  });

  it("writes a Step summary, and get_view and its text label the Step with it", async () => {
    const { call, read } = await setup();
    const result = await call("upsert_view", {
      project: "shop",
      id: "mail",
      definition: { title: "Mail", steps: [{ from: "orders", to: "mailer", summary: "Confirms", description: "Order confirmed, in full" }] },
      file: "views.yaml",
    });
    expect(result.isError).toBeFalsy();
    expect(await read("shop/views.yaml")).toContain("          summary: Confirms\n          description: Order confirmed, in full\n");
    const view = await call("get_view", { id: "shop:mail" });
    expect(view.structuredContent).toMatchObject({ steps: [{ n: 1, summary: "Confirms", description: "Confirms" }] });
    expect(view.content[0]).toMatchObject({ text: expect.stringContaining("Confirms") });
    expect(JSON.stringify(view.content)).not.toContain("in full");
  });

  it("refuses a Step summary with a line break", async () => {
    const { call } = await setup();
    const result = await call("upsert_view", { project: "shop", id: "mail", definition: { title: "Mail", steps: [{ from: "orders", to: "mailer", summary: "Two\nlines" }] } });
    expect(result.isError).toBe(true);
  });

  it("refuses a Dynamic View whose Step has no Relationship, with the issue", async () => {
    const { call } = await setup();
    const result = await call("upsert_view", { project: "shop", id: "mail", definition: { title: "Mail", steps: [{ from: "mailer", to: "web" }] } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "validation_failed", issues: [{ rule: "missing-step" }] });
  });

  it("says which field of which Step is wrong, at the top level and inside a fragment", async () => {
    const { call } = await setup();
    const top = await call("upsert_view", { project: "shop", id: "m", definition: { title: "M", steps: [{ from: "web" }] } });
    expect(top.structuredContent).toMatchObject({ code: "invalid_input", message: expect.stringContaining("expected string, received undefined\n  → at steps[0].to") });
    const nested = await call("upsert_view", { project: "shop", id: "m", definition: { title: "M", steps: [{ loop: { when: "x", steps: [{ from: "web" }] } }] } });
    expect(nested.structuredContent).toMatchObject({ code: "invalid_input", message: expect.stringContaining("expected string, received undefined\n  → at steps[0].loop.steps[0].to") });
  });

  it("updates a Dynamic View in place, keeping comments", async () => {
    const { call, read } = await setup();
    const result = await call("upsert_view", {
      project: "shop",
      id: "purchase",
      definition: { title: "Checkout", steps: [{ from: "web", to: "api" }, { from: "api", to: "orders", note: "In one transaction" }, { from: "api", to: "web", return: true }, { from: "orders", to: "mailer" }] },
    });
    expect(result.structuredContent).toMatchObject({ action: "updated", id: "shop:purchase" });
    expect(await read("shop/views.yaml")).toBe(workspace["shop/views.yaml"]!.replace("title: Purchase", "title: Checkout"));
  });
});
