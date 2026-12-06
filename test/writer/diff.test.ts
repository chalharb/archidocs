import { describe, expect, it } from "vitest";
import { unifiedDiff } from "../../src/writer/diff.ts";

/** Applies a unified diff to `before`'s lines, checking every context and removed line. */
function apply(before: string[], diff: string): string[] {
  const out: string[] = [];
  let i = 0;
  for (const line of diff.split("\n").slice(2, -1)) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
    if (hunk) {
      const start = Number(hunk[1]) - (hunk[2] === "0" ? 0 : 1);
      while (i < start) out.push(before[i++]!);
    } else if (line[0] === "+") out.push(line.slice(1));
    else {
      expect(before[i]).toBe(line.slice(1));
      if (line[0] === " ") out.push(before[i]!);
      i++;
    }
  }
  return [...out, ...before.slice(i)];
}

/** Length of the longest common subsequence, by the full table: the yardstick for a shortest diff. */
function lcs(a: string[], b: string[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    for (let j = 0; j < b.length; j++) next.push(x === b[j] ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!));
    row = next;
  }
  return row[b.length]!;
}

describe("unifiedDiff", () => {
  it("produces a shortest diff that applies, for random line lists", () => {
    let seed = 7;
    const random = (k: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % k;
    for (let t = 0; t < 2000; t++) {
      const alphabet = 1 + random(5);
      const a = Array.from({ length: random(25) }, () => `x${random(alphabet)}`);
      const b = Array.from({ length: random(25) }, () => `x${random(alphabet)}`);
      const diff = unifiedDiff("f", a.map((l) => `${l}\n`).join(""), b.map((l) => `${l}\n`).join(""));
      expect(apply(a, diff)).toEqual(b);
      const edits = diff.split("\n").filter((l) => /^[-+](?![-+]{2} )/.test(l)).length;
      expect(edits).toBe(a.length + b.length - 2 * lcs(a, b));
    }
  });
});
