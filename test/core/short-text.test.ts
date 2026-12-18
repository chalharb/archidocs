import { describe, expect, it } from "vitest";
import { shortText } from "../../src/core/short-text.ts";

describe("shortText", () => {
  it("is the summary when there is one", () => {
    expect(shortText({ summary: "Manages bulk redirects", description: "Something else." })).toBe("Manages bulk redirects");
  });

  it("falls back to the first paragraph of the description", () => {
    expect(shortText({ description: "Takes orders.\n\nA second paragraph." })).toBe("Takes orders.");
  });

  it("collapses whitespace inside the paragraph", () => {
    expect(shortText({ description: "  Takes   orders\n  and\tpayments.  \n" })).toBe("Takes orders and payments.");
  });

  it("removes Markdown from the fallback", () => {
    expect(shortText({ description: "# The *Shop* API\n\nBody" })).toBe("The Shop API");
    expect(shortText({ description: "Uses **Stripe**, __not__ ~~PayPal~~ or _cash_." })).toBe("Uses Stripe, not PayPal or cash.");
    expect(shortText({ description: "See [the runbook](https://x.test/run) and ![logo](a.png)." })).toBe("See the runbook and logo.");
    expect(shortText({ description: "Runs `npm start` on boot." })).toBe("Runs npm start on boot.");
    expect(shortText({ description: "- takes orders\n- * ships them\n1. bills" })).toBe("takes orders ships them bills");
    expect(shortText({ description: "| Port | Use |\n| ---- | :-: |\n| 443 | HTTPS |" })).toBe("Port Use 443 HTTPS");
    expect(shortText({ description: "> Quoted line" })).toBe("Quoted line");
  });

  it("keeps a snake_case word and an arithmetic star", () => {
    expect(shortText({ description: "Reads order_id at 2 * 3 rps." })).toBe("Reads order_id at 2 * 3 rps.");
  });

  it("does not strip Markdown from a summary", () => {
    expect(shortText({ summary: "Uses *stars*", description: "x" })).toBe("Uses *stars*");
  });

  it("is undefined when both fields are empty or absent", () => {
    expect(shortText({})).toBeUndefined();
    expect(shortText({ summary: null, description: null })).toBeUndefined();
    expect(shortText({ summary: "  ", description: "\n\n" })).toBeUndefined();
  });

  it("skips an empty summary for the description", () => {
    expect(shortText({ summary: "", description: "Takes orders." })).toBe("Takes orders.");
  });
});
