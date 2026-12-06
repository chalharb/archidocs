/**
 * A unified diff of one file, with three lines of context, in the form
 * `git diff` and `patch` read. `before` is null for a new file. Returns ""
 * when nothing changed.
 */
export function unifiedDiff(path: string, before: string | null, after: string): string {
  if (before === after) return "";
  const a = lines(before ?? "");
  const b = lines(after);
  const ops = diffLines(a, b);
  const header = [`--- ${before === null ? "/dev/null" : `a/${path}`}`, `+++ b/${path}`];
  return [...header, ...hunks(ops, 3)].join("\n") + "\n";
}

type Op = { type: " " | "-" | "+"; text: string };

function lines(text: string): string[] {
  if (text === "") return [];
  const all = text.split("\n");
  if (all[all.length - 1] === "") all.pop();
  return all;
}

/** A shortest edit script in linear space (Myers' middle snake); deletions come before insertions within a change. */
function diffLines(a: string[], b: string[]): Op[] {
  const ops: Op[] = [];
  compare(a, b, 0, a.length, 0, b.length, ops);
  const out: Op[] = [];
  let run: Op[] = [];
  for (const op of [...ops, { type: " ", text: "" } as Op]) {
    if (op.type !== " ") {
      run.push(op);
      continue;
    }
    out.push(...run.filter((o) => o.type === "-"), ...run.filter((o) => o.type === "+"), op);
    run = [];
  }
  out.pop();
  return out;
}

function compare(a: string[], b: string[], aLo: number, aHi: number, bLo: number, bHi: number, ops: Op[]): void {
  while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) {
    ops.push({ type: " ", text: a[aLo++]! });
    bLo++;
  }
  const tail = aHi;
  while (aHi > aLo && bHi > bLo && a[aHi - 1] === b[bHi - 1]) {
    aHi--;
    bHi--;
  }
  if (aLo === aHi || bLo === bHi) {
    for (let i = aLo; i < aHi; i++) ops.push({ type: "-", text: a[i]! });
    for (let j = bLo; j < bHi; j++) ops.push({ type: "+", text: b[j]! });
  } else {
    const [x, y] = middleSnake(a, b, aLo, aHi, bLo, bHi);
    compare(a, b, aLo, x, bLo, y, ops);
    compare(a, b, x, aHi, y, bHi, ops);
  }
  for (let i = aHi; i < tail; i++) ops.push({ type: " ", text: a[i]! });
}

/** Where a shortest edit path crosses its middle diagonal: walks forward and backward at once, keeping one row of furthest reaches each. */
function middleSnake(a: string[], b: string[], aLo: number, aHi: number, bLo: number, bHi: number): [number, number] {
  const n = aHi - aLo;
  const m = bHi - bLo;
  const max = Math.ceil((n + m) / 2);
  const forward = new Int32Array(2 * max + 2).fill(-1);
  const backward = new Int32Array(2 * max + 2).fill(-1);
  forward[max + 1] = 0;
  backward[max + 1] = 0;
  const delta = n - m;
  const odd = delta % 2 !== 0;
  // Diagonals that ran off the grid on one side, so later rounds skip them.
  let fStart = 0;
  let fEnd = 0;
  let bStart = 0;
  let bEnd = 0;
  for (let d = 0; d < max; d++) {
    for (let k = -d + fStart; k <= d - fEnd; k += 2) {
      let x = k === -d || (k !== d && forward[max + k - 1]! < forward[max + k + 1]!) ? forward[max + k + 1]! : forward[max + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
        x++;
        y++;
      }
      forward[max + k] = x;
      if (x > n) fEnd += 2;
      else if (y > m) fStart += 2;
      else if (odd) {
        const back = max + delta - k;
        if (back >= 0 && back < backward.length && backward[back]! !== -1 && x >= n - backward[back]!) return [aLo + x, bLo + y];
      }
    }
    for (let k = -d + bStart; k <= d - bEnd; k += 2) {
      let x = k === -d || (k !== d && backward[max + k - 1]! < backward[max + k + 1]!) ? backward[max + k + 1]! : backward[max + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[aHi - x - 1] === b[bHi - y - 1]) {
        x++;
        y++;
      }
      backward[max + k] = x;
      if (x > n) bEnd += 2;
      else if (y > m) bStart += 2;
      else if (!odd) {
        const fwd = max + delta - k;
        const fx = fwd >= 0 && fwd < forward.length ? forward[fwd]! : -1;
        if (fx !== -1 && fx >= n - x) return [aLo + fx, bLo + fx - (fwd - max)];
      }
    }
  }
  return [aHi, bLo];
}

function hunks(ops: Op[], context: number): string[] {
  const out: string[] = [];
  const changed = ops.map((op, k) => (op.type === " " ? -1 : k)).filter((k) => k >= 0);
  let k = 0;
  // Lines of each side before ops[seen], counted once as hunks move forward.
  let seen = 0;
  let oldStart = 0;
  let newStart = 0;
  while (k < changed.length) {
    // Grow the hunk while the next change is within two contexts of the last.
    let last = changed[k]!;
    let next = k + 1;
    while (next < changed.length && changed[next]! - last <= 2 * context) last = changed[next++]!;
    const start = Math.max(0, changed[k]! - context);
    const end = Math.min(ops.length, last + context + 1);
    for (; seen < start; seen++) {
      if (ops[seen]!.type !== "+") oldStart++;
      if (ops[seen]!.type !== "-") newStart++;
    }
    const body = ops.slice(start, end);
    const oldLen = body.filter((o) => o.type !== "+").length;
    const newLen = body.filter((o) => o.type !== "-").length;
    out.push(`@@ -${range(oldStart, oldLen)} +${range(newStart, newLen)} @@`, ...body.map((o) => o.type + o.text));
    k = next;
  }
  return out;
}

const range = (start: number, len: number) => (len === 1 ? `${start + 1}` : `${len === 0 ? start : start + 1},${len}`);
