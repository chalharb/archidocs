import { describe, expect, it } from "vitest";
import { edgeId } from "../../src/core/views/index.ts";
import { edgeWords, structuralDrawing } from "../../src/render/structural.ts";
import { bidirectionalWorkspace, infrastructureWorkspace, landscapeWorkspace, relationshipWorkspace } from "../support/fixtures.ts";
import { networkingWorkspace } from "../support/networking.ts";
import { structuralView } from "../support/views.ts";
import { loadWorkspace, type Files } from "../support/workspace.ts";
import type { ResolveOptions } from "../../src/core/index.ts";

/** The landscape fixture plus an External System that Payments API calls. */
const workspace: Files = {
  ...landscapeWorkspace,
  "payments/psp.yaml": `systems:
  psp:
    name: Card network
    external: true
`,
  "payments/model.yaml": landscapeWorkspace["payments/model.yaml"]!.replace("        name: Payments API\n", "        name: Payments API\n        technology: Go\n        relationships:\n          - to: psp\n            description: Clears card payments\n"),
};

async function draw(files: Files, viewId: string, options?: ResolveOptions) {
  const { bundle } = await loadWorkspace(files);
  return structuralDrawing(structuralView(bundle, viewId, options)!, bundle);
}

const sublabels = (drawing: Awaited<ReturnType<typeof draw>>) => Object.fromEntries([...drawing.boxes].map(([id, b]) => [id, b.sublabel]));
const rows = (drawing: Awaited<ReturnType<typeof draw>>) => drawing.key.map((r) => r.row);

describe("structuralDrawing's boxes", () => {
  it("names the kind in capitals' words, a Service's type as its kind, and the technology as the sub-label", async () => {
    const drawing = await draw(workspace, "c1");

    expect(drawing.boxes.get("shop:events")).toMatchObject({ kind: "Broker", sublabel: "Kafka", type: "broker" });
    expect(drawing.boxes.get("shop:web")).toMatchObject({ kind: "Service", sublabel: "", type: undefined });
    expect((await draw(workspace, "c2/shop:checkout")).boxes.get("shop:cart-db")).toMatchObject({ kind: "Datastore", sublabel: "", type: "datastore" });
  });

  it.each([
    [undefined, "Service"],
    ["web", "Web app"],
    ["mobile", "Mobile app"],
    ["cache", "Cache"],
    ["storage", "Storage"],
    ["search", "Search"],
  ])("labels a `%s` Service %s", async (type, kind) => {
    const typed = type ? { ...workspace, "shop/web.yaml": workspace["shop/web.yaml"]!.replace("    name: Web\n", `    name: Web\n    type: ${type}\n`) } : workspace;
    expect((await draw(typed, "c1")).boxes.get("shop:web")).toMatchObject({ kind, type });
  });

  it("marks an External System once, with no EXT prefix", async () => {
    const drawing = await draw(workspace, "c1");

    expect(drawing.boxes.get("payments:psp")?.kind).toBe("External System");
    expect([...drawing.boxes.values()].some((b) => b.kind.includes("EXT") || b.sublabel.includes("EXT"))).toBe(false);
  });

  it("counts what a collapsed System holds, and leaves the count off an open one", async () => {
    expect(sublabels(await draw(workspace, "c1"))["shop:checkout"]).toMatch(/^\d+ Services$/);
    expect(sublabels(await draw(workspace, "c2/shop:checkout"))["shop:checkout"]).toBe("");
  });

  it("writes a Deployment's URL host, else the name of the Target it runs on", async () => {
    const drawing = await draw(infrastructureWorkspace, "infrastructure/prod");
    const deployment = (service: string, target: string) => [...drawing.boxes.values()].find((b) => b.node.kind === "deployment" && b.node.element === service && b.node.target === target)!;

    expect(deployment("shop:web", "platform:ns-shop").sublabel).toBe("shop.example.com");
    expect(deployment("shop:web", "platform:eks-us").sublabel).toBe("EKS us");
  });

  it("gives a Deployment Target its details and its Target Depth", async () => {
    const sized = { ...infrastructureWorkspace, "platform/targets.yaml": infrastructureWorkspace["platform/targets.yaml"]!.replace("name: EKS us\n        kind: cluster\n", "name: EKS us\n        kind: cluster\n        size: m5.large\n        os: linux\n") };
    const drawing = await draw(sized, "infrastructure/prod");

    expect(drawing.boxes.get("platform:eks-us")).toMatchObject({ kind: "cluster", sublabel: "m5.large · linux" });
    expect(drawing.boxes.get("platform:eks-eu")?.sublabel).toBe("");

    expect(drawing.boxes.get("platform:eks-eu")).toMatchObject({ kind: "cluster", targetDepth: 2, container: true });
    expect(drawing.boxes.get("platform:ns-shop")?.targetDepth).toBe(3);
    expect(drawing.boxes.get("platform:aws-eu")?.targetDepth).toBe(1);
  });

  it("gives a scaled Deployment its count chip and a scaled row in the Key", async () => {
    const scaled = { ...infrastructureWorkspace, "shop/model.yaml": infrastructureWorkspace["shop/model.yaml"]!.replace("url: https://shop.example.com }", "url: https://shop.example.com, instances: { min: 2, max: 10 } }") };
    const drawing = await draw(scaled, "infrastructure/prod");

    expect([...drawing.boxes.values()].map((b) => b.chip).filter(Boolean)).toEqual(["2–10"]);
    expect(rows(drawing)).toContain("scaled");
    expect(rows(await draw(infrastructureWorkspace, "infrastructure/prod"))).not.toContain("scaled");
  });

  it.each([
    ["a summary", "    summary: Sells things online\n    description: |\n      # Web\n\n      Long write-up.\n", "Sells things online"],
    ["only a short description", "    description: Sells   things\n      online.\n", "Sells things online."],
    ["only a long Markdown description", "    description: |\n      The **storefront**, see [the runbook](https://wiki.example.com/web).\n\n      | Port | Use |\n      | --- | --- |\n      | 443 | HTTPS |\n", "The storefront, see the runbook."],
  ])("writes the short text of an Element with %s in its box", async (_, fields, text) => {
    const described = { ...workspace, "shop/web.yaml": workspace["shop/web.yaml"]!.replace("    name: Web\n", `    name: Web\n${fields}`) };

    expect((await draw(described, "c1")).boxes.get("shop:web")?.description).toBe(text);
  });

  it("writes a Deployment Target's short text in its box: its summary, else its description", async () => {
    const targets = infrastructureWorkspace["platform/targets.yaml"]!.replace("name: EKS us\n        kind: cluster\n", "name: EKS us\n        kind: cluster\n        summary: Serves the US\n        description: Long write-up.\n").replace("name: EKS eu\n        kind: cluster\n", "name: EKS eu\n        kind: cluster\n        description: Serves the *EU*.\n");
    const drawing = await draw({ ...infrastructureWorkspace, "platform/targets.yaml": targets }, "infrastructure/prod");

    expect(drawing.boxes.get("platform:eks-us")?.description).toBe("Serves the US");
    expect(drawing.boxes.get("platform:eks-eu")?.description).toBe("Serves the EU.");
  });

  it("gives each box its Owner's Team", async () => {
    const drawing = await draw(workspace, "c1");

    expect(drawing.boxes.get("payments:payments")?.team?.code).toBe("PAY");
    expect(drawing.boxes.get("shop:events")?.team?.code).toBe("STO");
  });
});

describe("structuralDrawing with `viewer: owners: false`", () => {
  it("drops every box's Owner label and the Team row, and keeps the Team for the Lens ring", async () => {
    const off = { ...workspace, "workspace.yaml": `${workspace["workspace.yaml"]}viewer:\n  owners: false\n` };
    const drawing = await draw(off, "c1");

    expect([...drawing.boxes.values()].filter((b) => b.tile)).toEqual([]);
    expect(drawing.boxes.get("shop:events")?.team?.code).toBe("STO");
    expect(rows(drawing)).not.toContain("team");
    expect((await draw(workspace, "c1")).boxes.get("shop:events")?.tile?.code).toBe("STO");
  });
});

describe("structuralDrawing's edges", () => {
  it("draws a call with one head", async () => {
    const drawing = await draw(workspace, "c3/shop:cart");
    const call = [...drawing.edges.values()].find((e) => e.kind === "call")!;

    expect(call).toMatchObject({ head: true, tail: false });
  });

  it("draws an event from Publisher to Subscriber, labelled with its broker and channel", async () => {
    const { bundle } = await loadWorkspace(relationshipWorkspace);
    const view = structuralView(bundle, "c3/payments:payments-api")!;
    const event = view.edges.find((e) => e.kind === "event")!;

    expect(structuralDrawing(view, bundle).edges.get(edgeId(event))).toEqual({ kind: "event", ends: { from: event.to, to: event.from }, head: true, tail: false });
  });

  it("draws a bidirectional edge with a head at both ends", async () => {
    const drawing = await draw(bidirectionalWorkspace, "c3/payments:payments-api");

    expect([...drawing.edges.values()].find((e) => e.kind === "bidirectional")).toMatchObject({ head: true, tail: true });
  });

  it("draws a Network Connection headless, labelled with its kind", async () => {
    const drawing = await draw(networkingWorkspace, "networking/prod");

    expect([...drawing.edges.values()].find((e) => e.kind === "connection")).toMatchObject({ head: false, tail: false });
  });
});

describe("edgeWords", () => {
  const edges = async (files: Files, viewId: string, options?: ResolveOptions) => {
    const { bundle } = await loadWorkspace(files);
    return structuralView(bundle, viewId, options)!.edges;
  };

  it("says a Relationship's description, then its technology", async () => {
    const shopper = (await edges(landscapeWorkspace, "c2")).find((e) => e.from === "shop:shopper")!;

    expect(edgeWords(shopper)).toEqual({ title: "Browses and buys", detail: "HTTPS" });
  });

  it.each([
    ["a summary", "        summary: Browses\n        description: |\n          # Browsing\n\n          Long write-up.\n", "Browses"],
    ["only a short description", "        description: Browses   and\n          buys\n", "Browses and buys"],
    ["only a long Markdown description", "        description: |\n          Browses **and** buys, see [docs](https://x.example.com).\n\n          | A | B |\n          | - | - |\n", "Browses and buys, see docs."],
  ])("says the short text of a Relationship with %s", async (_, fields, title) => {
    const files = { ...landscapeWorkspace, "shop/people.yaml": landscapeWorkspace["shop/people.yaml"]!.replace(/ {8}description: Browses and buys\n/, fields) };
    const shopper = (await edges(files, "c2")).find((e) => e.from === "shop:shopper")!;

    expect(edgeWords(shopper)?.title).toBe(title);
  });

  it("says an event's broker and channel before its technology, so a cut detail line keeps them", async () => {
    const event = (await edges(relationshipWorkspace, "c3/payments:payments-api")).find((e) => e.kind === "event")!;

    expect(edgeWords(event)).toEqual({ title: "Payment events", detail: "via Events · payment.captured" });
    expect(edgeWords({ ...event, relationships: [{ ...event.relationships[0]!, technology: "Kafka" }] })!.detail).toBe("via Events · payment.captured · Kafka");
  });

  it("counts the Relationships of a merged edge", async () => {
    const merged = (await edges(relationshipWorkspace, "c2/shop:checkout")).find((e) => e.relationships.length === 2)!;

    expect(edgeWords(merged)).toEqual({ title: "2 relationships", detail: "" });
  });

  it("says a Network Connection's kind, then its description", async () => {
    const connections = (await edges(networkingWorkspace, "networking/prod")).filter((e) => e.kind === "connection");

    expect(connections.map(edgeWords)).toContainEqual({ title: "peering", detail: "Cross-region" });
  });

  it("says nothing for a Relationship with neither description nor technology", async () => {
    const bare = { from: "a", to: "b", kind: "call" as const, relationships: [{ id: null, from: "a", to: "b", summary: null, description: null, technology: null, interaction: "sync" as const, via: null, channel: null, tags: [], source: { file: "x", line: 1 } }] };

    expect(edgeWords(bare)).toBeUndefined();
  });
});

describe("structuralDrawing's Key", () => {
  it("has Team, External and Broker, then a row for each edge kind drawn", async () => {
    expect(rows(await draw(workspace, "c3/shop:cart"))).toEqual(["team", "external", "broker", "call"]);
    expect(rows(await draw(relationshipWorkspace, "c3/payments:payments-api"))).toEqual(["team", "external", "broker", "call", "event"]);
    expect(rows(await draw(bidirectionalWorkspace, "c3/payments:payments-api"))).toContain("bidirectional");
    expect(rows(await draw(infrastructureWorkspace, "infrastructure/prod"))).toEqual(["team", "external", "broker"]);
  });

  it("explains an impact Lens's origin and sides, and names the Lens", async () => {
    const drawing = await draw(workspace, "c2/shop:checkout", { lens: { impact: "shop:cart", direction: "upstream" } });

    expect(drawing.key.slice(-4).map((r) => r.label)).toEqual(["Lens origin", "Upstream", "Downstream", "Lens: Impact of Cart, upstream"]);
  });

  it("names a Team Lens without impact rows", async () => {
    const drawing = await draw(workspace, "c2/shop:checkout", { lens: { team: "payments-team" } });

    expect(rows(drawing)).not.toContain("origin");
    expect(drawing.key.at(-1)).toMatchObject({ row: "lens", lens: { team: "payments-team" } });
  });
});
