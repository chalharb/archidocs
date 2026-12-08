import type { Issue } from "./model.ts";

/** How much of a rule is skipped: all of it, or only what points into a Project that isn't loaded. */
export const SKIP_SCOPES = ["all", "other-projects"] as const;

/** A check that Projects-alone mode leaves out, because the thing it checks against lives outside the Projects found. */
export interface SkippedCheck {
  rule: string;
  scope: (typeof SKIP_SCOPES)[number];
}

/** The line every output puts above the skipped checks. */
export const SKIPPED_HEADING = "Skipped, because they need the rest of the Workspace:";

/** A skipped check as listed under {@link SKIPPED_HEADING}. */
export const skippedName = ({ rule, scope }: SkippedCheck) => (scope === "all" ? rule : `${rule} (references into other Projects)`);

/** The checks skipped when no `workspace.yaml` is found, in the order `check` lists them. Teams and Environments live only in `workspace.yaml`. */
export const PROJECTS_ALONE_SKIPPED: readonly SkippedCheck[] = [
  ...["unknown-team", "unknown-environment", "unknown-project"].map((rule) => ({ rule, scope: "all" as const })),
  ...["unknown-element", "wrong-kind", "unknown-target", "unknown-adr-link", "missing-step", "ambiguous-step", "return-without-relationship", "return-on-async"].map((rule) => ({ rule, scope: "other-projects" as const })),
];

const skippedWhole = new Set(PROJECTS_ALONE_SKIPPED.filter((s) => s.scope === "all").map((s) => s.rule));

/** The issues Projects-alone mode reports: all but those of the rules skipped whole. The other-Project parts never reach a rule, which is told the Project isn't loaded. */
export const withoutSkipped = (issues: Issue[]): Issue[] => issues.filter((i) => !skippedWhole.has(i.rule));
