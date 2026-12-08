import type { Issue } from "./model.ts";

/** A check that Projects-alone mode leaves out, because the thing it checks against lives outside the Projects found. */
export interface SkippedCheck {
  rule: string;
  /** Why it is skipped: the rule runs for the Projects found, but not for what points outside them. */
  scope: "all" | "other-projects";
}

/** The checks skipped when no `workspace.yaml` is found, in the order `check` lists them. Teams and Environments live only in `workspace.yaml`. */
export const PROJECTS_ALONE_SKIPPED: readonly SkippedCheck[] = [
  ...["unknown-team", "unknown-environment", "unknown-project"].map((rule) => ({ rule, scope: "all" as const })),
  ...["unknown-element", "wrong-kind", "unknown-target", "unknown-adr-link", "missing-step", "ambiguous-step", "return-without-relationship", "return-on-async"].map((rule) => ({ rule, scope: "other-projects" as const })),
];

const skippedWhole = new Set(PROJECTS_ALONE_SKIPPED.filter((s) => s.scope === "all").map((s) => s.rule));

/** The issues Projects-alone mode reports: all but those of the rules skipped whole. The other-Project parts never reach a rule, which is told the Project isn't loaded. */
export const withoutSkipped = (issues: Issue[]): Issue[] => issues.filter((i) => !skippedWhole.has(i.rule));
