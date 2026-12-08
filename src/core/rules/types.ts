import type { Files } from "../files.ts";
import type { IssueDraft, Severity } from "../model.ts";
import type { RuleContext } from "./context.ts";

/** The part of the Model a rule is about, in the order the docs list them. Every rule is in exactly one. */
export const ruleAreas = ["workspace", "elements", "relationships", "deployments", "views", "decisions"] as const;
export type RuleArea = (typeof ruleAreas)[number];

/**
 * A check rule. Its examples are small Workspaces (paths relative to the
 * Workspace root): `failing` triggers the rule, `passing` is the same
 * Workspace with the fix applied and has no issues at all.
 */
export interface RuleDefinition {
  id: string;
  severity: Severity;
  area: RuleArea;
  /** The release that first shipped the rule, such as `"1.0.0"`. */
  since: `${number}.${number}.${number}`;
  summary: string;
  /** What goes wrong for a reader of the Model without the rule, in one or two sentences. */
  why: string;
  fix: string;
  /** Other rules worth reading with this one, by id. */
  related?: readonly string[];
  example: { failing: Files; passing: Files };
  /** Reported only when building history (Load's `history` option); its examples are loaded that way. */
  history?: true;
  /** `ctx` holds the loaded Workspace and its Bundle, and the resolution rules share, computed once per load. */
  check(ctx: RuleContext): IssueDraft[];
}
