import { describe, expect, it } from "vitest";
import { combineTwoWay, compareView, type ResolvedView } from "../../src/core/index.ts";
import { structuralView } from "../support/views.ts";
import { loadWorkspace } from "../support/workspace.ts";
import { twoWayWorkspace as pair } from "../support/fixtures.ts";
import { networkingWorkspace } from "../support/networking.ts";

/** Each edge as `from > to`, with its Relationships' descriptions each way. */
const edges = (view: ResolvedView | undefined) =>
  view?.edges.map((e) => [`${e.from} > ${e.to}`, e.relationships.map((r) => r.description ?? r.id ?? "·"), e.back?.map((r) => r.description) ?? null]);

describe("combining two-way edges", () => {
  it("draws a pair of edges both ways as one edge from the lower id, with each way's Relationships", async () => {
    const { bundle } = await loadWorkspace(pair);
    expect(edges(combineTwoWay(structuralView(bundle, "c1")!))).toEqual([
      ["bank:identity > bank:web", ["Returns signed-in customers to", "Signs customers out of"], ["Signs customers in with", "Refreshes tokens with"]],
    ]);
  });

  it("leaves a one-way edge as it is", async () => {
    const { bundle } = await loadWorkspace(pair);
    const view = structuralView(bundle, "c2/bank:identity")!;
    const oneWay = view.edges.find((e) => e.to === "bank:dir");
    expect(combineTwoWay(view).edges).toContain(oneWay);
  });

  it("splits when a box opens, since the edges beneath no longer run both ways between two boxes", async () => {
    const { bundle } = await loadWorkspace(pair);
    expect(edges(combineTwoWay(structuralView(bundle, "c2")!))).toEqual([
      ["bank:api > bank:auth", ["Signs customers in with", "Refreshes tokens with"], null],
      ["bank:app > bank:api", ["·"], null],
      ["bank:auth > bank:app", ["Returns signed-in customers to", "Signs customers out of"], null],
      ["bank:auth > bank:dir", ["·"], null],
    ]);
    expect(edges(combineTwoWay(structuralView(bundle, "c2", { collapse: ["bank:identity"] })!))).toEqual([
      ["bank:api > bank:identity", ["Signs customers in with", "Refreshes tokens with"], null],
      ["bank:app > bank:api", ["·"], null],
      ["bank:identity > bank:app", ["Returns signed-in customers to", "Signs customers out of"], null],
    ]);
  });

  it("leaves a Network Connection one line without a direction, even when each side declares it", async () => {
    const targets = networkingWorkspace["platform/targets.yaml"]!.replace("          - { to: global, kind: hub }\n", "          - { to: global, kind: hub }\n          - { to: vnet-eu, kind: vpn }\n");
    const { bundle } = await loadWorkspace({ ...networkingWorkspace, "platform/targets.yaml": targets });
    const view = structuralView(bundle, "networking/prod")!;
    expect(combineTwoWay(view).edges).toEqual(view.edges);
  });

  it("combines again when the boxes close, and keeps a pair whose ends both stay shut", async () => {
    const { bundle } = await loadWorkspace(pair);
    expect(edges(combineTwoWay(structuralView(bundle, "c2", { collapse: ["bank:web", "bank:identity"] })!))).toEqual([
      ["bank:identity > bank:web", ["Returns signed-in customers to", "Signs customers out of"], ["Signs customers in with", "Refreshes tokens with"]],
    ]);
    expect(edges(combineTwoWay(structuralView(bundle, "c2", { collapse: ["bank:web"] })!))).toEqual([
      ["bank:auth > bank:dir", ["·"], null],
      ["bank:auth > bank:web", ["Returns signed-in customers to", "Signs customers out of"], ["Signs customers in with", "Refreshes tokens with"]],
    ]);
  });

  it("lights a combined edge when a Lens lights either way, and marks it changed when the two ways changed differently", async () => {
    const { bundle } = await loadWorkspace(pair);
    const lensed = combineTwoWay(structuralView(bundle, "c1", { lens: { impact: "bank:web", direction: "downstream" } })!);
    expect(lensed.edges.map((e) => e.lit)).toEqual([true]);

    const before = (await loadWorkspace({ ...pair, "bank/model.yaml": pair["bank/model.yaml"]!.replace("          - { to: app, id: sign-out, description: Signs customers out of }\n", "") })).bundle;
    const compared = combineTwoWay(compareView(before, bundle, "c1")!);
    expect(compared.edges.map((e) => [e.from, e.to, e.change])).toEqual([["bank:identity", "bank:web", "changed"]]);
  });
});
