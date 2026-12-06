import { describe, expect, it } from "vitest";
import { adrsFor, deriveEdges, getDeployments, listOwned, ownViewId } from "../../src/core/index.ts";
import { ModelIndex } from "../../src/core/model-index.ts";
import { scopeMatcher } from "../../src/core/history-scope.ts";
import type { Bundle } from "../../src/schema/bundle.ts";
import { deploymentWorkspace, landscapeWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";

// Workspace data that skipped `toBundle`'s checks: two Elements, or two Targets, naming each other as parent.
const cycled = (bundle: Bundle, a: string, b: string): Bundle => {
  const copy = structuredClone(bundle);
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const item = [...copy.elements, ...copy.targets].find((i) => i.id === x)!;
    item.parent = y;
  }
  return copy;
};

describe("parent walks on a parent cycle", () => {
  it("ModelIndex ancestry and descendants end", async () => {
    const { bundle } = await loadWorkspace(landscapeWorkspace);
    const model = new ModelIndex(cycled(bundle, "shop:cart", "shop:web"));

    expect(model.ancestry("shop:cart")).toEqual(["shop:cart", "shop:web"]);
    expect([...model.descendants("shop:cart")].sort()).toEqual(["shop:cart", "shop:checkout-ui", "shop:web"]);
  });

  it("the query, ownership, ADR, history and view-id callers return", async () => {
    const { bundle } = await loadWorkspace(landscapeWorkspace);
    const bad = cycled(bundle, "shop:cart", "shop:web");

    expect(deriveEdges(bad, "system")).toBeDefined();
    expect(listOwned(bad, "storefront-team").total).toBeGreaterThan(0);
    expect(adrsFor(bad, "shop:cart")).toBeDefined();
    expect(scopeMatcher({ kind: "element", id: "shop:cart" }, [bad])(["shop:web"])).toBe(true);
    expect(ownViewId(bad, "shop:cart")).toBe("c3/shop:cart");
  });

  it("a Target cycle doesn't hang getDeployments or ownership", async () => {
    const { bundle } = await loadWorkspace(deploymentWorkspace);
    const [a, b] = bundle.targets;
    const bad = cycled(bundle, a!.id, b!.id);

    for (const d of bad.deployments) expect(getDeployments(bad, d.service).length).toBeGreaterThan(0);
    for (const t of bad.teams) expect(listOwned(bad, t.id)).toBeDefined();
  });

  it("an Element's ancestry stays among Elements when a Target shares its id", async () => {
    const { bundle } = await loadWorkspace(landscapeWorkspace);
    const copy = structuredClone(bundle);
    const target = { id: "shop:web", name: "Web", kind: "region", parent: "outer" } as unknown as Bundle["targets"][number];
    copy.targets.push(target, { ...target, id: "outer", parent: null });

    expect(new ModelIndex(copy).ancestry("shop:cart")).toEqual(new ModelIndex(bundle).ancestry("shop:cart"));
  });
});
