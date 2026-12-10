import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MESSAGE_STYLES } from "../../src/render/sequence.ts";

const css = readFileSync(new URL("../../viewer/src/styles/dynamic.css", import.meta.url), "utf8");

it("gives every message style but sync an .arc-glyph.arc-step-<style> rule for the Legend glyph", () => {
  // A sync call is the plain base `.arc-glyph` line, so it needs no rule of its own.
  const styled = Object.keys(MESSAGE_STYLES).filter((style) => style !== "sync");
  const missing = styled.filter((style) => !new RegExp(`\\.arc-glyph\\.arc-step-${style}\\b`).test(css));
  expect(missing).toEqual([]);
});
