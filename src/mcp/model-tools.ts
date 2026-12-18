import { z } from "zod";
import { getDeployments } from "../core/deployments.ts";
import { listAdrs } from "../core/adrs.ts";
import { formatGaps, gapNames, listGaps } from "../core/gaps.ts";
import { listOwned } from "../core/ownership.ts";
import { deriveEdges, levelOf } from "../core/query.ts";
import { listViews } from "../core/views/index.ts";
import { search } from "../core/search.ts";
import { shortText } from "../core/short-text.ts";
import { suggest } from "../core/suggest.ts";
import { teamCode } from "../core/team-code.ts";
import { BundleElement, BundleRelationship } from "../schema/bundle.ts";
import { count, kindName, label, listHead, ownedKindName, statusLabel, instancesLabel, issueCounts, where } from "./format.ts";
import { notFound, fail, ok } from "./result.ts";
import { AdrSummary, DeploymentResult, Edge, ElementKind, ElementSummary, Limit, OwnedKind, QualifiedId } from "./schemas.ts";
import { adrSummary, cutGroups, deploymentResult, page, summary, viewerLink } from "./shape.ts";
import { defineTool, type ToolHost } from "./tools.ts";

/** The Model's Elements, Deployments, Teams and Environments. */
export function registerModelTools(host: ToolHost): void {
  const { source, viewerUrl, writable } = host;

  defineTool(
    host,
    "get_workspace_info",
    "read",
    {
      title: "Workspace info",
      description: "Where this server reads the Workspace from, the commit it reflects, whether write tools are allowed, and how big the Model is.",
      input: z.object({}),
      output: z.object({
        source: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("checkout"), root: z.string() }),
          z.object({ kind: z.literal("bundle"), location: z.string() }),
        ]),
        commit: z.string().nullable(),
        writesAllowed: z.boolean(),
        counts: z.object({ projects: z.number(), elements: z.number(), teams: z.number(), environments: z.number() }),
        issues: z.object({ errors: z.number(), warnings: z.number() }),
        viewerUrl: z.string().optional(),
      }),
    },
    (_, { bundle, issues }) => {
      const counts = { projects: bundle.projects.length, elements: bundle.elements.length, teams: bundle.teams.length, environments: bundle.environments.length };
      const { errors, warnings } = issueCounts(issues);
      const data = {
        source: source.kind === "checkout" ? { kind: source.kind, root: source.root } : { kind: source.kind, location: source.location },
        commit: bundle.commit,
        writesAllowed: writable !== undefined,
        counts,
        issues: { errors, warnings },
        ...(viewerUrl ? { viewerUrl } : {}),
      };
      const at = bundle.commit ? `at ${bundle.commit.slice(0, 7)}` : "with no commit";
      return ok(
        data,
        [
          `Workspace from a ${source.kind === "checkout" ? "checkout" : "Bundle"} ${at} (${where(source)}); writes ${writable ? "allowed" : "off"}.`,
          `- ${counts.projects} Projects, ${counts.elements} Elements, ${counts.teams} Teams, ${counts.environments} Environments`,
          `- ${errors} errors, ${warnings} warnings from check`,
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "get_element",
    "read",
    {
      title: "Get Element",
      description:
        "One Element by qualified id (project:id): its fields, Owner Team, parent and children, the Relationships declared on it in and out, the edges derived onto it from its descendants', a Service's Deployments with their URLs, the Dynamic Views it takes part in (as a participant, or as the broker of an event Step), the ADRs linking it or its descendants (as list_adrs gives them), and the file and line it is declared at.",
      input: z.object({ id: QualifiedId }),
      output: z.object({
        element: BundleElement,
        owner: z.object({ id: z.string(), name: z.string() }).nullable(),
        parent: ElementSummary.nullable(),
        children: z.array(ElementSummary),
        deployments: z.array(DeploymentResult),
        relationships: z.object({ in: z.array(BundleRelationship), out: z.array(BundleRelationship) }),
        derived: z.object({ in: z.array(Edge), out: z.array(Edge) }),
        dynamicViews: z.array(z.object({ id: z.string(), title: z.string() })),
        adrs: z.array(AdrSummary),
        viewerUrl: z.string().optional(),
      }),
    },
    ({ id }, { bundle }) => {
      const element = bundle.elements.find((e) => e.id === id);
      if (!element) return notFound("Element", id, bundle.elements.map((e) => e.id));
      const parent = bundle.elements.find((e) => e.id === element.parent);
      const children = bundle.elements.filter((e) => e.parent === id);
      const team = bundle.teams.find((t) => t.id === element.owner);
      const deployments = getDeployments(bundle, id).map(deploymentResult);
      const relationships = { in: bundle.relationships.filter((r) => r.to === id), out: bundle.relationships.filter((r) => r.from === id) };
      const declaredBeneath = (e: z.output<typeof Edge>) => e.relationships.some((r) => r.from !== e.from || r.to !== e.to);
      const derived = deriveEdges(bundle, levelOf(element)).filter(declaredBeneath);
      const derivedEdges = { in: derived.filter((e) => e.to === id), out: derived.filter((e) => e.from === id) };
      const dynamicViews = listViews(bundle, { kind: "dynamic", element: id }).map((v) => ({ id: v.id, title: v.title }));
      const data = {
        element,
        owner: team ? { id: team.id, name: team.name } : null,
        parent: parent ? summary(parent) : null,
        children: children.map(summary),
        deployments,
        relationships,
        derived: derivedEdges,
        dynamicViews,
        adrs: listAdrs(bundle, { element: id }).map(adrSummary),
        ...viewerLink(viewerUrl, bundle, id),
      };
      const aside = (r: BundleRelationship) => {
        const short = shortText(r);
        return short ? ` (${short})` : "";
      };
      const fields: [string, unknown][] = [
        ["summary", element.summary],
        ["description", element.description],
        ["type", element.kind === "service" && element.type !== "app" ? element.type : null],
        ["technology", "technology" in element ? element.technology : null],
        ["external", "external" in element && element.external ? "yes" : null],
        ["tags", element.tags.join(", ")],
        ["repository", "repository" in element ? element.repository : null],
        ["links", element.links.map((l) => `[${l.label}](${l.url})`).join(", ")],
        ["metadata", Object.entries(element.metadata).map(([k, v]) => `${k}: ${v}`).join(", ")],
        ["children", children.map(label).join(", ")],
        ["deployments", deployments.map((d) => `${d.environment} on ${d.target}${d.url ? ` (${d.url})` : ""}`).join(", ")],
        ["uses", relationships.out.map((r) => `${r.to}${aside(r)}`).join(", ")],
        ["used by", relationships.in.map((r) => `${r.from}${aside(r)}`).join(", ")],
        ["ADRs", data.adrs.map((a) => `${a.id} ${a.title} (${statusLabel(a)})`).join(", ")],
        [
          "derived",
          [...derivedEdges.out.map((e) => `→ ${e.to} (${count(e.relationships.length, "Relationship")})`), ...derivedEdges.in.map((e) => `← ${e.from} (${count(e.relationships.length, "Relationship")})`)].join(", "),
        ],
        ["Dynamic Views", dynamicViews.map((v) => v.id).join(", ")],
      ];
      return ok(
        data,
        [
          `${kindName[element.kind]} ${label(element)}, owned by ${element.owner || "no Team"}${parent ? `, in ${parent.id}` : ""}; ${element.source.file}:${element.source.line}.`,
          ...fields.filter(([, v]) => v).map(([k, v]) => `- ${k}: ${String(v)}`),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "search_elements",
    "read",
    {
      title: "Search Elements",
      description:
        "Find Elements whose qualified id or name contains the query, or the Service behind a URL or host (a Deployment's url or an endpoint; a longer URL below one also matches). Case-insensitive. Exact matches come first, then prefixes, then the rest, each by id. A URL match carries the Deployment it matched.",
      input: z.object({
        query: z.string().min(1),
        kind: ElementKind.optional(),
        limit: Limit,
      }),
      output: z.object({
        query: z.string(),
        total: z.number(),
        truncated: z.boolean(),
        elements: z.array(
          ElementSummary.extend({
            owner: z.string(),
            parent: z.string().nullable(),
            deployment: z.object({ environment: z.string(), target: z.string(), url: z.string() }).optional(),
            viewerUrl: z.string().optional(),
          }),
        ),
      }),
    },
    ({ query, kind, limit }, { bundle }) => {
      // Paged before linking: each viewerLink walks the whole Bundle, so only the returned page pays for it.
      const { items: hits, total, truncated } = page(search(bundle, query, { kind }), limit);
      const items = hits.map(({ element: e, deployment }) => ({
        id: e.id,
        kind: e.kind,
        name: e.name,
        owner: e.owner,
        parent: e.parent,
        ...(deployment ? { deployment } : {}),
        ...viewerLink(viewerUrl, bundle, e.id),
      }));
      const head =
        total === 0
          ? `No Elements match "${query}".`
          : `${total} ${total === 1 ? "Element matches" : "Elements match"} "${query}"${truncated ? `; showing the first ${limit}` : ""}.`;
      return ok(
        { query, total, truncated, elements: items },
        [
          head,
          ...items.map(
            (e) =>
              `- ${label(e)}: ${kindName[e.kind]}, ${e.owner || "no Team"}${e.deployment ? `; URL ${e.deployment.url} in ${e.deployment.environment}` : ""}`,
          ),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "get_deployments",
    "read",
    {
      title: "Get Deployments",
      description:
        "Where a Service runs: each Deployment's Environment, its full Deployment Target chain (outermost first), main url, named endpoints, `instances` (a count, or {min, max} for autoscale) and the `networks` (Network Target ids) it is attached to; `targetPath` is its hosting placement, `networks` its network placements. Pass `environment` for one Environment, e.g. a Service's URL in staging.",
      input: z.object({
        service: QualifiedId.describe("The Service's qualified id, project:id"),
        environment: z.string().min(1).optional().describe("An Environment id, such as prod or staging"),
        limit: Limit,
      }),
      output: z.object({
        service: ElementSummary,
        environment: z.string().nullable(),
        total: z.number(),
        truncated: z.boolean(),
        deployments: z.array(DeploymentResult),
      }),
    },
    ({ service: id, environment, limit }, { bundle }) => {
      const service = bundle.elements.find((e) => e.id === id);
      if (!service) return notFound("Service", id, bundle.elements.filter((e) => e.kind === "service").map((e) => e.id));
      if (service.kind !== "service") return fail("invalid_input", `"${id}" is a ${kindName[service.kind]}, not a Service; only Services have Deployments.`);
      if (environment !== undefined && !bundle.environments.some((e) => e.id === environment)) {
        const near = suggest(environment, bundle.environments.map((e) => e.id));
        return fail("not_found", `No Environment "${environment}".`, near ? [near] : undefined);
      }
      const { items, total, truncated } = page(getDeployments(bundle, id, environment).map(deploymentResult), limit);
      const inEnvironment = environment ? ` in ${environment}` : "";
      const head =
        total === 0 ? `${label(service)} has no Deployments${inEnvironment}.` : `${label(service)} has ${count(total, "Deployment")}${inEnvironment}${truncated ? `; showing the first ${limit}` : ""}.`;
      return ok(
        { service: summary(service), environment: environment ?? null, total, truncated, deployments: items },
        [
          head,
          ...items.map((d) => {
            const chain = d.targetPath.length ? d.targetPath.map((t) => t.id).join(" › ") : d.target;
            const urls = [d.url ?? "no URL", ...d.endpoints.map((e) => `${e.name}: ${e.url}`)].join("; ");
            return `- ${d.environment} on ${chain}${instancesLabel(d.instances)}${d.networks.length ? `, in ${d.networks.join(", ")}` : ""}: ${urls}`;
          }),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "list_teams",
    "read",
    {
      title: "List Teams",
      description: "Every Team defined in the Workspace, with its code (the short tag on every box it owns) and how many Elements it owns.",
      input: z.object({ limit: Limit }),
      output: z.object({
        total: z.number(),
        truncated: z.boolean(),
        teams: z.array(z.object({ id: z.string(), name: z.string(), code: z.string(), summary: z.string().nullable(), description: z.string().nullable(), links: z.array(z.object({ label: z.string(), url: z.string() })), elements: z.number() })),
      }),
    },
    ({ limit }, { bundle }) => {
      const teams = bundle.teams.map((t) => ({ id: t.id, name: t.name, code: teamCode(t), summary: t.summary, description: t.description, links: t.links, elements: bundle.elements.filter((e) => e.owner === t.id).length }));
      const { items, total, truncated } = page(teams, limit);
      return ok(
        { total, truncated, teams: items },
        [
          listHead(total, "Team", truncated, limit),
          ...items.map((t) => {
            const short = shortText(t);
            return `- ${label(t)}, code ${t.code}: owns ${count(t.elements, "Element")}${short ? `; ${short}` : ""}`;
          }),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "list_environments",
    "read",
    {
      title: "List Environments",
      description: "Every Environment defined in the Workspace.",
      input: z.object({ limit: Limit }),
      output: z.object({
        total: z.number(),
        truncated: z.boolean(),
        environments: z.array(z.object({ id: z.string(), name: z.string(), summary: z.string().nullable(), description: z.string().nullable() })),
      }),
    },
    ({ limit }, { bundle }) => {
      const environments = bundle.environments.map((e) => ({ id: e.id, name: e.name, summary: e.summary, description: e.description }));
      const { items, total, truncated } = page(environments, limit);
      return ok(
        { total, truncated, environments: items },
        [listHead(total, "Environment", truncated, limit), ...items.map((e) => {
          const short = shortText(e);
          return `- ${label(e)}${short ? `: ${short}` : ""}`;
        })].join("\n"),
      );
    },
  );
}

/** Where the Model has gaps, and what each Team owns. */
export function registerOwnershipTools(host: ToolHost): void {
  defineTool(
    host,
    "list_gaps",
    "read",
    {
      title: "List gaps",
      description:
        "What the Model leaves empty, grouped by Project and Owner Team: an Element's `description` when it has no `summary` either; a Service's or Component's `technology`; for a Service you run (not external) its `repository` (types `app`, `web`, `mobile`), its `deployments` when it has none (any type but `mobile`), and `api-docs` (types `app`, `web`) when a non-Person calls it and no `links` label or Deployment `endpoints` name mentions api, openapi or swagger; a Relationship's `description` when it has no `summary` either, and `technology`, and an async one's `channel`; a Deployment `url` of an `app` or `web` Service you run. Tags, links, metadata and Owners are never gaps. Use it to find what to fill.",
      input: z.object({
        project: z.string().min(1).optional().describe("Only this Project's gaps"),
        owner: z.string().min(1).optional().describe("Only the gaps of items this Team owns"),
      }),
      output: z.object({
        total: z.number(),
        gaps: z.array(
          z.object({
            project: z.string(),
            owner: z.string(),
            item: z.object({ kind: z.enum(["element", "relationship", "deployment"]), id: z.string() }),
            missing: z.array(z.enum(gapNames)),
          }),
        ),
      }),
    },
    ({ project, owner }, { bundle }) => {
      if (project !== undefined && !bundle.projects.some((p) => p.id === project)) return notFound("Project", project, bundle.projects.map((p) => p.id));
      if (owner !== undefined && !bundle.teams.some((t) => t.id === owner)) return notFound("Team", owner, bundle.teams.map((t) => t.id));
      const gaps = listGaps(bundle, { project, owner });
      return ok({ total: gaps.length, gaps }, gaps.length ? `${count(gaps.length, "item")} with gaps.\n${formatGaps(gaps, bundle)}` : "No gaps.");
    },
  );

  defineTool(
    host,
    "list_owned",
    "read",
    {
      title: "List owned",
      description:
        "The Elements and Deployment Targets a Team owns, grouped by kind, each with counts of the other Teams upstream (depending on it) and downstream (it depends on). An Element is listed under its own Owner, whoever owns its parent.",
      input: z.object({
        team: z.string().min(1).describe("A Team id"),
        kind: OwnedKind.optional(),
        limit: Limit,
      }),
      output: z.object({
        team: z.string(),
        kind: OwnedKind.nullable(),
        total: z.number(),
        truncated: z.boolean(),
        groups: z.array(
          z.object({
            kind: OwnedKind,
            total: z.number(),
            items: z.array(z.object({ id: z.string(), name: z.string(), parent: z.string().nullable(), upstreamTeams: z.number(), downstreamTeams: z.number() })),
          }),
        ),
      }),
    },
    ({ team, kind, limit }, { bundle }) => {
      const found = bundle.teams.find((t) => t.id === team);
      if (!found) return notFound("Team", team, bundle.teams.map((t) => t.id));
      const result = listOwned(bundle, team, kind);
      const groups = cutGroups(result.groups, "items", limit);
      const truncated = result.total > limit;
      const teams = (n: number, way: string) => count(n, `${way} Team`);
      return ok(
        { ...result, truncated, groups },
        [
          `${label(found)} owns ${count(result.total, "item")}${kind ? ` of kind ${kind}` : ""}${truncated ? `; showing the first ${limit}` : ""}.`,
          ...groups.flatMap((g) => [
            `${ownedKindName[g.kind]}:`,
            ...g.items.map((i) => {
              const parentElement = bundle.elements.find((e) => e.id === i.parent);
              const elsewhere = parentElement && parentElement.owner !== team ? `, in ${i.parent}` : "";
              return `- ${label(i)}${elsewhere}: ${teams(i.upstreamTeams, "upstream")}, ${teams(i.downstreamTeams, "downstream")}`;
            }),
          ]),
        ].join("\n"),
      );
    },
  );
}
