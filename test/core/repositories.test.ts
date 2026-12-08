import { describe, expect, it } from "vitest";
import { Bundle } from "../../src/schema/bundle.ts";
import { loadWorkspace } from "../support/workspace.ts";

const workspace = {
  "workspace.yaml":
    "teams:\n  core:\n    name: Core\n  pay:\n    name: Pay\nrepositories:\n  - path: ../repos/payments\n    url: https://github.com/acme/payments\n  - path: ../repos/ledger\n    root: docs/arch\n",
  "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
  "shop/services.yaml": "services:\n  web:\n    name: Web\n    relationships:\n      - to: payments:payments-api\n",
  "../repos/payments/archidocs/payments/project.yaml": "id: payments\nname: Payments\nowner: pay\n",
  "../repos/payments/archidocs/payments/services.yaml": "services:\n  payments-api:\n    name: Payments API\n    relationships:\n      - to: ledger:ledger-db\n",
  "../repos/ledger/docs/arch/ledger/project.yaml": "id: ledger\nname: Ledger\nowner: pay\n",
  "../repos/ledger/docs/arch/ledger/services.yaml": "services:\n  ledger-db:\n    name: Ledger DB\n    type: datastore\n",
};

describe("Project repositories", () => {
  it("combines Projects from each repository and the Workspace repository, resolving references across them", async () => {
    const { bundle, issues } = await loadWorkspace(workspace);

    expect(issues).toEqual([]);
    expect(bundle.projects.map((p) => [p.id, p.folder, p.repository])).toEqual([
      ["ledger", "repos/ledger/docs/arch/ledger", "../repos/ledger"],
      ["payments", "repos/payments/archidocs/payments", "../repos/payments"],
      ["shop", "archidocs/shop", null],
    ]);
    expect(bundle.relationships.map((r) => [r.from, r.to])).toEqual([
      ["payments:payments-api", "ledger:ledger-db"],
      ["shop:web", "payments:payments-api"],
    ]);
  });

  it("reports a repository whose folder is not on disk, with the submodule hint", async () => {
    const files = Object.fromEntries(Object.entries(workspace).filter(([path]) => !path.startsWith("../repos/ledger")));
    const { issues } = await loadWorkspace(files);

    const found = issues.filter((i) => i.rule === "missing-repository");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: "error", file: "archidocs/workspace.yaml", line: 9 });
    expect(found[0]!.message).toContain("git submodule update --init");
    expect(found[0]!.message).toContain("docs/arch");
  });

  it("reports a Team defined in a Project repository", async () => {
    const { issues } = await loadWorkspace({ ...workspace, "../repos/payments/archidocs/payments/teams.yaml": "teams:\n  x:\n    name: X\n" });

    expect(issues.filter((i) => i.rule === "definition-outside-workspace").map((i) => i.file)).toEqual(["repos/payments/archidocs/payments/teams.yaml"]);
  });

  it("leaves a Workspace with no repositories unchanged, and an older Bundle parses with no repository", async () => {
    const { bundle } = await loadWorkspace({ "workspace.yaml": workspace["workspace.yaml"].split("repositories:")[0]!, "shop/project.yaml": workspace["shop/project.yaml"] });

    expect(bundle.projects.map((p) => p.repository)).toEqual([null]);
    const old = { ...bundle.projects[0]!, repository: undefined };
    expect(Bundle.parse({ ...bundle, projects: [old] }).projects[0]!.repository).toBeNull();
  });
});
