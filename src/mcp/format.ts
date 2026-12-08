import type { Change, Issue } from "../core/index.ts";
import { SKIPPED_HEADING, skippedName, type SkippedCheck } from "../core/projects-alone.ts";
import { isScaled, type ResolvedDynamicView, type ResolvedStep, type ViewNode } from "../core/views/index.ts";
import type { BundleDeployment, BundleRelationship } from "../schema/bundle.ts";
import type { Source } from "./source.ts";

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export const listHead = (total: number, noun: string, truncated: boolean, limit: number) => `${count(total, noun)}${truncated ? `; showing the first ${limit}` : ""}.`;

/** The checks Projects-alone mode left out, as a Markdown list under its heading. */
export const skippedText = (skipped: readonly SkippedCheck[]) => [SKIPPED_HEADING, ...skipped.map((s) => `- ${skippedName(s)}`)].join("\n");

export const label = (e: { id: string; name: string }) => `${e.id} (${e.name})`;

export const where = (source: Source) => (source.kind === "checkout" ? source.root : source.location);

export const issueCounts = (issues: Issue[]) => {
  const errors = issues.filter((i) => i.severity === "error").length;
  return { errors, warnings: issues.length - errors };
};

export const kindName = { person: "Person", system: "System", service: "Service", component: "Component" } as const;
export const ownedKindName = { ...kindName, target: "Deployment Target" } as const;

const changeSign = { added: "+", removed: "-", changed: "~" } as const;
export const changeLine = (c: Change) => `${changeSign[c.type]} ${c.kind} ${c.id}${c.fields.length ? `: ${c.fields.join(", ")}` : ""}`;

/** ` (×3)` or ` (2–10 instances)`; empty for a single instance. */
export const instancesLabel = (i: BundleDeployment["instances"]) => (!isScaled(i) ? "" : typeof i === "number" ? ` (×${i})` : ` (${i.min}–${i.max} instances)`);

const nodeKind = (n: ViewNode) => (n.kind === "deployment" ? `Deployment of ${n.element}` : n.kind === "target" ? "Deployment Target" : kindName[n.kind]);
export const nodeLine = (n: ViewNode) =>
  `- ${label(n)}: ${nodeKind(n)}${n.instances === undefined ? "" : instancesLabel(n.instances)}${n.external ? ", external" : ""}${n.parent ? ` in ${n.parent}` : ""}${n.collapsed ? ", collapsed" : ""}${n.mark?.hit ? `, hit${n.mark.distance === undefined ? "" : ` at distance ${n.mark.distance}`}${n.mark.side === undefined || n.mark.side === "origin" ? "" : ` ${n.mark.side}`}` : ""}`;

export const stepLine = (s: ResolvedStep) => {
  const how = s.kind === "event" ? ` (event${s.via ? ` via ${s.via}` : ""}${s.channel ? ` · ${s.channel}` : ""})` : s.kind === "return" ? " (return)" : s.interaction === "async" ? " (async)" : "";
  return `${s.n}. ${s.from} ${s.kind === "return" ? "⇠" : "→"} ${s.to}${how}: ${s.description}${s.note ? ` (${s.note})` : ""}`;
};

/**
 * The Steps as text, one line each, with a line for each fragment operand a
 * Step enters (`alt [cache hit]`, `else`, `par`, `and`) and the Steps inside
 * indented under it.
 */
export function stepLines(view: ResolvedDynamicView): string[] {
  const lines: string[] = [];
  let previous: ResolvedStep["path"] = [];
  for (const step of view.steps) {
    const shared = previous.findIndex((p, i) => p.fragment !== step.path[i]?.fragment || p.operand !== step.path[i]?.operand);
    const common = shared === -1 ? Math.min(previous.length, step.path.length) : shared;
    step.path.slice(common).forEach((p, k) => {
      const fragment = view.fragments[p.fragment]!;
      const operand = fragment.operands[p.operand]!;
      const guard = operand.else ? "else" : operand.when === undefined ? undefined : `[${operand.when}]`;
      const entering = previous[common + k]?.fragment !== p.fragment;
      const head = entering ? fragment.operator : fragment.operator === "alt" ? (operand.else ? "" : "or") : "and";
      lines.push(`${"  ".repeat(common + k)}${[head, guard].filter((x) => x !== undefined && x !== "").join(" ")}`.trimEnd());
    });
    lines.push(`${"  ".repeat(step.path.length)}${stepLine(step)}`);
    previous = step.path;
  }
  return lines;
}

export const relationshipLabel = (r: BundleRelationship) => r.description ?? r.id ?? `${r.from} → ${r.to}`;

export const statusLabel = (a: { effectiveStatus: string; supersededBy: string[] }) => (a.supersededBy.length ? `superseded by ${a.supersededBy.join(", ")}` : a.effectiveStatus);
