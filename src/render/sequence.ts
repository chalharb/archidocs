import type { ResolvedDynamicView, ResolvedStep } from "../core/views/index.ts";
import type { FragmentOperator } from "../schema/workspace.ts";
import { textWidth } from "./text.ts";

/** How a message is drawn: sync is solid with a filled head, async solid with an open head, return dashed with an open head. */
export type MessageStyle = "sync" | "async" | "return";

/**
 * One arrow of a sequence chart: a whole Step, or with brokers shown one leg
 * of an event Step. `key` is the Step's number, or `na` / `nb` for the
 * publish and deliver legs; both legs keep the Step's `n`.
 */
export interface SequenceMessage {
  key: string;
  n: number;
  leg?: "a" | "b";
  from: string;
  to: string;
  style: MessageStyle;
  /** The Step's description. */
  label: string;
  /** For an event Step: the broker it runs via, and its channel. */
  via?: string;
  channel?: string;
  note?: string;
  step: ResolvedStep;
}

/** Sizes the sequence layout works in, shared by the renderer and the viewer. */
export const SEQUENCE = {
  /** Height of the participant headers at the top. */
  header: 60,
  /** Gap between the top of the first row and the headers. */
  firstRow: 34,
  /** Least space between two neighbouring headers. */
  columnGap: 40,
  /** Space beside a label inside its arrow's span: the badge and the gaps. */
  labelPad: 56,
  rowHeight: 46,
  /** Extra height for each line under an arrow (the via line, the note). */
  lineHeight: 16,
  /** Activation bar width. */
  bar: 10,
  nameSize: 13,
  labelSize: 12,
  subSize: 11,
  /**
   * Room in a header beside its name: the border, padding, the gaps either
   * side of the name, and the widest Team code tile (three capitals). Headers
   * have no maximum width, so a name is never cut.
   */
  headerPad: 88,
  /** Height of a frame's top: the operator tag and the first guard. */
  frameHead: 24,
  /** Height added where a later operand starts: its guard under the dashed separator. */
  operandHead: 22,
  /** Space under a frame's last row. */
  frameFoot: 8,
  /** Space above a frame, so frames that follow one another don't touch. */
  frameGap: 6,
  /** How far a frame reaches past the lifelines it covers; each frame it holds adds `frameInset` to that. */
  framePad: 18,
  frameInset: 10,
  /** The operator tag's height, and the space around the text in it and in a guard. */
  tagHeight: 18,
  tagPad: 8,
  minColumn: 116,
  margin: 24,
} as const;

export interface SequenceColumn {
  id: string;
  /** The lifeline's x. */
  x: number;
  /** The header's width. */
  width: number;
}

export interface SequenceRow extends SequenceMessage {
  /** Top of the row's band. */
  top: number;
  /** The arrow's y. */
  y: number;
  height: number;
  /** Where the arrow starts (at `from`) and ends (at `to`), on a lifeline or the edge of an activation bar. */
  x1: number;
  x2: number;
  /** The widest line of the label, at its size. */
  labelWidth: number;
}

/** A participant busy with a sync call, from the call's arrow to its return's; `depth` counts the bars it nests in. */
export interface Activation {
  participant: string;
  top: number;
  bottom: number;
  depth: number;
}

/** One operand of a frame: where it starts (the frame's top, or its dashed separator) and its guard text, `[cache hit]` or `[else]`. */
export interface SequenceFrameOperand {
  /** The operand's top: the frame's own top for the first operand, else the y of its separator. */
  top: number;
  guard?: string;
  /** The guard's text width, for the plate behind it. */
  guardWidth?: number;
}

/** A fragment's frame, a rectangle around the rows of its operands. Frames nest: a frame lies inside its parent with `frameInset` to spare. */
export interface SequenceFrame {
  /** The index in the View's `fragments`. */
  fragment: number;
  operator: FragmentOperator;
  /** 0 at the top level. */
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The operator tag's width. */
  tagWidth: number;
  operands: SequenceFrameOperand[];
}

export interface SequenceLayout {
  columns: SequenceColumn[];
  rows: SequenceRow[];
  activations: Activation[];
  /** The fragments' frames, outermost first. */
  frames: SequenceFrame[];
  width: number;
  height: number;
}

export interface SequenceOptions {
  /** Shows each event Step as two legs through its broker's lifeline. */
  brokers?: boolean;
}

/**
 * The arrows of a Dynamic View in order: one per Step, or with `brokers` a
 * publish leg `na` (publisher → broker) and a deliver leg `nb` (broker →
 * subscriber) per event Step. A fan-out's publish legs aren't merged.
 */
export function sequenceMessages(view: ResolvedDynamicView, { brokers = false }: SequenceOptions = {}): SequenceMessage[] {
  return view.steps.flatMap((step): SequenceMessage[] => {
    const base = {
      n: step.n,
      label: step.description,
      ...(step.via === undefined ? {} : { via: step.via }),
      ...(step.channel === undefined ? {} : { channel: step.channel }),
      ...(step.note === undefined ? {} : { note: step.note }),
      step,
    };
    const style: MessageStyle = step.kind === "return" ? "return" : step.interaction;
    if (!brokers || step.kind !== "event" || step.via === undefined) return [{ ...base, key: String(step.n), from: step.from, to: step.to, style }];
    return [
      { ...base, key: `${step.n}a`, leg: "a", from: step.from, to: step.via, style },
      { ...base, key: `${step.n}b`, leg: "b", from: step.via, to: step.to, style },
    ];
  });
}

/** The participants as columns: with brokers, each broker not already a participant goes right after the publisher of its first event Step. */
export function sequenceParticipants(view: ResolvedDynamicView, { brokers = false }: SequenceOptions = {}): string[] {
  const ids = [...view.participants];
  if (!brokers) return ids;
  for (const step of view.steps) {
    if (step.kind !== "event" || step.via === undefined || ids.includes(step.via)) continue;
    ids.splice(ids.indexOf(step.from) + 1, 0, step.via);
  }
  return ids;
}

/** The text under an arrow: the broker and channel of an event Step drawn whole. */
export const viaLine = (m: SequenceMessage, name: (id: string) => string): string | undefined =>
  m.via === undefined || m.leg !== undefined ? undefined : ["via " + name(m.via), ...(m.channel === undefined ? [] : [m.channel])].join(" · ");

/**
 * Lays out a Dynamic View as a sequence chart, as a pure function: one row
 * per message, one column per participant in order, and each lifeline's x
 * from one longest-path pass over lower bounds (its left neighbour's header,
 * and the label of each arrow that ends at it), so no solver is needed.
 */
export function layoutSequence(view: ResolvedDynamicView, options: SequenceOptions & { name: (id: string) => string }): SequenceLayout {
  const S = SEQUENCE;
  const messages = sequenceMessages(view, options);
  const ids = sequenceParticipants(view, options);
  const index = new Map(ids.map((id, i) => [id, i]));
  const widths = ids.map((id) => Math.max(S.minColumn, textWidth(options.name(id), S.nameSize, 700) + S.headerPad));

  const labelWidths = messages.map((m) => {
    const via = viaLine(m, options.name);
    return Math.max(textWidth(m.label, S.labelSize), via ? textWidth(via, S.subSize) : 0, m.note ? textWidth(m.note, S.subSize) : 0);
  });
  // Lower bounds on each column's x from the arrows ending at it, keyed by the right-hand column.
  const bounds: { left: number; gap: number }[][] = ids.map(() => []);
  messages.forEach((m, i) => {
    const [a, b] = [index.get(m.from)!, index.get(m.to)!];
    if (a !== b) bounds[Math.max(a, b)]!.push({ left: Math.min(a, b), gap: labelWidths[i]! + S.labelPad });
  });
  // A frame reaches `framePad` past its columns, and `frameInset` past each frame inside it; the first column leaves room for the deepest.
  const level = new Map<number, number>();
  for (let f = view.fragments.length - 1; f >= 0; f--) {
    const fragment = view.fragments[f]!;
    level.set(f, Math.max(level.get(f) ?? 0, 0));
    if (fragment.parent !== undefined) level.set(fragment.parent, Math.max(level.get(fragment.parent) ?? 0, level.get(f)! + 1));
  }
  const framePad = S.framePad + S.frameInset * Math.max(0, ...level.values());
  const xs: number[] = [];
  ids.forEach((_, j) => {
    let x = j === 0 ? Math.max(S.margin + widths[0]! / 2, framePad + 4) : xs[j - 1]! + widths[j - 1]! / 2 + widths[j]! / 2 + S.columnGap;
    for (const b of bounds[j]!) x = Math.max(x, xs[b.left]! + b.gap);
    xs.push(x);
  });
  const columns = ids.map((id, i) => ({ id, x: xs[i]!, width: widths[i]! }));

  // y: one band per message, taller for each line under the arrow, with room where a frame opens, a later operand starts, or a frame closes.
  const spans = view.fragments.map((fragment) =>
    fragment.operands.map((o) => ({ first: messages.findIndex((m) => m.n === o.first), last: messages.findLastIndex((m) => m.n === o.last) })),
  );
  const frameTop: number[] = [];
  const frameBottom: number[] = [];
  const operandTop: number[][] = view.fragments.map(() => []);
  let cursor = S.header + S.firstRow;
  const bands = messages.map((m, i) => {
    view.fragments.forEach((_, f) => {
      spans[f]!.forEach((span, j) => {
        if (span.first !== i) return;
        if (j === 0) {
          cursor += S.frameGap;
          frameTop[f] = cursor;
          cursor += S.frameHead;
        } else cursor += S.operandHead;
        operandTop[f]![j] = j === 0 ? frameTop[f]! : cursor - S.operandHead;
      });
    });
    const lines = (viaLine(m, options.name) ? 1 : 0) + (m.note ? 1 : 0);
    const band = { top: cursor, y: cursor + 26, height: S.rowHeight + lines * S.lineHeight };
    cursor += band.height;
    for (let f = view.fragments.length - 1; f >= 0; f--) {
      if (spans[f]!.at(-1)!.last !== i) continue;
      cursor += S.frameFoot;
      frameBottom[f] = cursor;
    }
    return band;
  });

  // Activation bars: a sync call opens one on its callee; the return from it closes the latest still open.
  const open = new Map<string, { top: number; depth: number }[]>();
  const activations: Activation[] = [];
  const lastSend = new Map<string, number>();
  messages.forEach((m, i) => lastSend.set(m.from, bands[i]!.y));
  messages.forEach((m, i) => {
    const y = bands[i]!.y;
    if (m.style === "return") {
      const bar = open.get(m.from)?.pop();
      if (bar) activations.push({ participant: m.from, top: bar.top, bottom: y, depth: bar.depth });
    } else if (m.style === "sync") {
      const stack = open.get(m.to) ?? [];
      stack.push({ top: y, depth: stack.length });
      open.set(m.to, stack);
    }
  });
  // A call never returned stays busy until the callee's last send, and at least a short stub.
  for (const [participant, stack] of open)
    for (const bar of stack) activations.push({ participant, top: bar.top, bottom: Math.max(bar.top + 18, lastSend.get(participant) ?? 0), depth: bar.depth });
  activations.sort((a, b) => a.top - b.top || a.participant.localeCompare(b.participant));

  /** Where an arrow meets a participant at y: the edge of its deepest open bar on the arrow's side, else its lifeline. */
  const edgeAt = (id: string, y: number, side: "left" | "right") => {
    const x = xs[index.get(id)!]!;
    const busy = activations.filter((a) => a.participant === id && a.top <= y && y <= a.bottom);
    if (busy.length === 0) return x;
    const depth = Math.max(...busy.map((a) => a.depth));
    return side === "left" ? x - S.bar / 2 : x + S.bar / 2 + (depth * S.bar) / 2;
  };

  const rows = messages.map((m, i): SequenceRow => {
    const { top, y, height } = bands[i]!;
    const rightward = xs[index.get(m.to)!]! > xs[index.get(m.from)!]!;
    return { ...m, top, y, height, x1: edgeAt(m.from, y, rightward ? "right" : "left"), x2: edgeAt(m.to, y, rightward ? "left" : "right"), labelWidth: labelWidths[i]! };
  });

  // Frames: the columns a fragment's messages touch, widened by its reach and by whatever frames lie inside it, and by its tag and guards.
  const textOf = (guard: string | undefined) => (guard === undefined ? 0 : textWidth(guard, S.subSize));
  const frames: SequenceFrame[] = [];
  const operandsOf = (f: number): SequenceFrameOperand[] =>
    view.fragments[f]!.operands.map((o, j) => {
      const guard = o.else ? "[else]" : o.when === undefined ? undefined : `[${o.when}]`;
      return { top: operandTop[f]![j]!, ...(guard === undefined ? {} : { guard, guardWidth: textWidth(guard, S.subSize) }) };
    });
  const extent: { left: number; right: number }[] = [];
  const depthOf = (f: number): number => (view.fragments[f]!.parent === undefined ? 0 : depthOf(view.fragments[f]!.parent!) + 1);
  for (let f = view.fragments.length - 1; f >= 0; f--) {
    const fragment = view.fragments[f]!;
    const touched = messages.filter((m) => m.n >= fragment.operands[0]!.first && m.n <= fragment.operands.at(-1)!.last).flatMap((m) => [xs[index.get(m.from)!]!, xs[index.get(m.to)!]!]);
    const inner = extent.filter((_, g) => view.fragments[g]?.parent === f);
    const left = Math.min(Math.min(...touched) - S.framePad, ...inner.map((e) => e.left - S.frameInset));
    const operands = operandsOf(f);
    const tagWidth = textWidth(fragment.operator, S.subSize, 700) + 2 * S.tagPad;
    const needed = operands.map((o, j) => (j === 0 ? tagWidth + S.tagPad : S.tagPad) + textOf(o.guard) + 2 * S.tagPad);
    const right = Math.max(Math.max(...touched) + S.framePad, ...inner.map((e) => e.right + S.frameInset), left + Math.max(...needed));
    extent[f] = { left, right };
  }
  view.fragments.forEach((fragment, f) => {
    const { left, right } = extent[f]!;
    frames.push({ fragment: f, operator: fragment.operator, depth: depthOf(f), x: left, y: frameTop[f]!, width: right - left, height: frameBottom[f]! - frameTop[f]!, tagWidth: textWidth(fragment.operator, S.subSize, 700) + 2 * S.tagPad, operands: operandsOf(f) });
  });

  const last = columns.at(-1);
  const right = Math.max(last ? last.x + last.width / 2 : 0, ...frames.map((fr) => fr.x + fr.width));
  return { columns, rows, activations, frames, width: last ? right + S.margin : 2 * S.margin, height: cursor + 30 };
}
