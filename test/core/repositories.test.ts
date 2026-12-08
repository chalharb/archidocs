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

  describe("overlaps", () => {
    const shop = { "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n" };
    const withRepos = (entries: string, extra: Record<string, string> = {}) => ({
      "workspace.yaml": `teams:\n  core:\n    name: Core\nrepositories:\n${entries}`,
      ...shop,
      ...extra,
    });
    const overlaps = async (files: Record<string, string>) => (await loadWorkspace(files)).issues.filter((i) => i.rule === "overlapping-repository");
    const proj = (dir: string, id: string) => ({ [`${dir}/${id}/project.yaml`]: `id: ${id}\nname: ${id}\nowner: core\n` });

    it("reports two entries that share a folder, at the later one", async () => {
      const found = await overlaps(withRepos("  - path: ../repos/a\n  - path: ../repos/a\n", proj("../repos/a/archidocs", "a")));
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ severity: "error", file: "archidocs/workspace.yaml", line: 6 });
      expect(found[0]!.message).toContain("../repos/a");
    });

    it("reports an entry inside another entry's folder", async () => {
      const found = await overlaps(withRepos("  - path: ../repos/a\n    root: docs\n  - path: ../repos/a/docs/sub\n", { ...proj("../repos/a/docs", "a"), ...proj("../repos/a/docs/sub/archidocs", "b") }));
      expect(found).toHaveLength(1);
      expect(found[0]!.line).toBe(7);
    });

    it("reports an entry inside a Project folder of the Workspace repository", async () => {
      const found = await overlaps(withRepos("  - path: shop/vendored\n", proj("shop/vendored/archidocs", "v")));
      expect(found).toHaveLength(1);
      expect(found[0]!.message).toContain("Project shop");
    });

    it("reports an entry that is the Workspace root", async () => {
      expect(await overlaps(withRepos("  - path: ..\n"))).toHaveLength(1);
    });

    it("does not report separate repositories", async () => {
      expect(await overlaps(withRepos("  - path: ../repos/a\n  - path: ../repos/b\n", { ...proj("../repos/a/archidocs", "a"), ...proj("../repos/b/archidocs", "b") }))).toEqual([]);
    });
  });

  it("names both repositories when two declare the same Project id", async () => {
    const { issues } = await loadWorkspace({
      ...workspace,
      "../repos/ledger/docs/arch/payments/project.yaml": "id: payments\nname: Payments again\nowner: pay\n",
    });
    const dup = issues.filter((i) => i.rule === "duplicate-project-id");
    expect(dup).toHaveLength(1);
    expect(dup[0]!.message).toContain('"../repos/ledger"');
    expect(dup[0]!.message).toContain('"../repos/payments"');
  });

  it("names the Project repository of a file with a dangling reference", async () => {
    const { issues } = await loadWorkspace({
      ...workspace,
      "../repos/payments/archidocs/payments/services.yaml": "services:\n  payments-api:\n    name: Payments API\n    relationships:\n      - to: ledger:nope\n",
    });
    const found = issues.find((i) => i.rule === "unknown-element")!;
    expect(found.file).toBe("repos/payments/archidocs/payments/services.yaml");
    expect(found.message).toContain('Project repository "../repos/payments"');
    const { issues: own } = await loadWorkspace({ ...workspace, "shop/services.yaml": "services:\n  web:\n    name: Web\n    relationships:\n      - to: payments:nope\n" });
    expect(own.find((i) => i.rule === "unknown-element")!.message).not.toContain("Project repository");
  });

  it("names the Project repository of a Dynamic View Step that follows no Relationship", async () => {
    const { issues } = await loadWorkspace({
      ...workspace,
      "../repos/payments/archidocs/payments/views.yaml": "views:\n  dynamic:\n    pay:\n      title: Pay\n      steps:\n        - { from: ledger:ledger-db, to: payments-api }\n",
    });
    expect(issues.find((i) => i.rule === "missing-step")!.message).toContain('Project repository "../repos/payments"');
  });

  it("reads a repository folder inside the Workspace root only through its root, not as Workspace files", async () => {
    const { issues, bundle } = await loadWorkspace({
      "workspace.yaml": "teams:\n  core:\n    name: Core\nrepositories:\n  - path: payments-repo\n",
      "payments-repo/archidocs/payments/project.yaml": "id: payments\nname: Payments\nowner: core\n",
      "payments-repo/deploy/compose.yaml": "services:\n  db:\n    image: postgres\n",
    });
    expect(issues).toEqual([]);
    expect(bundle.projects.map((p) => p.id)).toEqual(["payments"]);
  });

  it("reports a root that climbs out of its repository, and doesn't read it", async () => {
    const { issues, bundle } = await loadWorkspace({
      "workspace.yaml": "teams:\n  core:\n    name: Core\nrepositories:\n  - path: ../repos/a\n    root: ../../..\n",
      "../repos/a/archidocs/a/project.yaml": "id: a\nname: A\nowner: core\n",
    });
    expect(issues.map((i) => [i.rule, i.line])).toEqual([["invalid-value", 6]]);
    expect(bundle.repositories).toEqual([]);
  });

  it("reports a repository folder that holds the Workspace repository, and doesn't read it", async () => {
    const { issues } = await loadWorkspace({
      "workspace.yaml": "teams:\n  core:\n    name: Core\nrepositories:\n  - path: ..\n    root: .\n",
      "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
    });
    expect(issues.map((i) => [i.rule, i.message])).toEqual([["overlapping-repository", 'Project repository ".." overlaps the Workspace repository; no file may be read twice']]);
  });

  it("finds a submodule whose .gitmodules path is quoted, when building history", async () => {
    const files = {
      "workspace.yaml": "teams:\n  core:\n    name: Core\nrepositories:\n  - path: pay repo\n",
      "pay repo/archidocs/pay/project.yaml": "id: pay\nname: Pay\nowner: core\n",
      "../.gitmodules": '[submodule "pay"]\n\tPath = "archidocs/pay repo" ; checked out here\n\turl = https://github.com/acme/pay\n',
    };
    expect((await loadWorkspace(files, { history: true })).issues).toEqual([]);
  });
});
