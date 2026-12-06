import type { Issue } from "../model.ts";
import { decisionsRules } from "./decisions.ts";
import { deploymentsRules } from "./deployments.ts";
import { elementsRules } from "./elements.ts";
import { relationshipsRules } from "./relationships.ts";
import type { RuleDefinition } from "./types.ts";
import { viewsRules } from "./views.ts";
import { workspaceRules } from "./workspace.ts";

export { ruleAreas, type RuleArea, type RuleDefinition } from "./types.ts";
export { ruleContext, type RuleContext } from "./context.ts";

const projectRef = ({ id }: RuleDefinition) => id === "unknown-project" || id === "own-project-prefix";
const wrongKind = ({ id }: RuleDefinition) => id === "wrong-kind";

/** Every check rule, in the order the authoring guide's rule catalogue has always listed them, which predates the split by area. */
export const rules: RuleDefinition[] = [
  ...workspaceRules.filter((r) => !projectRef(r)),
  ...elementsRules.filter((r) => !wrongKind(r)),
  ...workspaceRules.filter(projectRef),
  ...relationshipsRules,
  ...deploymentsRules,
  ...elementsRules.filter(wrongKind),
  ...viewsRules,
  ...decisionsRules,
];

/** Base URL of the per-rule pages on the docs site; a rule's page is `<base><rule-id>/`. */
export const RULE_DOCS_BASE_URL = "https://archidocs.dev/docs/reference/rules/";

/** The docs page for a check rule. The site keeps a page for every rule id, removed ones included. */
export const ruleDocsUrl = (ruleId: string): string => `${RULE_DOCS_BASE_URL}${ruleId}/`;

/** The message as `check` and MCP print it: a duplicate's ends with where the earlier declaration is. */
export const issueMessage = ({ message, duplicateOf }: Issue): string => (duplicateOf ? `${message} at ${duplicateOf.file}:${duplicateOf.line}` : message);

/** An issue with its printed message and a link to its rule's docs page, as `check --format json` and MCP report it. */
export const withDocs = ({ duplicateOf, ...issue }: Issue): Omit<Issue, "duplicateOf"> & { docs: string } => ({
  ...issue,
  message: issueMessage({ ...issue, duplicateOf }),
  docs: ruleDocsUrl(issue.rule),
});

/** A check rule taken out of the registry. The docs site keeps a stub page for it, so links older CLIs print still work. */
export interface RemovedRule {
  id: string;
  /** The release that removed it, such as `"1.4.0"`. */
  removedIn: string;
  /** What replaced it: another rule id, or a sentence. */
  replacement: string;
}

/** Rules removed from the registry, oldest first. An id here never returns to `rules`. */
export const removed: RemovedRule[] = [];
