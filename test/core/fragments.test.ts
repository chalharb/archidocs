import { describe, expect, it } from "vitest";
import { fragmentTrail } from "../../src/core/views/index.ts";
import { DynamicView, FRAGMENT_OPERATORS } from "../../src/schema/workspace.ts";
import { dynamicView } from "../support/views.ts";
import { load, nested } from "../support/fragments.ts";

describe("fragment schema", () => {
  it("has the full UML operator set, one description each", () => {
    expect(Object.keys(FRAGMENT_OPERATORS).sort()).toEqual(["alt", "assert", "break", "consider", "critical", "ignore", "loop", "neg", "opt", "par", "seq", "strict"]);
    for (const { description } of Object.values(FRAGMENT_OPERATORS)) expect(description.length).toBeGreaterThan(10);
  });

  const parse = (steps: unknown[]) => DynamicView.safeParse({ title: "t", steps });
  const s = { from: "a", to: "b" };

  it("takes a list for alt, par, strict and seq, one operand for the others", () => {
    for (const op of ["alt", "par", "strict", "seq"]) {
      expect(parse([{ [op]: [{ steps: [s] }] }]).success).toBe(true);
      expect(parse([{ [op]: { steps: [s] } }]).success).toBe(false);
    }
    for (const op of ["opt", "loop", "break", "critical", "neg", "assert", "ignore", "consider"]) {
      expect(parse([{ [op]: { when: "x", steps: [s] } }]).success).toBe(true);
      expect(parse([{ [op]: [{ steps: [s] }] }]).success).toBe(false);
    }
  });

  it("rejects a fragment with two operators, an unknown key, or no steps", () => {
    expect(parse([{ opt: { steps: [] }, loop: { steps: [] } }]).success).toBe(false);
    expect(parse([{ opt: { steps: [], guard: "x" } }]).success).toBe(false);
    expect(parse([{ opt: { when: "x" } }]).success).toBe(false);
    expect(parse([{ alt: [] }]).success).toBe(false);
  });

  it("allows `else: true` on the last alt operand only, and on no other operator", () => {
    expect(parse([{ alt: [{ when: "a", steps: [s] }, { else: true, steps: [s] }] }]).success).toBe(true);
    const early = parse([{ alt: [{ else: true, steps: [s] }, { when: "a", steps: [s] }] }]);
    expect(early.success).toBe(false);
    expect(early.error?.issues.at(-1)).toMatchObject({ path: ["steps", 0, "alt", 0, "else"], message: "`else` belongs on the last operand of an alt only" });
    expect(parse([{ par: [{ else: true, steps: [s] }] }]).success).toBe(false);
    expect(parse([{ alt: [{ else: true, when: "x", steps: [s] }] }]).success).toBe(false);
  });
});

describe("fragments in a Dynamic View", () => {
  it("numbers every Step in document order and records the fragments each sits in", async () => {
    const { bundle, issues } = await load(nested);
    expect(issues).toEqual([]);
    const view = dynamicView(bundle, "shop:flow")!;
    expect(view.steps.map((x) => [x.n, x.to, x.path.map((p) => `${p.fragment}.${p.operand}`).join(">")])).toEqual([
      [1, "shop:api", ""],
      [2, "shop:cache", "0.0"],
      [3, "shop:db", "0.1"],
      [4, "shop:cache", "1.0>2.0"],
      [5, "shop:db", "1.0>2.1"],
      [6, "shop:api", "1.0"],
      [7, "shop:api", ""],
    ]);
    expect(view.fragments).toEqual([
      { operator: "alt", operands: [{ when: "cache hit", first: 2, last: 2 }, { else: true, first: 3, last: 3 }] },
      { operator: "loop", operands: [{ when: "each page", first: 4, last: 6 }] },
      { operator: "par", parent: 1, operands: [{ first: 4, last: 4 }, { first: 5, last: 5 }] },
    ]);
    expect(view.participants).toEqual(["shop:web", "shop:api", "shop:cache", "shop:db"]);
  });

  it("drops a fragment with no resolved Step, keeping each later Step's position", async () => {
    const { bundle, issues } = await load("- opt:\n    steps:\n      - { from: cache, to: web }\n- { from: web, to: api }");
    expect(issues.map((i) => i.rule)).toEqual(["missing-step"]);
    const view = dynamicView(bundle, "shop:flow")!;
    expect(view.fragments).toEqual([]);
    expect(view.steps.map((x) => x.n)).toEqual([2]);
  });

  it("numbers a Step by its written position, even after a Step that doesn't resolve", async () => {
    const { bundle } = await load("- { from: cache, to: web }\n- { from: web, to: api }\n- { from: api, to: db }");
    expect(dynamicView(bundle, "shop:flow")!.steps.map((x) => x.n)).toEqual([2, 3]);
  });

  it("keeps every written operand, an operand with no resolved Step without a range", async () => {
    const { bundle } = await load("- alt:\n    - when: a\n      steps:\n        - { from: cache, to: web }\n    - else: true\n      steps:\n        - { from: web, to: api }");
    expect(dynamicView(bundle, "shop:flow")!.fragments).toEqual([{ operator: "alt", operands: [{ when: "a" }, { else: true, first: 2, last: 2 }] }]);
  });

  it("counts every written operand in a Step's trail", async () => {
    const { bundle } = await load("- par:\n    - steps:\n        - { from: web, to: api }\n    - steps:\n        - { from: cache, to: web }");
    const view = dynamicView(bundle, "shop:flow")!;
    expect(fragmentTrail(view, view.steps[0]!)).toEqual(["par (branch 1 of 2)"]);
  });

  it("reports a Step problem at its nested position", async () => {
    const { issues } = await load("- { from: web, to: api }\n- alt:\n    - when: x\n      steps:\n        - { from: cache, to: web }");
    expect(issues).toMatchObject([{ rule: "missing-step", line: 10 }]);
  });

  it("reports an unknown element ref at its nested position", async () => {
    const { issues } = await load("- { from: web, to: api }\n- loop:\n    steps:\n      - { from: web, to: nope }");
    expect(issues).toMatchObject([{ rule: "unknown-element", line: 9 }]);
  });

  it("reports schema mistakes inside a fragment at the line they are on", async () => {
    const early = await load("- alt:\n    - else: true\n      steps: []\n    - when: x\n      steps: []");
    expect(early.issues).toMatchObject([{ line: 7, message: expect.stringContaining("`else` belongs on the last operand of an alt only") }]);
    const unknown = await load("- opt:\n    steps:\n      - { from: web, to: api, bogus: 1 }");
    expect(unknown.issues).toMatchObject([{ rule: "unknown-field", line: 8 }]);
    const two = await load("- opt:\n    steps: []\n  loop:\n    steps: []");
    expect(two.issues.length).toBeGreaterThan(0);
    const neither = await load("- { to: api }\n- nothing: 1");
    expect(neither.issues.map((i) => i.rule)).toEqual(["missing-field", "invalid-value"]);
  });

  it("names a nested entry that is neither a Step nor a fragment by its path in the View", async () => {
    const { issues } = await load("- { from: web, to: api }\n- alt:\n    - when: x\n      steps:\n        - nothing: 1");
    expect(issues).toMatchObject([{ rule: "invalid-value", line: 10, message: expect.stringMatching(/^Invalid value for "steps\.1\.alt\.0\.steps\.0": a Step has/) }]);
  });
});
