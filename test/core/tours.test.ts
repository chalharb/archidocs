import { describe, expect, it } from "vitest";
import { landscapeWorkspace } from "../support/fixtures.ts";
import { loadWorkspace, type Files } from "../support/workspace.ts";

/** The landscape fixture plus `tours:` in the shop Project, given as YAML under it. */
const withTours = (tours: string): Files => ({
  ...landscapeWorkspace,
  "shop/tours.yaml": `tours:\n${tours.replace(/^/gm, "  ")}\n`,
});

/** One Tour `t` whose only Stop goes to `place`. */
const oneStop = (place: string) => withTours(`t:\n  title: T\n  stops:\n    - place: "${place}"\n      say: Look.`);

describe("Tours", () => {
  it("are in the Bundle with qualified ids, each Stop's place written as the viewer links it", async () => {
    const { bundle, issues } = await loadWorkspace(
      withTours(`first-day:
  title: Your first day
  description: Where to start.
  stops:
    - place: c1
      say: Everything **at once**.
    - place: "#/view/c2/checkout?sel=cart&impact=payments:payments-api&way=upstream"
      title: What the cart needs
      say: Follow the arrows.`),
    );

    expect(issues).toEqual([]);
    expect(bundle.tours).toEqual([
      {
        id: "shop:first-day",
        project: "shop",
        title: "Your first day",
        summary: null,
        description: "Where to start.",
        stops: [
          { place: "#/view/c1", title: null, say: "Everything **at once**." },
          { place: "#/view/c2/shop:checkout?sel=shop:cart&impact=payments:payments-api&way=upstream", title: "What the cart needs", say: "Follow the arrows." },
        ],
        source: { file: "archidocs/shop/tours.yaml", line: 2 },
      },
    ]);
  });

  it("must have a title and at least one Stop, and each Stop something to say", async () => {
    const { issues } = await loadWorkspace(withTours("t:\n  stops: []\nu:\n  title: U\n  stops:\n    - place: c1"));

    expect(issues.map((i) => [i.rule, i.line])).toEqual([
      ["missing-field", 2],
      ["invalid-value", 3],
      ["missing-field", 7],
    ]);
  });

  it.each([
    ["#/c2", 'Stop 1 of Tour "t" has place "#/c2", which isn\'t a viewer link: write `#/view/<view-id>`, with any query after a `?`'],
    ["#/view/c4/web", 'Stop 1 of Tour "t" names View "c4/web", which is no View id: use `c1`, `c2`, `c2/<system>`, `c3/<service>`, `infrastructure/<environment>`, `networking/<environment>` or a Saved View\'s id'],
    ["#/view/c2?zoom=2", 'Stop 1 of Tour "t" has parameter "zoom", which the viewer doesn\'t read'],
    ["https://docs.example.com/#/view/c2", 'Stop 1 of Tour "t" has place "https://docs.example.com/#/view/c2", a whole URL: keep only the part from `#`, here "#/view/c2"'],
  ])("reports a place %s that the viewer can't read", async (place, message) => {
    const { issues } = await loadWorkspace(oneStop(place));

    expect(issues).toEqual([{ file: "archidocs/shop/tours.yaml", line: 5, column: 16, rule: "invalid-stop-place", severity: "error", message }]);
  });

  it.each([
    ["#/view/c2?sel=crt", 'Stop 1 of Tour "t" names unknown Element "shop:crt"; did you mean "shop:cart"?'],
    ["#/view/c2/chekout", 'Stop 1 of Tour "t" names unknown View "c2/shop:chekout"; did you mean "c2/shop:checkout"?'],
    ["#/view/c2?team=payment-team", 'Stop 1 of Tour "t" names unknown Team "payment-team"; did you mean "payments-team"?'],
    ["#/view/c2?rel=web,crt", 'Stop 1 of Tour "t" names unknown Element "shop:crt"; did you mean "shop:cart"?'],
    ["#/view/c2?picks=crt", 'Stop 1 of Tour "t" names unknown Element "shop:crt"; did you mean "shop:cart"?'],
    ["#/view/c2?impact=payments:payment-api", 'Stop 1 of Tour "t" names unknown Element "payments:payment-api"; did you mean "payments:payments-api"?'],
  ])("reports a place %s that names something the Model doesn't have", async (place, message) => {
    const { issues } = await loadWorkspace(oneStop(place));

    expect(issues).toEqual([{ file: "archidocs/shop/tours.yaml", line: 5, column: 16, rule: "unknown-stop-place", severity: "error", message }]);
  });

  it("reports a Tour id repeated in a Project across files, keeping the first", async () => {
    const { bundle, issues } = await loadWorkspace({
      ...oneStop("c1"),
      "shop/more-tours.yaml": "tours:\n  t:\n    title: T again\n    stops:\n      - place: c2\n        say: Again.\n",
    });

    expect(issues).toEqual([
      { file: "archidocs/shop/tours.yaml", line: 2, column: 3, rule: "duplicate-tour-id", severity: "error", message: 'Tour id "t" is already used in Project "shop"', duplicateOf: { file: "archidocs/shop/more-tours.yaml", line: 2 } },
    ]);
    expect(bundle.tours.map((t) => t.title)).toEqual(["T again"]);
  });
});
