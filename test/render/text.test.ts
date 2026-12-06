import { describe, expect, it } from "vitest";
import { textWidth, wrap } from "../../src/render/text.ts";

describe("wrap", () => {
  it("breaks a two-word name between the words, not inside the first", () => {
    const max = textWidth("Reconciliation", 13, 700);
    expect(wrap("Payments Reconciliation", 13, max, 700)).toEqual(["Payments", "Reconciliation"]);
  });

  it("breaks one word too long for a line inside the word", () => {
    const [first, rest] = wrap("Reconciliation", 13, textWidth("Recon", 13, 700), 700);
    expect(first + rest).toBe("Reconciliation");
    expect(first.length).toBeGreaterThan(0);
  });
});
