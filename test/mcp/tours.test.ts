import { describe, expect, it } from "vitest";
import { landscapeWorkspace } from "../support/fixtures.ts";
import { connect } from "../support/mcp.ts";

const touring = {
  ...landscapeWorkspace,
  "shop/tours.yaml": `tours:
  first-day:
    title: Your first day
    summary: Start here
    description: |
      Where to start.

      More about it.
    stops:
      - place: c1
        title: Everything
        say: The whole shop at once.
      - place: "#/view/c2/checkout?sel=cart"
        say: The cart keeps what you buy.
`,
};

describe("list_tours", () => {
  it("lists every Tour with how many Stops it has", async () => {
    const { call, text } = await connect(touring);
    const result = await call("list_tours");

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      total: 1,
      truncated: false,
      tours: [{ id: "shop:first-day", title: "Your first day", summary: "Start here", description: "Where to start.\n\nMore about it.\n", stops: 2 }],
    });
    expect(text(result)).toBe(["1 Tour.", "- shop:first-day: Your first day (2 Stops)"].join("\n"));
  });
});

describe("get_tour", () => {
  it("returns each Stop with its place, a viewer link to it, its title (the View's when it has none) and its note", async () => {
    const { call, text } = await connect(touring, { viewerUrl: "https://arch.example.com/" });
    const result = await call("get_tour", { id: "shop:first-day" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      id: "shop:first-day",
      project: "shop",
      title: "Your first day",
      summary: "Start here",
      description: "Where to start.\n\nMore about it.\n",
      stops: [
        { n: 1, title: "Everything", place: "#/view/c1", viewerUrl: "https://arch.example.com/#/view/c1?tour=shop:first-day&stop=1", say: "The whole shop at once." },
        { n: 2, title: "Checkout (C2)", place: "#/view/c2/shop:checkout?sel=shop:cart", viewerUrl: "https://arch.example.com/#/view/c2/shop:checkout?sel=shop:cart&tour=shop:first-day&stop=2", say: "The cart keeps what you buy." },
      ],
      source: { file: "archidocs/shop/tours.yaml", line: 2 },
    });
    expect(text(result)).toBe(
      [
        "Your first day (shop:first-day): 2 Stops. Start here",
        "1. Everything: #/view/c1",
        "   The whole shop at once.",
        "2. Checkout (C2): #/view/c2/shop:checkout?sel=shop:cart",
        "   The cart keeps what you buy.",
      ].join("\n"),
    );
  });

  it("gives not_found for an unknown Tour, suggesting the nearest", async () => {
    const { call } = await connect(touring);
    const result = await call("get_tour", { id: "shop:first-dya" });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({ code: "not_found", message: 'No Tour "shop:first-dya".', suggestions: ["shop:first-day"] });
  });
});
