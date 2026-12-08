import { z } from "zod";
import { nodeFileSystem } from "../core/fs.ts";
import type { SkippedCheck } from "../core/projects-alone.ts";
import { issueMessage, withDocs } from "../core/rules/index.ts";
import { write, type SourceRef, type WriteItem, type WriteRequest, type WriteResult } from "../writer/index.ts";
import { reason } from "./errors.ts";
import { ElementKind } from "./schemas.ts";
import { fail, type ToolOutcome } from "./result.ts";
import { defineTool, type ToolHost } from "./tools.ts";

const Project = z.string().min(1).describe("The Project to edit, by id");
const Bare = z.string().min(1);
const Ref = z.string().min(1).describe("An id in this Project (bare), or project:id");
const DryRun = z.boolean().default(false).describe("Check the write and return its diff without changing any file");
const Fields = z
  .record(z.string(), z.unknown())
  .default({})
  .describe("Fields to set, as in YAML; null removes a field. Fields not given are left as they are.");

const WriteOutput = z.object({
  action: z.enum(["created", "updated", "removed", "unchanged"]),
  id: z.string().nullable().describe("The qualified id written (bare for a Team, Environment or Project); null for a Deployment, or a Relationship without one"),
  from: z.string().optional(),
  to: z.string().optional(),
  service: z.string().optional(),
  environment: z.string().optional(),
  target: z.string().optional(),
  files: z.array(z.string()),
  repositories: z.array(z.string()).describe("The Project repositories (entry `path`) among `files`: commit there, then update the pin in the Workspace repository"),
  diff: z.string(),
  dryRun: z.boolean(),
  skipped: z.array(z.object({ rule: z.string(), scope: z.enum(["all", "other-projects"]) })).optional().describe("Projects-alone mode: the checks this write was not validated against"),
});

/**
 * The Model write tools: thin adapters over the YAML writer. Each edits the
 * checkout's YAML in place, refuses with `validation_failed` if the edit
 * would introduce an error, takes `dry_run` and returns a unified diff.
 * They never touch git. With writes off (a Bundle source, or HTTP
 * without --allow-writes) each returns `read_only` with that reason.
 */
export function registerWriteTools(host: ToolHost): void {
  const fs = nodeFileSystem();

  const writeTool = <I extends z.ZodObject>(
    name: string,
    op: WriteRequest["op"],
    config: { title: string; description: string; input: I; destructive?: boolean; idempotent?: boolean },
  ) =>
    defineTool(host, name, "write", { ...config, output: WriteOutput }, async (args, checkout) => {
      const { dry_run: dryRun, ...fields } = args as { dry_run: boolean };
      try {
        return outcome(await write({ fs, root: checkout.root, projectsAlone: checkout.checkout.projectsAlone }, { op, ...fields } as WriteRequest, { dryRun }));
      } catch (error) {
        return fail("source_unavailable", `Could not write the Workspace at ${checkout.root}: ${reason(error)}`);
      }
    });

  writeTool(
    "upsert_element",
    "upsert-element",
    {
      title: "Add or update an Element",
      description: [
        "Adds an Element, or updates the fields of an existing one, in its Project's YAML; comments and formatting are kept.",
        "A new Element goes into its parent's file; with `file` as well, it goes top-level there and attaches with `in:`. A new top-level Element goes into `file` (relative to the Project's folder), else `model.yaml`.",
      ].join(" "),
      input: z.object({
        project: Project,
        kind: ElementKind,
        id: Ref,
        fields: Fields,
        parent: Ref.optional().describe("The parent Element, for a new Service or Component"),
        file: z.string().optional().describe("For a new Element: a .yaml file relative to the Project's folder"),
        dry_run: DryRun,
      }),
    },
  );

  writeTool(
    "upsert_relationship",
    "upsert-relationship",
    {
      title: "Add or update a Relationship",
      description: [
        "Adds a Relationship from a consumer Element in this Project to its provider, or updates one, under the consumer's `relationships`; comments and formatting are kept.",
        "A Relationship is named by (from, to) plus `id` if given. With no id and several on the pair, returns `ambiguous` with each candidate's file:line.",
      ].join(" "),
      input: z.object({
        project: Project,
        from: Ref.describe("The consumer Element, in this Project"),
        to: Ref.describe("The provider Element: an id in this Project, or project:id"),
        fields: Fields,
        id: Ref.optional().describe("The Relationship's id, to pick one of several on a pair or to give a new one an id"),
        dry_run: DryRun,
      }),
    },
  );

  writeTool(
    "remove_element",
    "remove-element",
    {
      title: "Remove an Element",
      description:
        "Removes an Element and the Relationships declared under it. Refused while anything still references it (an Element in it, a Relationship to or via it, a Deployment of it, an ADR linking it), with each reference's file:line; nothing cascades.",
      input: z.object({ project: Project, id: Ref, dry_run: DryRun }),
      destructive: true,
    },
  );

  writeTool(
    "remove_relationship",
    "remove-relationship",
    {
      title: "Remove a Relationship",
      description: "Removes one Relationship, named by (from, to) plus `id` if given. With no id and several on the pair, returns `ambiguous` with each candidate's file:line.",
      input: z.object({ project: Project, from: Ref, to: Ref, id: Ref.optional(), dry_run: DryRun }),
      destructive: true,
    },
  );

  writeTool(
    "upsert_target",
    "upsert-target",
    {
      title: "Add or update a Deployment Target",
      description: [
        "Adds a Deployment Target, or updates the fields of an existing one (name, kind, description, owner, tags, links); comments and formatting are kept.",
        "A new Target nests under `parent` in the parent's file. A new top-level one goes into `file` (relative to the Project's folder), else `model.yaml`.",
        "`kind` is free text printed as written in the Target's header, so keep it short: `region`, `az`, `vnet`, `snet`, `vm`, `aks`, `ns`, `asp`, not `availability-zone` or `subnet`.",
      ].join(" "),
      input: z.object({
        project: Project,
        id: Ref,
        fields: Fields,
        parent: Ref.optional().describe("The Target to nest a new one under"),
        file: z.string().optional().describe("For a new top-level Target: a .yaml file relative to the Project's folder"),
        dry_run: DryRun,
      }),
    },
  );

  writeTool(
    "remove_target",
    "remove-target",
    {
      title: "Remove a Deployment Target",
      description: "Removes a Deployment Target. Refused while a Target is nested in it, a Deployment uses it or an ADR links it, with each reference's file:line; nothing cascades.",
      input: z.object({ project: Project, id: Ref, dry_run: DryRun }),
      destructive: true,
    },
  );

  const Triple = {
    service: Ref.describe("The Service deployed: an id in this Project, or project:id"),
    environment: Bare.describe("The Environment, by bare id"),
    target: Ref.describe("The Deployment Target: an id in this Project, or project:id"),
  };

  writeTool(
    "upsert_deployment",
    "upsert-deployment",
    {
      title: "Add or update a Deployment",
      description: [
        "Adds a Deployment, or updates the fields (url, endpoints, instances) of the one its (service, environment, target) triple names, in this Project's YAML; comments and formatting are kept.",
        "`instances` is a whole number for a fixed count, such as 3, or {min, max} for an autoscale range, such as {min: 2, max: 10}; leave it out for one instance.",
        "Use it for interchangeable copies on one Target (an App Service plan running N workers); when placement matters (one per availability zone or VM), add separate Deployments on separate Targets instead.",
        "A new one goes into `file` (relative to the Project's folder), else beside the Project's other Deployments, else into `model.yaml`.",
      ].join(" "),
      input: z.object({
        project: Project,
        ...Triple,
        fields: Fields,
        file: z.string().optional().describe("For a new Deployment: a .yaml file relative to the Project's folder"),
        dry_run: DryRun,
      }),
    },
  );

  writeTool(
    "remove_deployment",
    "remove-deployment",
    {
      title: "Remove a Deployment",
      description: "Removes the Deployment its (service, environment, target) triple names from this Project's YAML.",
      input: z.object({ project: Project, ...Triple, dry_run: DryRun }),
      destructive: true,
    },
  );

  writeTool(
    "upsert_team",
    "upsert-team",
    {
      title: "Add or update a Team",
      description: "Adds a Team to workspace.yaml, or updates the fields (name, code, description, links) of an existing one; comments and formatting are kept.",
      input: z.object({ id: Bare.describe("The Team's bare id"), fields: Fields, dry_run: DryRun }),
    },
  );

  writeTool(
    "upsert_environment",
    "upsert-environment",
    {
      title: "Add or update an Environment",
      description: "Adds an Environment to workspace.yaml, or updates the fields (name, description) of an existing one; comments and formatting are kept.",
      input: z.object({ id: Bare.describe("The Environment's bare id"), fields: Fields, dry_run: DryRun }),
    },
  );

  writeTool(
    "upsert_view",
    "upsert-view",
    {
      title: "Add or update a Saved View",
      description: [
        "Adds a Saved View to a Project's YAML, or replaces an existing one's definition; comments on keys left unchanged are kept.",
        "`definition` has the YAML structure. A structural or Deployment View (under `views: structural:`): title, folder?, level (c1|c2|c3|deployment), include/exclude selectors (an id; {element, with, upstream, downstream}; {team}; {tag}; {from, to, paths}), expand, collapse, direction, lens, and for a Deployment View environment and targets.",
        "A Dynamic View (under `views: dynamic:`, chosen by `steps`): title, folder?, participants? (fixes their order), and steps, each a Step {from, to, relationship?, description?, note?, return?} or a fragment, a UML combined fragment holding Steps of its own, written as a map with the operator as its only key. Multi-operand operators take a list of operands, `alt`, `par`, `strict` and `seq`: `{alt: [{when: cache hit, steps: [...]}, {else: true, steps: [...]}]}`; the others take one operand, `opt`, `loop`, `break`, `critical`, `neg`, `assert`, `ignore` and `consider`: `{loop: {when: each page, steps: [...]}}`. An operand's `when` is its guard; `else: true` (instead of `when`, on the last `alt` operand only) is the case no guard covers. Steps count in document order through every fragment. Each Step must resolve to one Relationship: a call from → to, an event written publisher → subscriber (resolving to the subscriber's `via` subscription), or with return: true the reply to a sync Relationship to → from; name `relationship` (its id) when several match.",
        "`folder` (optional, `/` nests, such as Providers/Sync) is where the viewer lists the View. Ids are bare in this Project, or project:id.",
        "A new View goes into `file` (relative to the Project's folder), else `model.yaml`.",
      ].join(" "),
      input: z.object({
        project: Project,
        id: Ref.describe("The View's id, unique among this Project's Views"),
        definition: z.record(z.string(), z.unknown()).describe("The View as written in YAML"),
        file: z.string().optional().describe("For a new View: a .yaml file relative to the Project's folder"),
        dry_run: DryRun,
      }),
    },
  );

  writeTool(
    "remove_view",
    "remove-view",
    {
      title: "Remove a Saved View",
      description: "Removes a Saved View from its Project's YAML. Refused while an ADR links it, with each reference's file:line.",
      input: z.object({ project: Project, id: Ref, dry_run: DryRun }),
      destructive: true,
    },
  );

  writeTool(
    "propose_adr",
    "propose-adr",
    {
      title: "Propose an ADR",
      description: [
        "Writes a Proposed ADR to <project>/adr/NNNN-slug.md, taking the next free number in the Project, with `status: proposed` and today's date.",
        "With no `body`, fills the Project's adr/template.md, else the Workspace's adr-template.md, else MADR minimal ({{title}}, {{date}}, {{elements}}, {{views}}). With `body`, writes it under a `# ` title.",
        "`elements` (Elements and Deployment Targets), `views` (Saved Views) and `supersedes` (ADRs, NNNN or project:NNNN) are checked against the Workspace. Accepting it is a status and date edit in the pull request.",
      ].join(" "),
      input: z.object({
        project: Project.describe("The Project that owns the decision, by id"),
        title: z.string().min(1).describe("The decision, as the ADR's `# ` title"),
        elements: z.array(Ref).optional().describe("Elements and Deployment Targets the decision affects"),
        views: z.array(Ref).optional().describe("Saved Views the decision affects"),
        supersedes: z.array(z.string().min(1)).optional().describe("ADRs this one replaces once accepted: NNNN in this Project, or project:NNNN"),
        body: z.string().optional().describe("The markdown body; the template is filled when left out"),
        dry_run: DryRun,
      }),
      idempotent: false,
    },
  );

  writeTool(
    "create_project",
    "create-project",
    {
      title: "Create a Project",
      description: "Writes a new Project's project.yaml into `folder` (relative to the Workspace root, or to the `root` of the Project repository named by `repository`; `<id>/` by default). Refused for an id already in use, and for a folder inside another Project or holding one.",
      input: z.object({
        id: Bare.describe("The new Project's id"),
        name: z.string().min(1),
        owner: Bare.describe("The owning Team, by bare id"),
        folder: z.string().optional().describe("The Project's folder, relative to the Workspace root, or to the repository's root when `repository` is given"),
        repository: z.string().min(1).optional().describe("A `repositories:` entry's `path`: create the Project in that Project repository. Refused when unknown"),
        dry_run: DryRun,
      }),
      idempotent: false,
    },
  );
}

function outcome(result: WriteResult): ToolOutcome {
  if (!result.ok) {
    const { code, message, suggestions, issues, candidates, references } = result;
    const refs = (title: string, list: SourceRef[] | undefined) => (list?.length ? [title, ...list.map((r) => `- ${r.file}:${r.line} ${r.what}`)] : []);
    const detailText = [
      ...(issues?.length ? ["Issues:", ...issues.map((i) => `- ${i.file}:${i.line} ${i.rule}: ${issueMessage(i)}`)] : []),
      ...refs("Candidates:", candidates),
      ...refs("Referenced by:", references),
    ].join("\n");
    const details = { ...(issues ? { issues: issues.map(withDocs) } : {}), ...(candidates ? { candidates } : {}), ...(references ? { references } : {}) };
    return { ok: false, code, message, ...(suggestions ? { suggestions } : {}), details, ...(detailText ? { detailText } : {}) };
  }
  const { item, subject, action, files, repositories, diff, dryRun, skipped } = result;
  const what = describe(item, subject);
  const verb = dryRun && action !== "unchanged" ? `would be ${action}` : action;
  const head = `${what} ${verb}${files.length ? ` in ${files.join(", ")}` : ""}${dryRun ? " (dry run; nothing written)" : ""}.`;
  return {
    ok: true,
    data: {
      action,
      id: subject.id ?? null,
      ...(item === "relationship" ? { from: subject.from, to: subject.to } : {}),
      ...(item === "deployment" ? { service: subject.service, environment: subject.environment, target: subject.target } : {}),
      files,
      repositories,
      diff,
      dryRun,
      ...(skipped ? { skipped } : {}),
    },
    text: [head, ...(repositories.length && !dryRun ? [note(repositories)] : []), ...(diff ? [`\`\`\`diff\n${diff}\`\`\``] : []), ...(skipped ? [skippedText(skipped)] : [])].join("\n\n"),
  };
}

const note = (repositories: string[]) =>
  `Note: this edits ${repositories.length === 1 ? "the Project repository" : "Project repositories"} ${repositories.join(", ")}. Nothing was committed: commit there, then update the pin in the Workspace repository.`;

function skippedText(skipped: readonly SkippedCheck[]): string {
  return ["Skipped, because they need the rest of the Workspace:", ...skipped.map(({ rule, scope }) => `- ${rule}${scope === "all" ? "" : " (references into other Projects)"}`)].join("\n");
}

function describe(item: WriteItem, subject: Record<string, string | null>): string {
  switch (item) {
    case "relationship":
      return `Relationship ${subject.from} -> ${subject.to}${subject.id ? ` (${subject.id})` : ""}`;
    case "deployment":
      return `Deployment of ${subject.service} to ${subject.environment} on ${subject.target}`;
    case "target":
      return `Deployment Target ${subject.id}`;
    case "view":
      return `Saved View ${subject.id}`;
    case "adr":
      return `ADR ${subject.id}`;
    default:
      return `${item[0]!.toUpperCase()}${item.slice(1)} ${subject.id}`;
  }
}
