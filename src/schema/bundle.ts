import { z } from "zod";
import { AdrStatus } from "./adr.ts";
import { Interaction, SERVICE_TYPES, TargetCategory, fragmentOperators, type FragmentOperator, type ServiceType } from "./workspace.ts";

export const SCHEMA_VERSION = 1;

const Source = z.object({ file: z.string(), line: z.number().int() });
const Link = z.object({ label: z.string(), url: z.string() });

const elementFields = {
  id: z.string(),
  parent: z.string().nullable(),
  name: z.string(),
  /** Defaulted, so a Bundle written before Summaries existed still parses. */
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  owner: z.string(),
  tags: z.array(z.string()),
  links: z.array(Link),
  /** Free-form facts, values as written in YAML turned to strings, in declared order. */
  metadata: z.record(z.string(), z.string()),
};

/**
 * One Element: qualified id, kind, parent (qualified id or null), the
 * effective Owner, then the kind's own fields. Keys are in this fixed order.
 */
const element = <K extends string, F extends z.ZodRawShape>(kind: K, fields: F) => {
  const { id, ...rest } = elementFields;
  return z.object({ id, kind: z.literal(kind), ...rest, ...fields, source: Source });
};

export { SERVICE_TYPES, type ServiceType };

export const BundleElement = z.discriminatedUnion("kind", [
  element("person", {}),
  element("system", { external: z.boolean(), repository: z.string().nullable() }),
  element("service", { type: z.enum(SERVICE_TYPES), technology: z.string().nullable(), external: z.boolean(), repository: z.string().nullable() }),
  element("component", { technology: z.string().nullable(), repository: z.string().nullable() }),
]);

/** A Deployment Target: qualified id, parent Target (qualified id or null) and its effective Owner. */
export const BundleTarget = z.object({
  id: z.string(),
  parent: z.string().nullable(),
  name: z.string(),
  category: TargetCategory,
  kind: z.string(),
  /** `size`, `os` and `scaling` are set only on a Hosting Target. */
  size: z.string().nullable(),
  os: z.string().nullable(),
  scaling: z.union([z.number(), z.object({ min: z.number(), max: z.number(), rules: z.string().optional() })]).nullable(),
  /** Defaulted, so a Bundle written before Summaries existed still parses. */
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  /** A Network Target's CIDR range. */
  address: z.string().nullable(),
  /** A Network Target's Network Connections (`to` a qualified id); each is owned by this Target's `owner`. */
  connections: z.array(z.object({ to: z.string(), kind: z.string(), summary: z.string().optional(), description: z.string().optional() })),
  owner: z.string(),
  tags: z.array(z.string()),
  links: z.array(Link),
  source: Source,
});

/** A Deployment, identified by its (service, environment, target) triple; its Owner is its Service's. */
export const BundleDeployment = z.object({
  service: z.string(),
  environment: z.string(),
  target: z.string(),
  url: z.string().nullable(),
  endpoints: z.array(z.object({ name: z.string(), url: z.string() })),
  /** How many copies run: a fixed count, or an autoscale range. 1 when the Deployment sets none. */
  instances: z.union([z.number(), z.object({ min: z.number(), max: z.number() })]).default(1),
  /** The Network Targets it is attached to (qualified ids). */
  networks: z.array(z.string()),
  owner: z.string(),
  source: Source,
});

/**
 * One declared Relationship, consumer (`from`) → provider (`to`), all ids
 * qualified. `id` is the author's optional id, qualified with the consumer's
 * Project. Derived edges are never stored.
 */
export const BundleRelationship = z.object({
  id: z.string().nullable(),
  from: z.string(),
  to: z.string(),
  /** Defaulted, so a Bundle written before Summaries existed still parses. */
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  technology: z.string().nullable(),
  interaction: Interaction,
  via: z.string().nullable(),
  channel: z.string().nullable(),
  tags: z.array(z.string()),
  source: Source,
});

const BundleRef = z.string();
const Hops = z.union([z.number(), z.literal("all")]);
const Paths = z.union([z.literal("shortest"), z.number()]);
const PathSelector = z.object({ from: BundleRef, to: BundleRef, paths: Paths.optional() });

/** A selector with its Element ids qualified; a bare id is the Element itself. */
export const BundleSelector = z.union([
  BundleRef,
  z.object({ element: BundleRef, with: z.enum(["children", "descendants"]).optional(), upstream: Hops.optional(), downstream: Hops.optional() }),
  z.object({ team: z.string() }),
  z.object({ tag: z.string() }),
  PathSelector,
]);

export const BundleLens = z.union([
  z.object({ impact: BundleRef, direction: z.enum(["upstream", "downstream", "both"]) }),
  z.object({ team: z.string() }),
  z.object({ path: PathSelector }),
]);

/**
 * A Saved structural View's definition, every id qualified; not
 * its resolved nodes. `include` is null when absent (every Element).
 */
export const BundleStructuralView = z.object({
  id: z.string(),
  project: z.string(),
  kind: z.literal("structural"),
  title: z.string(),
  folder: z.string().nullable().default(null),
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  level: z.enum(["c1", "c2", "c3", "infrastructure", "networking"]),
  include: z.array(BundleSelector).nullable(),
  exclude: z.array(BundleSelector),
  expand: z.array(z.string()),
  collapse: z.array(z.string()),
  direction: z.enum(["TB", "BT", "LR", "RL"]).nullable(),
  lens: BundleLens.nullable(),
  environment: z.string().nullable(),
  targets: z.array(z.string()),
  source: Source,
});

/** One Step as written, ids qualified; `relationship` is null when the author names none. */
export const BundleStep = z.object({
  from: z.string(),
  to: z.string(),
  relationship: z.string().nullable(),
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  note: z.string().nullable(),
  return: z.boolean(),
});

/** One operand of a fragment as written: its guard (`when`, null if none), whether it is the `else` one, and the entries inside it. */
export type BundleOperand = { when: string | null; else: boolean; steps: BundleStepEntry[] };
/** One fragment as written: its operator and its operands (one for a single-operand operator). */
export type BundleFragment = { operator: FragmentOperator; operands: BundleOperand[] };
/** An entry of a Dynamic View's steps: a Step, or a fragment holding entries of its own. */
export type BundleStepEntry = BundleStep | BundleFragment;

const bundleEntries: z.ZodType<BundleStepEntry> = z.lazy(() => BundleStepEntry);
export const BundleFragment: z.ZodType<BundleFragment> = z.object({
  operator: z.enum(fragmentOperators as [FragmentOperator, ...FragmentOperator[]]),
  operands: z.array(z.object({ when: z.string().nullable(), else: z.boolean(), steps: z.array(bundleEntries) })),
});
export const BundleStepEntry = z.union([BundleStep, BundleFragment]);

/** A Saved Dynamic View's definition, every id qualified; not its resolved Steps. `participants` is null when absent. */
export const BundleDynamicView = z.object({
  id: z.string(),
  project: z.string(),
  kind: z.literal("dynamic"),
  title: z.string(),
  folder: z.string().nullable().default(null),
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  participants: z.array(z.string()).nullable(),
  steps: z.array(BundleStepEntry),
  source: Source,
});

/** A Saved View's definition: structural (including Infrastructure and Networking Views) or dynamic. */
export const BundleView = z.discriminatedUnion("kind", [BundleStructuralView, BundleDynamicView]);

/** A Tour, every id in its Stops' places qualified; each `place` is a viewer hash, `#/view/…`. */
export const BundleTour = z.object({
  id: z.string(),
  project: z.string(),
  title: z.string(),
  summary: z.string().nullable().default(null),
  description: z.string().nullable(),
  stops: z.array(z.object({ place: z.string(), title: z.string().nullable(), say: z.string() })),
  source: Source,
});

/**
 * One ADR: qualified id (`project:NNNN`), its title (the first `# ` heading),
 * the status as written and the effective one (`superseded` once an accepted
 * ADR supersedes it), qualified links, the `supersededBy` derived from
 * accepted ADRs, and the full markdown body after the frontmatter.
 */
export const BundleAdr = z.object({
  id: z.string(),
  project: z.string(),
  title: z.string(),
  status: AdrStatus,
  effectiveStatus: AdrStatus,
  date: z.string(),
  elements: z.array(z.string()),
  views: z.array(z.string()),
  supersedes: z.array(z.string()),
  supersededBy: z.array(z.string()),
  decisionMakers: z.array(z.string()),
  consulted: z.array(z.string()),
  informed: z.array(z.string()),
  tags: z.array(z.string()),
  body: z.string(),
  source: Source,
});

/**
 * The Workspace Bundle. Parsing through this schema also fixes key order,
 * since zod emits object keys in shape order.
 */
export const Bundle = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  commit: z.string().nullable(),
  builtAt: z.string().nullable(),
  teams: z.array(
    z.object({ id: z.string(), name: z.string(), code: z.string().nullable().default(null), summary: z.string().nullable().default(null), description: z.string().nullable(), links: z.array(Link), source: Source }),
  ),
  environments: z.array(
    z.object({ id: z.string(), name: z.string(), summary: z.string().nullable().default(null), description: z.string().nullable(), source: Source }),
  ),
  /** `workspace.yaml`'s `viewer:` settings; an older Bundle has none. */
  viewer: z.object({ brokers: z.boolean(), chat: z.boolean().default(true) }).default({ brokers: false, chat: true }),
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), owner: z.string(), folder: z.string(), source: Source }),
  ),
  elements: z.array(BundleElement),
  relationships: z.array(BundleRelationship),
  targets: z.array(BundleTarget),
  deployments: z.array(BundleDeployment),
  views: z.array(BundleView),
  adrs: z.array(BundleAdr),
  /** An older Bundle has none. */
  tours: z.array(BundleTour).default([]),
});

export type Bundle = z.infer<typeof Bundle>;
export type BundleElement = z.infer<typeof BundleElement>;
export type BundleRelationship = z.infer<typeof BundleRelationship>;
export type BundleTarget = z.infer<typeof BundleTarget>;
export type BundleDeployment = z.infer<typeof BundleDeployment>;
export type BundleView = z.infer<typeof BundleView>;
export type BundleAdr = z.infer<typeof BundleAdr>;
export type BundleTour = z.infer<typeof BundleTour>;
export type BundleStructuralView = z.infer<typeof BundleStructuralView>;
export type BundleDynamicView = z.infer<typeof BundleDynamicView>;
export type BundleStep = z.infer<typeof BundleStep>;
export type BundleSelector = z.infer<typeof BundleSelector>;
export type BundleLens = z.infer<typeof BundleLens>;
