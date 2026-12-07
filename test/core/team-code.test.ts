import { describe, expect, it } from "vitest";
import { teamStyles } from "../../src/render/index.ts";
import { base } from "../../src/core/rules/examples.ts";
import { loadWorkspace } from "../support/workspace.ts";

const teams = (yaml: string) => loadWorkspace({ ...base, "workspace.yaml": `teams:\n  core:\n    name: Core\n${yaml}` });

describe("a Team's code", () => {
  it("is the author's `code` when set, else made from the name", async () => {
    const { bundle, issues } = await teams("  pay:\n    name: Payment Services\n    code: PAY\n  ops:\n    name: Operations Team\n");
    expect(issues).toEqual([]);
    expect([...teamStyles(bundle)].map(([id, s]) => [id, s.code])).toEqual([["core", "COR"], ["ops", "OT"], ["pay", "PAY"]]);
  });

  it.each(["pay", "PAYS", "P-Y", ""])("rejects %j", async (code) => {
    const { issues } = await teams(`  pay:\n    name: Pay\n    code: "${code}"\n`);
    expect(issues.map((i) => i.rule)).toEqual(["invalid-value"]);
  });

  it("warns at the later Team when two share a code, auto or custom", async () => {
    const { issues } = await teams("  payments:\n    name: Payments\n  payroll:\n    name: Payroll\n  pr:\n    name: Other\n    code: COR\n");
    expect(issues.filter((i) => i.rule === "duplicate-team-code").map((i) => [i.severity, i.message])).toEqual([
      ["warning", 'Team "payroll" has the same code "PAY" as Team "payments"'],
      ["warning", 'Team "pr" has the same code "COR" as Team "core"'],
    ]);
  });
});
