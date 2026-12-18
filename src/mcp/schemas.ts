import { z } from "zod";
import { changeKinds } from "../core/diff.ts";
import { BundleAdr, BundleDeployment, BundleRelationship, BundleTarget } from "../schema/bundle.ts";
import { POINT_GRAMMAR } from "../revisions/index.ts";

export const At = z.string().min(1).describe(`A point in time to answer at: ${POINT_GRAMMAR}. On a checkout, any git ref works too. Leave out for the current Workspace.`);
export const Point = z.string().min(1);
export const Limit = z.number().int().min(1).default(50).describe("The most items to return; `truncated` says whether there were more");
export const QualifiedId = z.string().min(1).describe("A qualified id, project:id");

export const ElementKind = z.enum(["person", "system", "service", "component"]);
export const OwnedKind = z.enum([...ElementKind.options, "target"]);
export const ViewKind = z.enum(["c1", "c2", "c3", "infrastructure", "networking", "dynamic"]);
export const ScopeKind = z.enum(["element", "team", "project"]).describe("What `scope` names, when a Team and a Project share the id");
export const ChangeKind = z.enum(changeKinds);

export const ViewSummary = z.object({
  id: z.string(), kind: ViewKind, title: z.string(), folder: z.string().nullable().optional().describe("A Saved View's folder, `/`-separated; null at the top level"),
  summary: z.string().optional().describe("A Saved View's one-line summary, when it has one"),
  description: z.string().optional().describe("A Saved View's full write-up, in Markdown, when it has one"),
});
export const ElementSummary = z.object({ id: z.string(), kind: ElementKind, name: z.string() });

export const ChangeRecord = z.object({
  type: z.enum(["added", "removed", "changed"]),
  kind: ChangeKind,
  id: z.string(),
  fields: z.array(z.string()),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
});

export const RevisionRecord = z.object({
  sha: z.string(),
  date: z.string(),
  subject: z.string(),
  author: z.string(),
  tags: z.array(z.string()),
  counts: z.object({ added: z.number(), removed: z.number(), changed: z.number() }),
  bundle: z.boolean().describe("Whether the Bundle at this Revision can be read with `at`"),
});

export const IssueRecord = z.object({
  file: z.string(),
  line: z.number(),
  column: z.number().optional(),
  rule: z.string(),
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  docs: z.string().describe("The rule's page on the docs site"),
});

/** A Deployment as tools return it: its Service is implied by the question. */
export const DeploymentResult = BundleDeployment.omit({ service: true }).extend({
  targetPath: z.array(BundleTarget.pick({ id: true, name: true, category: true, kind: true, summary: true, description: true, size: true, os: true, scaling: true })),
});

export const AdrSummary = BundleAdr.pick({ id: true, title: true, status: true, effectiveStatus: true, date: true, elements: true, views: true, supersedes: true, supersededBy: true, tags: true }).extend({
  matchedVia: z.array(z.string()).optional().describe("With `element`: the linked ids that matched"),
});

export const Edge = z.object({ from: z.string(), to: z.string(), relationships: z.array(BundleRelationship) });

export const ImpactSide = z.object({
  total: z.number(),
  truncated: z.boolean(),
  rings: z.array(
    z.object({
      distance: z.number(),
      elements: z.array(ElementSummary.extend({ owner: z.string(), relationships: z.array(BundleRelationship) })),
    }),
  ),
});
