import { shortText } from "../short-text.ts";
import type { Bundle, BundleDynamicView, BundleElement, BundleRelationship, BundleStep, BundleStepEntry } from "../../schema/bundle.ts";
import { operandPath, type FragmentOperator } from "../../schema/workspace.ts";
import { within } from "../query.ts";
import { ModelIndex } from "../model-index.ts";
import { formatViewId } from "./ids.ts";

/** How a Step reads: a consumer calling its provider, the provider's reply, or an event a publisher sends one subscriber. */
export type StepKind = "call" | "return" | "event";

/**
 * One Step resolved to the Relationship it takes. `from` and `to` are as
 * drawn: for an event, publisher → subscriber, while `relationship` is the
 * stored subscriber → publisher subscription. `via` and `channel` are copied
 * from the Relationship when it has them.
 */
export interface ResolvedStep {
  /** The Step's position in the View, from 1. */
  n: number;
  kind: StepKind;
  from: string;
  to: string;
  relationship: BundleRelationship;
  interaction: BundleRelationship["interaction"];
  via?: string;
  channel?: string;
  /** The arrow's label: the Step's summary, else its description's short text, else the channel for an event, else the Relationship's short text. */
  description: string;
  /** The Step's own `summary`, when it has one. */
  summary?: string;
  /** The Step's own `description`, the full write-up, when it has one. */
  fullDescription?: string;
  note?: string;
  /** The fragments and operands the Step sits in, outermost first; empty at the top level. */
  path: FragmentPathEntry[];
}

/** One fragment a Step sits in: its index in the View's `fragments`, and which of its operands. */
export interface FragmentPathEntry {
  fragment: number;
  operand: number;
}

/**
 * One operand of a resolved fragment: its guard, and the resolved Steps it
 * holds as the range `first`..`last` of Step numbers (inclusive), nested
 * fragments' Steps included. An operand holding no resolved Step has no range.
 */
export interface ResolvedOperand {
  when?: string;
  else?: true;
  first?: number;
  last?: number;
}

/** A fragment resolved, with every operand as written. Listed in document order, so a fragment comes before the ones inside it; one holding no resolved Step is left out. */
export interface ResolvedFragment {
  operator: FragmentOperator;
  /** The index in `fragments` of the fragment this one sits in, if any. */
  parent?: number;
  operands: ResolvedOperand[];
}

/** A Dynamic View resolved: its participants in drawing order and the Steps that resolve, numbered by position. */
export interface ResolvedDynamicView {
  id: string;
  kind: "dynamic";
  title: string;
  participants: string[];
  /** The Steps in document order, through every fragment, numbered from 1. */
  steps: ResolvedStep[];
  fragments: ResolvedFragment[];
}

/**
 * Where a Step sits, outermost fragment first, each as `alt [cache hit]`, `alt else`
 * or `par (branch 2 of 3)`: the operator, then the operand's guard or, when it has none
 * and the fragment has several operands, its place among them. Empty at the top level.
 */
export function fragmentTrail(view: ResolvedDynamicView, step: ResolvedStep): string[] {
  return step.path.map(({ fragment, operand }) => {
    const f = view.fragments[fragment]!;
    const o = f.operands[operand]!;
    const guard = o.else ? "else" : o.when !== undefined ? `[${o.when}]` : f.operands.length > 1 ? `(branch ${operand + 1} of ${f.operands.length})` : "";
    return guard === "" ? f.operator : `${f.operator} ${guard}`;
  });
}

/** A problem `check` reports about a Dynamic View, at a path relative to the View. */
export interface DynamicProblem {
  rule: "missing-step" | "ambiguous-step" | "return-without-relationship" | "return-on-async" | "return-on-bidirectional" | "ancestor-descendant-participants";
  at: (string | number)[];
  message: string;
}

export interface DynamicResolution {
  view: ResolvedDynamicView;
  problems: DynamicProblem[];
}

const kindName: Record<BundleElement["kind"], string> = { person: "Person", system: "System", service: "Service", component: "Component" };

const nameOf = (r: BundleRelationship) => r.id ?? `${r.from} → ${r.to}`;
const names = (rs: BundleRelationship[]) => rs.map(nameOf).join(", ");

/**
 * Resolves a Dynamic View's Steps against the Model. Each Step's ends may be
 * any Elements; a Relationship between their descendants (a derived edge)
 * counts as between them.
 * - A non-return Step collects the forward Relationships `from` → `to`
 *   without `via` (calls) and the `via` subscriptions `to` → `from` (events).
 *   Exactly one match is the Step; more is ambiguous unless `relationship`
 *   names one.
 * - A bidirectional Relationship also matches a non-return Step the other way,
 *   server → client.
 * - A return Step needs a Relationship `to` → `from`, and it must be sync.
 * Steps naming an unknown Element, or an Element and its own ancestor, are
 * left out without a Step problem (`unknown-element` and
 * `ancestor-descendant-participants` report them).
 */
export function resolveDynamic(bundle: Bundle, def: BundleDynamicView): DynamicResolution {
  const byId = new Map(bundle.elements.map((e) => [e.id, e]));
  const under = within(bundle);
  const problems: DynamicProblem[] = [];
  const steps: ResolvedStep[] = [];
  const fragments: ResolvedFragment[] = [];
  const written: { step: BundleStep; at: (string | number)[] }[] = [];

  /** Resolves the entries of one list into `steps` and `fragments`, depth first so each Step's number is its written position. */
  const walk = (entries: BundleStepEntry[], base: (string | number)[], path: FragmentPathEntry[], parent: number | undefined) => {
    entries.forEach((entry, index) => {
      const at = [...base, index];
      if ("from" in entry) {
        written.push({ step: entry, at });
        const result = resolveStep(bundle, entry, under, byId);
        if (result === undefined) return;
        if ("rule" in result) problems.push({ rule: result.rule, at, message: result.message });
        else steps.push(toStep(written.length, entry, result.kind, result.relationship, path));
        return;
      }
      // The fragment takes its place now; it is taken out again if nothing inside it resolves.
      const id = fragments.length;
      const fragment: ResolvedFragment = { operator: entry.operator, ...(parent === undefined ? {} : { parent }), operands: [] };
      fragments.push(fragment);
      const firstStep = steps.length;
      entry.operands.forEach((operand, j) => {
        const before = steps.length;
        walk(operand.steps, [...at, ...operandPath(entry.operator, j), "steps"], [...path, { fragment: id, operand: j }], id);
        fragment.operands.push({
          ...(operand.when === null ? {} : { when: operand.when }),
          ...(operand.else ? { else: true as const } : {}),
          ...(steps.length === before ? {} : { first: steps[before]!.n, last: steps.at(-1)!.n }),
        });
      });
      if (steps.length === firstStep) fragments.splice(id);
    });
  };
  walk(def.steps, ["steps"], [], undefined);

  // Participants in the order they first appear: the fixed list first, then each Step's ends.
  const appearances: { id: string; at: (string | number)[] }[] = [
    ...(def.participants ?? []).map((id, i) => ({ id, at: ["participants", i] })),
    ...written.flatMap(({ step, at }) => (["from", "to"] as const).map((end) => ({ id: step[end], at: [...at, end] }))),
  ].filter((a) => byId.has(a.id));
  const first = new Map<string, (string | number)[]>();
  for (const a of appearances) if (!first.has(a.id)) first.set(a.id, a.at);
  const participants = [...first.keys()];

  // An ancestor and its descendant both taking part is reported once, where the later of the two first appears.
  participants.forEach((later, j) => {
    for (const earlier of participants.slice(0, j)) {
      const [ancestor, descendant] = under(later, earlier) ? [earlier, later] : under(earlier, later) ? [later, earlier] : [];
      if (ancestor === undefined || descendant === undefined) continue;
      problems.push({
        rule: "ancestor-descendant-participants",
        at: first.get(later)!,
        message: `${kindName[byId.get(ancestor)!.kind]} "${ancestor}" and its descendant "${descendant}" are both participants`,
      });
    }
  });

  return { view: { id: def.id, kind: "dynamic", title: def.title, participants, steps, fragments }, problems };
}

/** Whether an Element takes part in a Dynamic View: as a participant, or as the broker an event Step runs via. */
export function takesPart(view: ResolvedDynamicView, element: string): boolean {
  return view.participants.includes(element) || view.steps.some((s) => s.via === element);
}

/** Why a return over each Interaction is refused; sync, the only one a reply goes over, is null. Keyed so a new Interaction has to choose. */
const NO_RETURN: Record<BundleRelationship["interaction"], { rule: "return-on-async" | "return-on-bidirectional"; message: (name: string) => string } | null> = {
  sync: null,
  async: { rule: "return-on-async", message: (name) => `Relationship "${name}" is async, so it has no return; model a callback as its own Relationship` },
  bidirectional: { rule: "return-on-bidirectional", message: (name) => `Relationship "${name}" is bidirectional, so a Step over it goes either way and has no return; remove \`return: true\`` },
};

type StepResult = { kind: StepKind; relationship: BundleRelationship } | { rule: DynamicProblem["rule"]; message: string } | undefined;

function resolveStep(bundle: Bundle, s: BundleStep, under: (id: string, root: string) => boolean, byId: Map<string, BundleElement>): StepResult {
  const { from, to } = s;
  if (!byId.has(from) || !byId.has(to)) return undefined;
  if (from === to) return { rule: "missing-step", message: `A Step goes from one Element to another, not from "${from}" to itself` };
  if (under(from, to) || under(to, from)) return undefined;
  const named = s.relationship === null ? undefined : bundle.relationships.filter((r) => r.id === s.relationship);
  if (named !== undefined && named.length === 0) return { rule: "missing-step", message: `No Relationship "${s.relationship}"` };

  if (s.return) {
    // A bidirectional Relationship matches either way, so a return over one, when nothing plainer matches, is refused rather than "missing".
    const opposite = bundle.relationships.filter((r) => (under(r.from, to) && under(r.to, from)) || (r.interaction === "bidirectional" && under(r.from, from) && under(r.to, to)));
    const plain = opposite.filter((r) => r.interaction !== "bidirectional");
    const pick = pickOne(named === undefined && plain.length > 0 ? plain : opposite, named, s, () => ({ rule: "return-without-relationship", message: `A return from "${from}" to "${to}" needs a Relationship from "${to}" to "${from}"` }), (n) => `${n} Relationships match the return "${from}" → "${to}"`);
    if (!("relationship" in pick)) return pick;
    const refusal = NO_RETURN[pick.relationship.interaction];
    if (refusal !== null) return { rule: refusal.rule, message: refusal.message(nameOf(pick.relationship)) };
    return { kind: "return", relationship: pick.relationship };
  }

  const calls = bundle.relationships.filter((r) => r.via === null && under(r.from, from) && under(r.to, to));
  const events = bundle.relationships.filter((r) => r.via !== null && under(r.from, to) && under(r.to, from));
  const backwards = bundle.relationships.filter((r) => r.interaction === "bidirectional" && under(r.from, to) && under(r.to, from));
  if (named === undefined && calls.length > 0 && events.length > 0) {
    return { rule: "ambiguous-step", message: `"${from}" → "${to}" matches both a call (${names(calls)}) and an event (${names(events)}); name one with \`relationship\`` };
  }
  const pick = pickOne([...calls, ...events, ...backwards], named, s, () => ({ rule: "missing-step", message: `No Relationship from "${from}" to "${to}", nor a \`via\` subscription of "${to}" to it` }), (n) => `${n} Relationships match "${from}" → "${to}"`);
  if (!("relationship" in pick)) return pick;
  return { kind: events.includes(pick.relationship) ? "event" : "call", relationship: pick.relationship };
}

/** The one candidate a Step takes: the named one if it is a candidate, else the only candidate. */
function pickOne(
  candidates: BundleRelationship[],
  named: BundleRelationship[] | undefined,
  s: BundleStep,
  none: () => { rule: DynamicProblem["rule"]; message: string },
  several: (n: number) => string,
): { relationship: BundleRelationship } | { rule: DynamicProblem["rule"]; message: string } {
  if (named !== undefined) {
    const hit = candidates.find((r) => named.includes(r));
    const [a, b] = s.return ? [s.to, s.from] : [s.from, s.to];
    return hit ? { relationship: hit } : { rule: "missing-step", message: `Relationship "${s.relationship}" doesn't connect "${a}" to "${b}"` };
  }
  if (candidates.length === 0) return none();
  if (candidates.length > 1) return { rule: "ambiguous-step", message: `${several(candidates.length)} (${names(candidates)}); name one with \`relationship\`` };
  return { relationship: candidates[0]! };
}

function toStep(n: number, s: BundleStep, kind: StepKind, r: BundleRelationship, path: FragmentPathEntry[]): ResolvedStep {
  const text = shortText(r);
  const label = kind === "event" ? (r.channel ?? text) : text;
  return {
    n,
    kind,
    from: s.from,
    to: s.to,
    relationship: r,
    interaction: r.interaction,
    ...(r.via === null ? {} : { via: r.via }),
    ...(r.channel === null ? {} : { channel: r.channel }),
    description: shortText(s) ?? label ?? "",
    ...(s.summary === null ? {} : { summary: s.summary }),
    ...(s.description === null ? {} : { fullDescription: s.description }),
    ...(s.note === null ? {} : { note: s.note }),
    path,
  };
}

/**
 * The Generated Views holding a Step's Relationship, most specific first:
 * `c3/<service>` when both ends are Components of one Service; the consumer's
 * `c2/<system>`, then the provider's; for an event Step the broker's
 * `c2/<system>`; then `c2`; and `c1` when the ends are under different
 * top-level Elements. The consumer of an event Step is its subscriber.
 */
export function stepViews(bundle: Bundle, step: ResolvedStep): string[] {
  const model = new ModelIndex(bundle);
  const system = (id: string) => model.ancestry(id).find((a) => model.byId.get(a)?.kind === "system");
  const { from, to } = step.relationship;
  const [a, b] = [model.byId.get(from), model.byId.get(to)];
  const views: string[] = [];
  if (a?.kind === "component" && b?.kind === "component" && a.parent === b.parent && a.parent !== null) views.push(formatViewId({ form: "focused", level: "c3", element: a.parent }));
  for (const id of [from, to, ...(step.via === undefined ? [] : [step.via])]) {
    const s = system(id);
    if (s) views.push(formatViewId({ form: "focused", level: "c2", element: s }));
  }
  views.push("c2");
  if (model.ancestry(from).at(-1) !== model.ancestry(to).at(-1)) views.push("c1");
  return [...new Set(views)];
}

/** The Dynamic Views with a Step that takes this Relationship, in Bundle order. */
export function dynamicViewsUsing(bundle: Bundle, relationship: BundleRelationship): { id: string; kind: "dynamic"; title: string }[] {
  return bundle.views
    .filter((v) => v.kind === "dynamic")
    .filter((v) => resolveDynamic(bundle, v).view.steps.some((s) => s.relationship === relationship))
    .map((v) => ({ id: v.id, kind: "dynamic", title: v.title }));
}
