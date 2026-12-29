import { z } from "zod";

/** How a Relationship's two ends talk. */
/** Every Service `type`, `app` first: the plain default. */
export const SERVICE_TYPES = ["app", "web", "mobile", "datastore", "cache", "storage", "search", "broker"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const Interaction = z.enum(["sync", "async", "bidirectional"]);
export type Interaction = z.infer<typeof Interaction>;

/** An author-chosen slug: Team, Environment, Project and Element ids. */
export const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "must be a lowercase slug (a-z, 0-9 and -)");

/*
 * Every field below carries a description: editors show it on hover, and the
 * Model YAML reference prints it. A description that ends in a `Default: ….`
 * sentence fills the reference's Default column. A shape used in several
 * places has an `id`, so its JSON Schema is written once, under `$defs`.
 */

/** Not `z.httpUrl()`: it also rejects `http://localhost:3000` and IP addresses. */
const httpUrl = () => z.url({ protocol: /^https?$/, error: "must be an http or https URL" });

export const Link = z
  .strictObject({
    label: z.string().describe("The text of the link, such as `Runbook`."),
    url: httpUrl().describe("The page the link opens. A full web URL, such as `https://wiki.example.com/runbooks/web`."),
  })
  .meta({ id: "Link", title: "Link", description: "A link to a page about the thing it is declared on, such as a runbook or a dashboard." });

/** A thing's Summary (ADR 0018): one line of plain text, shown wherever space is short. */
export const Summary = z
  .string()
  .regex(/^[^\r\n]*$/, "must be one line, with no line break")
  .describe("One line of plain text, shown wherever space is short, such as in a box or an MCP list line. Default: the first paragraph of `description`, with its Markdown removed.");

export const Team = z
  .strictObject({
    name: z.string().describe("The Team's display name."),
    code: z
      .string()
      .regex(/^[A-Z0-9]{1,3}$/, "must be 1 to 3 uppercase letters or digits")
      .optional()
      .describe("The short tag shown beside the Team's Elements on diagrams: 1 to 3 uppercase letters or digits, such as `PAY`. Default: the initials of a name of two or more words, else its first three letters, uppercased."),
    summary: Summary.optional(),
    description: z.string().optional().describe("The full write-up of the Team, in Markdown."),
    links: z.array(Link).optional().describe("Links to pages about the Team."),
  })
  .describe("A Team: a group that can own Elements and Deployment Targets. Its key is the Team's id.");

export const Environment = z
  .strictObject({
    name: z.string().describe("The Environment's display name, such as `Production`."),
    summary: Summary.optional(),
    description: z.string().optional().describe("The full write-up of the Environment, in Markdown."),
  })
  .describe("An Environment: a named stage that Services run in, such as prod or staging. Its key is the Environment's id.");

/** The viewer's workspace-wide defaults. */
export const ViewerSettings = z
  .strictObject({
    brokers: z.boolean().optional().describe("Whether a Dynamic View opens with its event Steps drawn as publish and deliver legs through their broker. A reader can still switch it per visit. Default: `false`."),
    chat: z.boolean().optional().describe("Set `false` to keep the Assistant out of the viewer, even when the host serves a chat endpoint. The viewer then never asks for it; the endpoint and `archidocs dev` are not affected. Default: `true`."),
    owners: z.boolean().optional().describe("Set `false` to hide the Owner label (the Team's color swatch and code) on diagrams, in the viewer and in `archidocs export`, with the Key row that explains it. The Panel, Find, the Teams tree and the Team Lens still show the Owner. Default: `true`."),
  })
  .describe("Settings for how the viewer, and `archidocs export`, show the Workspace.");

/** `workspace.yaml`: the only place Teams and Environments are defined. */
export const WorkspaceFile = z
  .strictObject({
    teams: z.record(Id, Team).optional().describe("The Teams of the Workspace, keyed by id. Every `owner` in every Project names one of these ids."),
    environments: z.record(Id, Environment).optional().describe("The Environments of the Workspace, keyed by id. Every Deployment in every Project names one of these ids."),
    viewer: ViewerSettings.optional(),
  })
  .describe("`workspace.yaml`: the Teams and Environments that every Project in the Workspace shares, and the viewer's defaults.");

/** `project.yaml`: marks a folder as a Project. */
export const ProjectFile = z
  .strictObject({
    id: Id.describe("The Project's id, unique in the Workspace. Other Projects write it as the prefix of a Qualified id, such as `payments:ledger`."),
    name: z.string().describe("The Project's display name."),
    owner: Id.describe("The Team that owns the Project: the id of a Team in `workspace.yaml`. It is the Owner of every Element and Deployment Target in the Project that sets no `owner` of its own."),
  })
  .describe("`project.yaml`: marks its folder as a Project.");

/** A reference to an Element or Deployment Target: a bare id in its own Project, or `project:id`. */
export const Ref = z
  .string()
  .regex(/^([a-z0-9][a-z0-9-]*:)?[a-z0-9][a-z0-9-]*$/, "must be an id, or `project:id` for one in another Project")
  .describe("An id in this Project, or `project:id` for one in another Project.");

/**
 * A dependency of the Element it is declared under (the consumer) on the
 * Element `to` names (the provider). An async one may run through a broker
 * Service (`via`) on a topic or queue (`channel`).
 */
export const Relationship = z
  .strictObject({
    to: Ref.describe(
      "The provider: the Element this one depends on. An id in this Project, or `project:id` for an Element in another Project. It can't be a Person, this Element itself, or an ancestor or descendant of this Element.",
    ),
    id: Id.optional().describe("An id for the Relationship, unique among the Project's Relationships. Needed only when several Relationships connect the same two Elements, so that a Dynamic View Step can name one."),
    summary: Summary.describe("What the consumer uses the provider for, as a verb phrase that reads from consumer to provider, such as `Reads prices from`. One line of plain text, shown wherever space is short, such as the label on the edge. Default: the first paragraph of `description`, with its Markdown removed.").optional(),
    description: z
      .string()
      .optional()
      .describe(
        "The full write-up of the Relationship, shown wherever there is room for it, such as the side panel. Markdown, as GitHub renders it: headings, tables, task lists, strikethrough and nested lists work; raw HTML does not, and an image shows as a link. Without a `summary`, the first paragraph is also the label on the edge, so a short phrase that reads from consumer to provider, such as `Reads prices from`, still works.",
      ),
    technology: z.string().optional().describe("How the consumer reaches the provider: a protocol, a driver or a format, such as `JSON/HTTPS`, `gRPC` or `SQL`."),
    interaction: Interaction.optional()
      .describe("`sync`: a call that waits for an answer. `async`: an event or message that gets no reply, such as an event through a broker or a webhook. `bidirectional`: a connection both ends send on, such as a WebSocket or gRPC stream; declare it on the client that opens it, pointing `to` the server. Default: `sync`."),
    via: Ref.optional().describe(
      "For an `async` Relationship only: the broker the events travel through. A Service with `type: broker`, as an id in this Project or `project:id`. Leave it out when there is no broker, as with a webhook.",
    ),
    channel: z.string().optional().describe("For an `async` Relationship only: the topic or queue the events travel on, such as `orders.placed`."),
    tags: z.array(z.string()).optional().describe("Free-form labels for the Relationship."),
  })
  .meta({
    id: "Relationship",
    title: "Relationship",
    description: "A Relationship: a dependency of the Element it is declared under (the consumer) on the Element `to` names (the provider). Declare it once, under the consumer.",
  });

/** An Element's free-form facts: what a team wants to record that the Model has no field for. */
export const Metadata = z
  .record(z.string().min(1), z.union([z.string(), z.number(), z.boolean()]))
  .describe(
    "Free-form facts about the Element that the Model has no field for, such as `tier: 1` or `on-call: payments-oncall`. Keys are labels, shown as written; values are strings, numbers or booleans. Nothing in the Model reads them: they are shown in the viewer and returned by the MCP server.",
  );

/** A link to the source code repository of a System, Service or Component. */
const Repository = httpUrl().describe("The full web URL of the source code repository the Element is built from. Shown as a link in the viewer.");

/** The fields every kind of Element takes. */
const elementFields = {
  name: z.string().describe("The Element's display name."),
  summary: Summary.optional(),
  description: z
    .string()
    .optional()
    .describe(
      "The full write-up of the Element, shown wherever there is room for it, such as the side panel. Markdown, as GitHub renders it: headings, tables, task lists, strikethrough and nested lists work; raw HTML does not, and an image shows as a link.",
    ),
  owner: Id.optional().describe(
    "The Team that owns the Element: the id of a Team in `workspace.yaml`. Set it only when it differs from the Project's; nothing is inherited from the parent Element. Default: the Project's `owner`.",
  ),
  tags: z.array(z.string()).optional().describe("Free-form labels. A Saved View's `{tag}` selector picks Elements by them."),
  links: z.array(Link).optional().describe("Links to pages about the Element, such as a runbook or a dashboard."),
  metadata: Metadata.optional(),
  relationships: z.array(Relationship).optional().describe("The Relationships this Element is the consumer of: what it depends on. A Relationship is never declared under its provider."),
};

export const Person = z.strictObject({ ...elementFields }).meta({
  id: "Person",
  title: "Person",
  description: "A Person: a human or role that uses a System, such as a shopper or a support agent. A Person is only ever the consumer in a Relationship.",
});

export const Component = z
  .strictObject({
    ...elementFields,
    technology: z.string().optional().describe("What the Component is built with, such as `TypeScript module`. Shown under its name."),
    repository: Repository.optional(),
    in: Id.optional().describe(
      "The Service this Component belongs to, as an id in this Project. Required for a Component under the top-level `components` key, and not allowed for one nested under a Service's `components`.",
    ),
  })
  .meta({ id: "Component", title: "Component", description: "A Component: a part inside a Service that is not deployed on its own." });

export const Service = z
  .strictObject({
    ...elementFields,
    type: z
      .enum(SERVICE_TYPES)
      .optional()
      .describe(
        "What the Service is. `app`: an application, the plain default for an API, a worker or anything else. `web`: a browser-facing application, such as a Next.js site or a single-page app (a Next.js BFF is one `web` Service; show its halves as Components). `mobile`: an iOS or Android app. `datastore`: a database or other source of truth. `cache`: a cache such as Redis, not the source of truth. `storage`: blob, object or file storage, such as Azure Blob or S3. `search`: a search index rebuilt from other data, such as Solr or Elasticsearch. `broker`: a message broker or queue that async Relationships run through, named by their `via`. Each type has its own label and icon. Default: `app`.",
      ),
    technology: z.string().optional().describe("What the Service is built with, such as `Go` or `PostgreSQL`. Shown under its name."),
    repository: Repository.optional(),
    external: z.boolean().optional().describe("`true` for a Service run outside the organization, such as a payment provider's API. An External Service can't declare Components. Default: `false`."),
    in: Id.optional().describe(
      "The System this Service belongs to, as an id in this Project. Only for a Service under the top-level `services` key, and not allowed for one nested under a System's `services`. Without it, a top-level Service stands outside any System.",
    ),
    components: z.record(Id, Component).optional().describe("The Components inside the Service, keyed by id."),
  })
  .meta({ id: "Service", title: "Service", description: "A Service: a deployable, addressable unit of software; the thing that has a URL and a Deployment." });

export const System = z
  .strictObject({
    ...elementFields,
    external: z.boolean().optional().describe("`true` for a System run outside the organization, such as a payment provider. Nothing inside an External System can declare Components. Default: `false`."),
    repository: Repository.optional(),
    services: z.record(Id, Service).optional().describe("The Services in the System, keyed by id."),
  })
  .meta({ id: "System", title: "System", description: "A System: a named grouping of Services that together deliver a business capability. Systems do not nest." });

/** What a Deployment Target is for, which decides how it may nest and which View draws it. */
export const TargetCategory = z.enum(["location", "network", "hosting"]);

/** A Network Connection: a link from the Network Target declaring it to another. */
const Connection = z
  .strictObject({
    to: Ref.describe("The Network Target it joins: an id in this Project, or `project:id`."),
    kind: z.string().describe("What the connection is, in a short word you choose, printed on its line: `peering`, `hub`, `private-link`, `vpn` or `dedicated`."),
    summary: Summary.optional(),
    description: z.string().optional().describe("The full write-up of what the connection is for, shown wherever there is room for it. Markdown."),
  })
  .meta({ id: "NetworkConnection", title: "Network Connection", description: "A Network Connection: a line between two Network Targets, owned by the Target that declares it." });
const WHOLE = "must be a whole number of at least 1";
const ScaleCount = z.number({ error: WHOLE }).int({ error: WHOLE }).min(1, { error: WHOLE });

/** How a Hosting Target scales: a fixed count, or an autoscale range with the rules that drive it. */
export const Scaling = z
  .union(
    [
      ScaleCount.describe("A fixed number of instances, such as `3`."),
      z
        .strictObject({
          min: ScaleCount.describe("The fewest instances the Hosting Target runs."),
          max: ScaleCount.describe("The most instances the Hosting Target runs. At least `min`."),
          rules: z.string().optional().describe("What drives the scaling, in a sentence, such as `CPU above 70% for 5 minutes`."),
        })
        .refine((r) => r.max >= r.min, { error: "`max` must be at least `min`", path: ["max"] })
        .describe("An autoscale range, such as `{ min: 2, max: 10 }`."),
    ],
    { error: "must be a whole number of at least 1, or `{ min, max }` for an autoscale range" },
  )
  .describe("How many instances a Hosting Target runs, such as the workers of an App Service plan or the nodes of a node pool: a whole number for a fixed count, or `{ min, max, rules? }` for an autoscale range. It applies to every Deployment on the Target. Only a `hosting` Target takes it.");

const isIPv4 = (s: string) => /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(s);

/** An IPv6 address: eight groups, or fewer around one `::`, the last two of which may be written as an IPv4 address. */
function isIPv6(s: string): boolean {
  const halves = s.split("::");
  if (halves.length > 2) return false;
  const groups = halves.flatMap((h) => (h === "" ? [] : h.split(":")));
  const embedded = groups.length > 0 && isIPv4(groups.at(-1)!);
  const words = groups.length + (embedded ? 1 : 0);
  return groups.every((g, i) => /^[0-9a-f]{1,4}$/i.test(g) || (embedded && i === groups.length - 1)) && (halves.length === 2 ? words < 8 : words === 8);
}

/** A CIDR range: an IPv4 address with a prefix of 0 to 32, or an IPv6 address with one of 0 to 128. Not `node:net`: the viewer bundles this file. */
function isCidr(a: string): boolean {
  const [ip = "", prefix = "", ...rest] = a.split("/");
  if (rest.length > 0 || !/^(0|[1-9]\d{0,2})$/.test(prefix)) return false;
  return isIPv4(ip) ? Number(prefix) <= 32 : isIPv6(ip) && Number(prefix) <= 128;
}

const targetFields = {
  name: z.string().describe("The Deployment Target's display name."),
  category: TargetCategory.describe("What the Deployment Target is for. `location`: a place, such as a region or a zone. `network`: a network or a subnet. `hosting`: what runs Services, such as a plan, a cluster or a node pool."),
  kind: z.string().describe("What the Deployment Target is, in a short word you choose, printed as written in its header, such as `region`, `zone`, `network`, `subnet`, `plan`, `cluster` or `node-pool`."),
  size: z.string().optional().describe("For a `hosting` Target only: its size or SKU as the platform names it, such as `P1v3` or `Standard_D4s_v5`."),
  os: z.string().optional().describe("For a `hosting` Target only: the operating system it runs, such as `linux` or `windows`."),
  scaling: Scaling.optional(),
  summary: Summary.optional(),
  description: z.string().optional().describe("The full write-up of the Deployment Target, shown wherever there is room for it, such as the side panel. Markdown."),
  address: z
    .string()
    .refine(isCidr, "must be a CIDR range, such as `10.0.0.0/16`")
    .optional()
    .describe("Only for a `network` Target: its address range as a CIDR, such as `10.0.0.0/16`, shown in its box."),
  connections: z.array(Connection).optional().describe("Only for a `network` Target: its Network Connections to other Network Targets, drawn as lines in the Networking View, owned by this Target's Owner."),
  owner: Id.optional().describe("The Team that owns the Deployment Target: the id of a Team in `workspace.yaml`. Default: the Project's `owner`."),
  tags: z.array(z.string()).optional().describe("Free-form labels for the Deployment Target."),
  links: z.array(Link).optional().describe("Links to pages about the Deployment Target, such as a dashboard."),
};

/** A Deployment Target: where Services run. Targets nest to any depth and are not Elements. */
export const Target: z.ZodType<TargetInput> = z
  .strictObject({
    ...targetFields,
    get targets() {
      return z.record(Id, Target).optional().describe("The Deployment Targets inside this one, keyed by id, such as the clusters in a region.");
    },
  })
  .meta({
    id: "Target",
    title: "Deployment Target",
    description: "A Deployment Target: a place Services run, such as a region, a cluster in it or a platform. Deployment Targets nest to any depth and are not Elements.",
  });

export interface TargetInput {
  name: string;
  category: z.infer<typeof TargetCategory>;
  kind: string;
  size?: string;
  os?: string;
  scaling?: z.infer<typeof Scaling>;
  description?: string;
  address?: string;
  connections?: z.infer<typeof Connection>[];
  owner?: string;
  tags?: string[];
  links?: z.infer<typeof Link>[];
  targets?: Record<string, TargetInput>;
}

export const Endpoint = z
  .strictObject({
    name: z.string().describe("What the endpoint is, such as `health` or `admin`."),
    url: httpUrl().describe("The endpoint's address. A full web URL."),
  })
  .describe("A further named URL of the Service in this Environment.");

const InstanceCount = z
  .number({ error: "must be a whole number of at least 1" })
  .int({ error: "must be a whole number of at least 1" })
  .min(1, { error: "must be a whole number of at least 1" });

/** How many interchangeable copies of a Deployment run: a fixed count, or an autoscale range. */
export const Instances = z
  .union(
    [
      InstanceCount.describe("A fixed number of instances, such as `3`."),
      z
        .strictObject({
          min: InstanceCount.describe("The fewest instances the autoscaler runs."),
          max: InstanceCount.describe("The most instances the autoscaler runs. At least `min`."),
        })
        .refine((r) => r.max >= r.min, { error: "`max` must be at least `min`", path: ["max"] })
        .describe("An autoscale range, such as `{ min: 2, max: 10 }`."),
    ],
    { error: "must be a whole number of at least 1, or `{ min, max }` for an autoscale range" },
  )
  .describe(
    "How many interchangeable copies of the Service run on this Deployment Target: a whole number for a fixed count, such as `3`, or `{ min, max }` for an autoscale range, such as `{ min: 2, max: 10 }`. Use it for identical workers on one Target, such as an App Service plan running N instances. When where each copy runs matters, such as one per availability zone or VM, declare separate Deployments on separate Targets instead. Default: 1.",
  );

/** One Service running in one Environment on one Deployment Target. */
export const Deployment = z
  .strictObject({
    service: Ref.describe("The Service that runs: an id in this Project, or `project:id`. It must name a Service, not a System or a Component."),
    environment: Id.describe("The Environment it runs in: the id of an Environment in `workspace.yaml`."),
    target: Ref.describe("The Deployment Target it runs on: an id in this Project, or `project:id` for one another Project declares."),
    url: httpUrl().optional().describe("The Service's main URL in this Environment. A full web URL, such as `https://cart.example.com`."),
    endpoints: z.array(Endpoint).optional().describe("Further named URLs of the Service in this Environment, such as a health check or an admin console."),
    instances: Instances.optional(),
    networks: z.array(Ref).optional().describe("The Network Targets (subnets) it is attached to, each an id in this Project, or `project:id`, with no repeats. The Networking View draws the Deployment inside each; one with no `networks` is left out of it."),
  })
  .describe("A Deployment: one Service running in one Environment on one Deployment Target. The three together name it, so the same three can appear only once.");

/** How far `upstream` or `downstream` reaches: a number of hops, or `all` for the full transitive closure. */
const Hops = z.union([z.number().int().min(0), z.literal("all")], { error: "must be a number of hops, or `all`" }).describe("A number of hops, or `all`.");

// Path search lists every path, about tenfold more per two hops; Views use up to the Viewer's 4, and 6 stays fast on a dense mesh.
const MAX_PATH_HOPS = 6;

/** Which paths a path selector or Lens takes: the shortest, or every path of at most n hops. */
const Paths = z.union([z.literal("shortest"), z.number().int().min(1).max(MAX_PATH_HOPS, { error: `must be at most ${MAX_PATH_HOPS} hops` })], { error: "must be `shortest`, or a number of hops" }).describe(`\`shortest\`, or n for every path of at most n hops, up to ${MAX_PATH_HOPS}. Default: \`shortest\`.`);

/** `{element}`: an Element, optionally with its children or descendants, and what it reaches upstream or downstream. */
export const ElementSelector = z
  .strictObject({
    element: Ref.describe("The Element to start from: an id in this Project, or `project:id`."),
    with: z.enum(["children", "descendants"]).optional().describe("Also selects what is inside the Element. `children`: the Elements directly inside it. `descendants`: everything inside it, at any depth."),
    upstream: Hops.optional().describe("Also selects the Elements upstream of it, those that depend on it: a number of hops, or `all` for every one of them."),
    downstream: Hops.optional().describe("Also selects the Elements downstream of it, those it depends on: a number of hops, or `all` for every one of them."),
  })
  .describe("One Element, and optionally what is inside it and what is upstream or downstream of it.");

/** `{team}`: every Element the Team owns. */
export const TeamSelector = z.strictObject({ team: Id.describe("The Team: the id of a Team in `workspace.yaml`.") }).describe("Every Element a Team owns.");

/** `{tag}`: every Element carrying the tag. */
export const TagSelector = z.strictObject({ tag: z.string().describe("The tag, as written in the Elements' `tags`.") }).describe("Every Element that carries a tag.");

/** `{from, to}`: every Element on the paths between two Elements, as `find_paths` follows them. */
export const PathSelector = z
  .strictObject({
    from: Ref.describe("One end of the paths: an id in this Project, or `project:id`."),
    to: Ref.describe("The other end of the paths: an id in this Project, or `project:id`."),
    paths: Paths.optional().describe(`Which paths to take. \`shortest\`: the shortest paths, however long. A number n, up to ${MAX_PATH_HOPS}: every path of at most n hops. Default: \`shortest\`.`),
  })
  .meta({
    id: "PathSelector",
    title: "Path selector",
    description: "The paths between two Elements, followed in both directions. As a selector it picks every Element on them; as a Lens it highlights them.",
  });

/** One entry of a Saved View's `include` or `exclude`: a bare id is the Element itself. */
export const Selector = z
  .union([Ref.describe("One Element, by its id: an id in this Project, or `project:id`."), ElementSelector, TeamSelector, TagSelector, PathSelector])
  .meta({ id: "Selector", title: "Selector", description: "One entry of a Saved View's `include` or `exclude`: an id, or a map that picks several Elements at once." });

/** The schema a selector as written is checked against, picked by its keys, so a mistake is reported against the form meant. */
export function selectorSchemaFor(value: unknown): z.ZodType | undefined {
  if (typeof value === "string") return Ref;
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  if ("element" in value) return ElementSelector;
  if ("team" in value) return TeamSelector;
  if ("tag" in value) return TagSelector;
  if ("from" in value || "to" in value) return PathSelector;
  return undefined;
}

export const ImpactLens = z
  .strictObject({
    impact: Ref.describe("The Element whose impact is highlighted: an id in this Project, or `project:id`."),
    direction: z
      .enum(["upstream", "downstream", "both"])
      .optional()
      .describe("Which side to highlight. `upstream`: what depends on the Element. `downstream`: what it depends on. `both`: both sides. Default: `both`."),
  })
  .describe("The Impact Lens: what is upstream or downstream of one Element, each node marked with how many hops away it is.");
export const TeamLens = z.strictObject({ team: Id.describe("The Team: the id of a Team in `workspace.yaml`.") }).describe("The Team Lens: what one Team owns.");
export const PathLens = z.strictObject({ path: PathSelector }).describe("The Path Lens: the paths between two Elements.");

/** Presentation-only highlighting a Saved View opens with; it never changes which nodes the View holds. */
export const Lens = z
  .union([ImpactLens, TeamLens, PathLens])
  .meta({ id: "Lens", title: "Lens", description: "The Lens the View opens with. A Lens highlights nodes and never changes which nodes the View shows." });

/** The schema a Lens as written is checked against, picked by its keys. */
export function lensSchemaFor(value: unknown): z.ZodType | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  if ("impact" in value) return ImpactLens;
  if ("team" in value) return TeamLens;
  if ("path" in value) return PathLens;
  return undefined;
}

/** The levels of a View of one Environment: they need `environment` and take `targets`. */
export type EnvironmentLevel = "infrastructure" | "networking";
export const isEnvironmentLevel = (level: unknown): level is EnvironmentLevel => level === "infrastructure" || level === "networking";

export const levels = ["c1", "c2", "c3", "infrastructure", "networking"] as const;

/** A View's folder: `/`-separated segments, none empty or padded with spaces. */
export const FolderPath = z
  .string()
  .regex(/^[^/\s](?:[^/]*[^/\s])?(?:\/[^/\s](?:[^/]*[^/\s])?)*$/, "must be folder names separated by `/`, none empty or starting or ending with a space")
  .describe("The folder the viewer lists the View in, such as `Providers`. `/` nests folders: `Providers/Sync`. Each name is non-empty with no space at either end. Default: no folder, so the View is listed at the top level.");

const viewFields = {
  title: z.string().describe("The View's display title."),
  folder: FolderPath.optional(),
  summary: Summary.optional(),
  description: z.string().optional().describe("The full write-up of what the View shows, or the question it answers, in Markdown."),
  tags: z.array(z.string()).optional().describe("Free-form labels for the View."),
  level: z
    .enum(levels, { error: (issue) => (issue.input === "deployment" ? "`deployment` is no longer a level; use `infrastructure` for where Deployments run, or `networking` for the subnets they attach to" : undefined) })
    .describe(
      "The level every selected Element is collapsed to. `c1`: Persons and Systems. `c2`: Services, grouped in their Systems. `c3`: Components, inside their Services. `infrastructure`: an Infrastructure View, which places Deployments on the Hosting Targets in one Environment, inside their Locations, with no edges, and needs `environment`. `networking`: a Networking View, which draws the Network Targets of one Environment with the Deployments attached to each, and needs `environment`.",
    ),
  expand: z
    .array(Ref)
    .optional()
    .describe("Elements to open one level deeper than `level`, showing their children. Each is an id in this Project, or `project:id`, and must be a node of the View that has children. An Infrastructure or Networking View ignores it."),
  collapse: z
    .array(Ref)
    .optional()
    .describe("Elements to close, hiding everything inside them. Each is an id in this Project, or `project:id`, and must be a node of the View that has children. An Infrastructure or Networking View ignores it."),
  direction: z
    .enum(["TB", "BT", "LR", "RL"])
    .optional()
    .describe("The way the diagram runs. `TB`: top to bottom. `BT`: bottom to top. `LR`: left to right. `RL`: right to left. Default: `LR`, or `TB` for an Infrastructure or Networking View."),
  environment: Id.optional().describe("For an Infrastructure or Networking View (`level: infrastructure` or `networking`), which must have it, and for no other View: the Environment shown, as the id of an Environment in `workspace.yaml`."),
  targets: z
    .array(Ref)
    .optional()
    .describe(
      "For an Infrastructure or Networking View only: shows only the Deployments on these Deployment Targets and on the Targets inside them (for a Networking View, attached to these Network Targets and those inside them). Each is an id in this Project, or `project:id`. Default: every Deployment Target.",
    ),
};

/**
 * A Saved structural View: `include` selectors (every Element when absent)
 * less `exclude`, collapsed to `level`, then `expand` and `collapse` applied.
 * An Infrastructure or Networking View also names its `environment`.
 */
export const StructuralView = z
  .strictObject({
    ...viewFields,
    include: z.array(Selector).optional().describe("Selectors for the Elements to show. Default: every Element in the Workspace."),
    exclude: z.array(Selector).optional().describe("Selectors for the Elements to leave out of what `include` picked. An excluded Element takes everything inside it with it."),
    lens: Lens.optional(),
  })
  .describe("A structural Saved View: the Elements its selectors pick, drawn at one `level`. With `level: infrastructure` or `networking` it is an Infrastructure or Networking View of one Environment. Its key is the View's id, unique among the Project's Saved Views.");

/** Shallow form used by Load: selectors and the Lens are checked one by one against the form each is written in. */
export const shallowView = z.strictObject({
  ...viewFields,
  include: z.array(z.unknown()).optional(),
  exclude: z.array(z.unknown()).optional(),
  lens: z.unknown().optional(),
});

/**
 * One interaction of a Dynamic View: `from` reaching `to` over a Relationship
 * between them (or a derived edge), an event `from` a publisher `to` one of its
 * subscribers, or with `return: true` the reply to a sync Relationship the
 * other way.
 */
export const Step = z
  .strictObject({
    from: Ref.describe("The Element the Step starts at: the consumer of a call, the Publisher of an event, or the sender of a reply. An id in this Project, or `project:id`."),
    to: Ref.describe("The Element the Step reaches: the provider of a call, the Subscriber of an event, or the receiver of a reply. An id in this Project, or `project:id`."),
    relationship: Ref.optional().describe("The `id` of the Relationship the Step takes, as an id in this Project or `project:id`. Needed only when several Relationships match the two Elements."),
    summary: Summary.describe("The text on the Step's arrow. One line of plain text, shown wherever space is short. Default: the first paragraph of `description`, else the `channel` for an event, else the Relationship's short text.").optional(),
    description: z.string().optional().describe("The full write-up of the Step, in Markdown, shown in the Step's detail. Without a `summary` its first paragraph, with the Markdown removed, is the text on the arrow."),
    note: z.string().optional().describe("A note shown under the Step."),
    return: z.boolean().optional().describe("`true` makes the Step the reply to a sync Relationship declared from `to` to `from`. An async Relationship has no reply. Default: `false`."),
  })
  .describe("A Step: one interaction of the scenario, which must follow a Relationship in the Model. It is a call from a consumer to its provider, an event from a Publisher to a Subscriber, or with `return: true` a reply.");

/** The UML interaction operators a fragment can have, with the plain meaning shown in the schema and the viewer. */
export const FRAGMENT_OPERATORS = {
  alt: { many: true, description: "Alternatives: exactly one operand runs, the first whose guard holds. The last operand may be `else: true` for the case no guard covers." },
  par: { many: true, description: "Parallel: the operands run at the same time, their Steps interleaving in any order." },
  strict: { many: true, description: "Strict sequencing: the operands run one after another, in the order written." },
  seq: { many: true, description: "Weak sequencing: the operands run in the order written, but Steps on different participants may overlap." },
  opt: { many: false, description: "Optional: the Steps run only if the guard holds." },
  loop: { many: false, description: "Loop: the Steps repeat; the guard says how long, such as `each page`." },
  break: { many: false, description: "Break: if the guard holds, the Steps run and the enclosing fragment is abandoned." },
  critical: { many: false, description: "Critical region: the Steps run without any other interaction interleaving." },
  neg: { many: false, description: "Negative: the Steps are an interaction that must never happen." },
  assert: { many: false, description: "Assertion: the Steps are the only valid behavior; any other is a failure." },
  ignore: { many: false, description: "Ignore: the messages named in the guard may occur anywhere in the Steps and don't matter." },
  consider: { many: false, description: "Consider: only the messages named in the guard matter in the Steps; any others are ignored." },
} as const satisfies Record<string, { many: boolean; description: string }>;

export type FragmentOperator = keyof typeof FRAGMENT_OPERATORS;
export const fragmentOperators = Object.keys(FRAGMENT_OPERATORS) as FragmentOperator[];

/** The operator a Steps entry is written with, or undefined for a Step (or anything else). */
export function fragmentOperatorOf(entry: unknown): FragmentOperator | undefined {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return undefined;
  return fragmentOperators.find((op) => op in entry);
}

/** Where operand `index` of a fragment sits, relative to the fragment's entry: `["alt", 0]`, or `["loop"]` for a single-operand operator. */
export const operandPath = (operator: FragmentOperator, index: number): (string | number)[] => (FRAGMENT_OPERATORS[operator].many ? [operator, index] : [operator]);

/** The operands of a fragment entry as written, each with its path relative to the entry. */
export function operandsOf(entry: Record<string, unknown>, operator: FragmentOperator): { at: (string | number)[]; operand: unknown }[] {
  const raw = entry[operator];
  return (Array.isArray(raw) ? raw : [raw]).map((operand, i) => ({ at: operandPath(operator, i), operand }));
}

export type StepInput = z.input<typeof Step>;
/** One operand of a fragment: its guard (or `else: true`) and its own Steps. */
export type OperandInput = { when?: string; else?: true; steps: StepEntryInput[] };
export type FragmentInput = { [K in FragmentOperator]: { [P in K]: (typeof FRAGMENT_OPERATORS)[K]["many"] extends true ? OperandInput[] : OperandInput } }[FragmentOperator];
/** An entry of `steps`: a Step, or a fragment holding Steps of its own. */
export type StepEntryInput = StepInput | FragmentInput;

const WHEN = "The guard, shown as `[text]` on the fragment: the condition, or what the operand is about. Default: none.";
const STEPS = "The Steps and fragments inside the operand, in order.";

/** An alt's `else` operand may only be the last one. */
function elseLast(operands: readonly object[], ctx: z.RefinementCtx) {
  operands.forEach((o, i) => {
    if ("else" in o && i < operands.length - 1) ctx.addIssue({ code: "custom", path: [i, "else"], message: "`else` belongs on the last operand of an alt only" });
  });
}

/** The operand schemas around `steps`: a guarded operand, and for an alt's last the `else` one. The full form names them, so the JSON Schema and the reference list each once. */
function operandSchemas(steps: z.ZodType, named: boolean) {
  const guarded = z.strictObject({ when: z.string().optional().describe(WHEN), steps: steps.describe(STEPS) }).describe("An operand: an optional guard and the Steps it holds.");
  const otherwise = z.strictObject({ else: z.literal(true).describe("Marks the operand taken when no other guard holds."), steps: steps.describe(STEPS) }).describe("The `else` operand of an alt: the Steps taken when no other operand's guard holds.");
  return named
    ? { guarded: guarded.meta({ id: "Operand", title: "Operand" }), otherwise: otherwise.meta({ id: "ElseOperand", title: "Else operand" }) }
    : { guarded, otherwise };
}

/** The schema of one fragment as written with `operator`, its operands from `operands`. The same for the full and the shallow form. */
function fragmentSchema(operator: FragmentOperator, { guarded, otherwise }: ReturnType<typeof operandSchemas>): z.ZodType {
  const { many, description } = FRAGMENT_OPERATORS[operator];
  const operand = operator === "alt" ? z.union([guarded, otherwise]) : guarded;
  const value = many ? z.array(operand).min(1).superRefine(elseLast) : operand;
  return z.strictObject({ [operator]: value.describe(description) }).describe(description);
}

const stepEntries: z.ZodType<StepEntryInput> = z.lazy(() => StepEntry);
const fullOperands = operandSchemas(z.array(stepEntries), true);

/** A fragment: one UML combined fragment around Steps, written as a map with the operator as its only key. */
export const Fragment = z
  .union(fragmentOperators.map((op) => fragmentSchema(op, fullOperands)) as unknown as [z.ZodType, z.ZodType])
  .meta({ id: "Fragment", title: "Fragment", description: "A UML combined fragment: a frame around Steps, written as a map with the operator (`alt`, `par`, `loop` …) as its only key." }) as z.ZodType<FragmentInput>;

/** An entry of a Dynamic View's `steps`: a Step, or a Fragment. */
export const StepEntry: z.ZodType<StepEntryInput> = z.union([Step, Fragment]).meta({ id: "StepEntry", title: "Step or fragment", description: "A Step, or a Fragment holding Steps of its own." });

/** The shallow schema for a fragment entry: operands are checked, their `steps` left to be checked one by one. */
const shallowFragment = (operator: FragmentOperator): z.ZodType => fragmentSchema(operator, operandSchemas(z.array(z.unknown()), false));

const notAStepEntry = z.custom(() => false, { message: `a Step has \`from\` and \`to\`; a fragment is a map with one operator (${fragmentOperators.join(", ")}) as its key` });

/**
 * One check per entry of a `steps` list, through every fragment: the entry, its
 * path from `path`, and the schema of the form it is written in (a fragment's
 * shallow form by its operator, a Step for a map with `from` or `to`).
 * Checked one by one, a bad entry is reported at its own path, not as a failed union.
 */
export function stepEntryChecks(steps: unknown, path: (string | number)[]): { value: unknown; at: (string | number)[]; schema: z.ZodType }[] {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((value: unknown, i) => {
    const at = [...path, i];
    const operator = fragmentOperatorOf(value);
    if (operator === undefined) {
      const isStep = value !== null && typeof value === "object" && ("from" in value || "to" in value);
      return [{ value, at, schema: isStep ? Step : notAStepEntry }];
    }
    const operands = operandsOf(value as Record<string, unknown>, operator).flatMap(({ at: rel, operand }) =>
      stepEntryChecks(operand !== null && typeof operand === "object" ? (operand as { steps?: unknown }).steps : undefined, [...at, ...rel, "steps"]),
    );
    return [{ value, at, schema: shallowFragment(operator) }, ...operands];
  });
}

/** The issues of a Dynamic View definition, each `steps` entry checked against the form it is written in. */
export function dynamicViewIssues(definition: unknown): z.core.$ZodIssue[] {
  const steps = definition !== null && typeof definition === "object" ? (definition as { steps?: unknown }).steps : undefined;
  return [
    ...(shallowDynamicView.safeParse(definition).error?.issues ?? []),
    ...stepEntryChecks(steps, ["steps"]).flatMap(({ value, at, schema }) => (schema.safeParse(value).error?.issues ?? []).map((issue) => ({ ...issue, path: [...at, ...issue.path] }))),
  ];
}

const dynamicViewFields = {
  title: z.string().describe("The View's display title."),
  folder: FolderPath.optional(),
  summary: Summary.optional(),
  description: z.string().optional().describe("The full write-up of the scenario, in Markdown."),
  tags: z.array(z.string()).optional().describe("Free-form labels for the View."),
  participants: z
    .array(Ref)
    .optional()
    .describe(
      "Elements that take part, in the order to draw them, each as an id in this Project or `project:id`. Participants not listed follow, in the order the Steps first use them. An Element and its own ancestor can't both take part. Default: the order the Steps first use them.",
    ),
};

/** A Saved Dynamic View: one scenario as an ordered list of Steps and fragments, each Step resolved to an existing Relationship. */
export const DynamicView = z
  .strictObject({
    ...dynamicViewFields,
    steps: z.array(StepEntry).describe("The Steps of the scenario, in order. A fragment (`alt`, `par`, `loop` …) holds Steps of its own, and they count in the order they are written."),
  })
  .describe("A Dynamic View: one scenario as an ordered list of Steps, shown as a sequence chart. Its key is the View's id, unique among the Project's Saved Views.");

/** Shallow form used by Load: each `steps` entry is checked on its own, against the Step or the fragment it is written as. */
export const shallowDynamicView = z.strictObject({ ...dynamicViewFields, steps: z.array(z.unknown()) });

export const Views = z
  .strictObject({
    structural: z.record(Id, StructuralView).optional().describe("Structural Views, Infrastructure and Networking Views among them, keyed by id. Other Projects name a View as `project:id`."),
    dynamic: z.record(Id, DynamicView).optional().describe("Dynamic Views, keyed by id. Other Projects name a View as `project:id`."),
  })
  .describe("The Project's Saved Views: `structural` ones, which include Infrastructure and Networking Views, and `dynamic` ones.");

/** One Stop of a Tour: a place in the viewer and what to say about it. */
export const Stop = z
  .strictObject({
    place: z
      .string()
      .min(1)
      .describe(
        "Where the viewer goes: a viewer link such as `#/view/c2?impact=core:mainframe&way=upstream`, or a bare View id such as `c1`. Ids in it may be written bare for this Project, as elsewhere; a link copied from the viewer works as it is.",
      ),
    title: z.string().optional().describe("The Stop's heading in the Tour player. Default: the View's title."),
    say: z.string().min(1).describe("What the reader should see at this Stop, as GitHub-flavored Markdown."),
  })
  .describe("One Stop of a Tour: a place in the viewer and a note about what it shows.");

/** A Tour: a narrated walk through the viewer, one Stop after another. */
export const Tour = z
  .strictObject({
    title: z.string().describe("The Tour's display title."),
    summary: Summary.optional(),
    description: z.string().optional().describe("The full write-up of who the Tour is for and what it covers, in Markdown."),
    stops: z.array(Stop).min(1).describe("The Stops, in the order the Tour plays them."),
  })
  .describe("A Tour: a guided walk through the viewer, Stop by Stop, each with a note. Its key is the Tour's id, unique among the Project's Tours; other Projects name it as `project:id`.");

/**
 * Any other `*.yaml` in a Project: `people`, `systems > services > components`,
 * and top-level `services` and `components` (which attach with `in:`).
 * This full, nested form is what editors validate against.
 */
export const ModelFile = z
  .strictObject({
    people: z.record(Id, Person).optional().describe("Persons, keyed by id. An id is unique in the Project across all its Elements and Deployment Targets."),
    systems: z.record(Id, System).optional().describe("Systems, keyed by id, each with its Services nested under `services`."),
    services: z.record(Id, Service).optional().describe("Services declared at the top level, keyed by id: those outside any System, and those that join a System with `in`."),
    components: z.record(Id, Component).optional().describe("Components declared at the top level, keyed by id. Each names its Service with `in`."),
    targets: z.record(Id, Target).optional().describe("Deployment Targets, keyed by id and nested as they nest. Their ids share the Project's ids with its Elements."),
    deployments: z.array(Deployment).optional().describe("Deployments: which Service runs in which Environment on which Deployment Target, with its URLs."),
    views: Views.optional(),
    tours: z.record(Id, Tour).optional().describe("Tours, keyed by id: guided walks through the viewer, one Stop at a time."),
  })
  .describe("A Project file: any `.yaml` file in a Project folder other than `project.yaml`.");

export type ElementKind = "person" | "system" | "service" | "component";

/** The map key each kind is declared under. */
export const collectionOf = { person: "people", system: "systems", service: "services", component: "components" } as const satisfies Record<ElementKind, string>;

export const kindOfCollection: Record<string, ElementKind> = Object.fromEntries(
  Object.entries(collectionOf).map(([kind, key]) => [key, kind as ElementKind]),
);

/** The kind each kind may contain, if any: System › Service › Component. */
export const childKindOf: Record<ElementKind, ElementKind | undefined> = {
  person: undefined,
  system: "service",
  service: "component",
  component: undefined,
};

/** The kind a top-level `in:` must name, for kinds that can attach with it. */
export const parentKindOf: Record<ElementKind, ElementKind | undefined> = {
  person: undefined,
  system: undefined,
  service: "system",
  component: "service",
};

const children = z.record(Id, z.unknown()).optional();

/**
 * Shallow forms used by Load: each Element is checked on its own, with its
 * children left to their own checks, so one bad declaration still registers
 * its id and nothing is reported twice.
 */
export const shallow = {
  file: z.strictObject({
    people: children,
    systems: children,
    services: children,
    components: children,
    targets: children,
    deployments: z.array(z.unknown()).optional(),
    views: z.strictObject({ structural: children, dynamic: children }).optional(),
    tours: children,
  }),
  view: shallowView,
  dynamicView: shallowDynamicView,
  target: z.strictObject({ ...targetFields, targets: children }),
  deployment: Deployment,
  person: Person,
  system: System.extend({ services: children }),
  service: Service.extend({ components: children }),
  component: Component,
} as const;

/** Top-level keys that may appear only in `workspace.yaml`. */
export const workspaceOnlyKeys = ["teams", "environments"] as const;

export type TeamInput = z.infer<typeof Team>;
export type EnvironmentInput = z.infer<typeof Environment>;
export type RelationshipInput = z.infer<typeof Relationship>;
export type ServiceInput = z.infer<typeof Service>;
export type ModelFileInput = z.infer<typeof ModelFile>;
export type StructuralViewInput = z.infer<typeof StructuralView>;
export type DynamicViewInput = z.infer<typeof DynamicView>;
export type SelectorInput = z.infer<typeof Selector>;
export type LensInput = z.infer<typeof Lens>;
export type TourInput = z.infer<typeof Tour>;
