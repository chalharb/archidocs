import { describe, expect, it } from "vitest";
import { Workspace, type TreeRow } from "../../viewer/src/workspace.ts";
import { checkoutScenarioWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";

const outline = (rows: TreeRow[]): unknown[] => rows.map((r) => (r.children.length > 0 ? { [r.label]: outline(r.children) } : r.label));
const find = (rows: TreeRow[], label: string) => rows.find((r) => r.label === label)!;

/** Two Dynamic Views and two Saved Views, some in folders, in the shop Project (owned by the Orders Team). */
async function workspace() {
  const dynamic = (folder: string | null, title: string) => `    ${title.toLowerCase()}:\n      title: ${title}\n${folder ? `      folder: ${folder}\n` : ""}      steps:\n        - { from: shopper, to: checkout-web }\n`;
  const structural = (folder: string | null, title: string) => `    ${title.toLowerCase()}:\n      title: ${title}\n      level: c1\n${folder ? `      folder: ${folder}\n` : ""}`;
  const { bundle, issues } = await loadWorkspace({
    ...checkoutScenarioWorkspace,
    "shop/folders.yaml": `views:\n  dynamic:\n${dynamic("Sync/Cards", "Zeta")}${dynamic("Sync", "Beta")}${dynamic("Async", "Gamma")}${dynamic(null, "Alpha")}  structural:\n${structural("Sync", "Overview")}${structural(null, "Plain")}`,
  });
  expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  return new Workspace(bundle);
}

describe("the Views tree by kind", () => {
  it("groups the Landscapes and Systems under Logical, ahead of Networking and Infrastructure", async () => {
    const rows = (await workspace()).viewsByKind();
    expect(rows.map((r) => r.label).slice(0, 1)).toEqual(["Logical"]);
    expect(find(rows, "Logical").children.map((r) => r.label)).toEqual(["Landscapes", "Systems"]);
  });
});

describe("the Views tree with folders", () => {
  it("nests folders in the Dynamic Views group, folders first and loose Views after, each by name", async () => {
    const dyn = find((await workspace()).viewsByKind(), "Dynamic Views");

    expect(outline(dyn.children)).toEqual([{ Async: ["Gamma"] }, { Sync: [{ Cards: ["Zeta"] }, "Beta"] }, "Alpha", "Pay for an order", "Place order (full)"]);
  });

  it("nests folders in each Saved Views Project group", async () => {
    const saved = find((await workspace()).viewsByKind(), "Saved Views");

    expect(outline(find(saved.children, "Shop").children)).toEqual([{ Sync: ["Overview"] }, "Plain"]);
  });

  it("nests folders in the Team group, merging Dynamic and Saved Views in the same folder", async () => {
    const team = find((await workspace()).viewsByTeam(), "Orders");
    const folders = team.children.filter((r) => r.view === undefined && r.key.startsWith("folder:"));

    expect(outline(folders)).toEqual([{ Async: ["Gamma"] }, { Sync: [{ Cards: ["Zeta"] }, "Beta", "Overview"] }]);
  });

  it("gives every row a key of its own", async () => {
    const keys: string[] = [];
    const walk = (rows: TreeRow[]) => rows.forEach((r) => (keys.push(r.key), walk(r.children)));
    const ws = await workspace();
    walk(ws.viewsByKind());
    expect(new Set(keys).size).toBe(keys.length);
  });
});
