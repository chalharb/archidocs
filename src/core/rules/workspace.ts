import type { IssueDraft, Project } from "../model.ts";
import { qualified } from "../refs.ts";
import { teamCode } from "../team-code.ts";
import { didYouMean } from "../suggest.ts";
import { viewTeamRefs } from "./context.ts";
import { base, cart, payments, relating, withServices } from "./examples.ts";
import { at, findings, wellFormedButUnknown } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

/** A Workspace with the `payments` Project in a Project repository at `payments-repo`. */
const inPaymentsRepo = {
  ...base,
  "workspace.yaml": `${base["workspace.yaml"]}repositories:\n  - path: payments-repo\n`,
  ...Object.fromEntries(Object.entries(payments).map(([path, text]) => [`payments-repo/archidocs/${path}`, text])),
};
const repositoryName = (p: Project) => (p.repository === undefined ? "the Workspace repository" : `Project repository "${p.repository}"`);
/** For two Projects from different repositories, names both. */
const repositories = (p: Project) => (p.duplicateOf && p.duplicateOf.repository !== p.repository ? ` (${repositoryName(p.duplicateOf)}); this one is in ${repositoryName(p)}` : "");

export const workspaceRules: RuleDefinition[] = [
  {
    id: "yaml-syntax",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A file can't be parsed as YAML.",
    why: "Nothing in a file that can't be parsed reaches the Model. Everything it declares goes missing, and every reference to those ids fails as well.",
    fix: "Correct the YAML syntax at the reported position.",
    related: ["invalid-adr-frontmatter"],
    example: {
      failing: withServices("services:\n  web:\n    name: [Web\n"),
      passing: withServices("services:\n  web:\n    name: Web\n"),
    },
    check: ({ ws }) =>
      ws.files.flatMap((file) => {
        const e = file.parsed.syntaxError;
        return e ? [{ file: file.path, line: e.line, column: e.column, message: e.message }] : [];
      }),
  },
  {
    id: "unknown-field",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A key isn't in the schema.",
    why: "A key the schema doesn't know is almost always a misspelling. If it were ignored, the Model would quietly lack what the author meant to declare, such as a Service's `technology`.",
    fix: "Remove the key, or correct its spelling to the suggested field.",
    related: ["missing-field", "invalid-value"],
    example: {
      failing: withServices("services:\n  web:\n    name: Web\n    techology: Go\n"),
      passing: withServices("services:\n  web:\n    name: Web\n    technology: Go\n"),
    },
    check: findings("unknown-field"),
  },
  {
    id: "missing-field",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A required field is absent.",
    why: "A required field is one the rest of the Model relies on, such as the `name` an Element is shown by or the `to` of a Relationship. Without it the declaration can't be drawn or resolved.",
    fix: "Add the missing field.",
    related: ["unknown-field", "invalid-value"],
    example: {
      failing: withServices("services:\n  web:\n    technology: Go\n"),
      passing: withServices("services:\n  web:\n    name: Web\n    technology: Go\n"),
    },
    check: findings("missing-field"),
  },
  {
    id: "invalid-value",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A value has the wrong type, a bad enum value or a malformed URL.",
    why: "A value a field doesn't accept means nothing to what reads the Model. A Service `type` outside `app`, `datastore` and `broker` can't be drawn, and a malformed `url` can't be opened.",
    fix: "Change the value to one the field accepts.",
    related: ["unknown-field", "missing-field"],
    example: {
      failing: withServices("services:\n  orders-db:\n    name: Orders DB\n    type: database\n"),
      passing: withServices("services:\n  orders-db:\n    name: Orders DB\n    type: datastore\n"),
    },
    check: findings("invalid-value"),
  },
  {
    id: "nested-project",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A `project.yaml` sits inside another Project's folder.",
    why: "A Project is one Team's folder: it namespaces the ids declared in it and gives them a default Owner. A Project inside another would put its files in two Teams' folders at once.",
    fix: "Move the inner Project's folder out of the outer Project's folder.",
    related: ["file-outside-project"],
    example: {
      failing: { ...base, "shop/legacy/project.yaml": "id: legacy\nname: Legacy\nowner: core\n" },
      passing: { ...base, "legacy/project.yaml": "id: legacy\nname: Legacy\nowner: core\n" },
    },
    check: ({ ws }) =>
      ws.projects.flatMap((p) =>
        p.nestedIn
          ? [at(p.file, [], `Project folder ${p.folder} is inside Project "${p.nestedIn.id ?? p.nestedIn.folder}" (${p.nestedIn.folder}); Projects can't nest`)]
          : [],
      ),
  },
  {
    id: "file-outside-project",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A model file is under no Project.",
    why: "Elements, Deployments and Views always belong to a Project, which gives them their Qualified id and default Owner. A model file under no Project has neither, so nothing in it can join the Model.",
    fix: "Move the file into a Project folder (one with a `project.yaml`).",
    related: ["nested-project"],
    example: {
      failing: { ...base, "services.yaml": "services:\n  web:\n    name: Web\n" },
      passing: withServices("services:\n  web:\n    name: Web\n"),
    },
    check: ({ ws }) =>
      ws.files
        .filter((f) => f.role === "outside")
        .map((f) => ({ file: f.path, line: 1, message: "File is in no Project; move it into a folder with a project.yaml" })),
  },
  {
    id: "duplicate-project-id",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "Two Projects share an id.",
    why: "A Qualified id, `project:id`, names one thing across the whole Workspace. If two Projects were both `shop`, `shop:web` could mean an Element in either.",
    fix: "Give one of the Projects a different id.",
    related: ["unknown-project", "duplicate-id"],
    example: {
      failing: { ...base, "shop-admin/project.yaml": "id: shop\nname: Shop admin\nowner: core\n" },
      passing: { ...base, "shop-admin/project.yaml": "id: shop-admin\nname: Shop admin\nowner: core\n" },
    },
    check: ({ ws }) =>
      ws.projects.flatMap((p) =>
        p.duplicateOf ? [at(p.file, ["id"], `Project id "${p.id}" is already used by ${p.duplicateOf.file.path}${repositories(p)}`)] : [],
      ),
  },
  {
    id: "definition-outside-workspace",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "`teams` or `environments` declared outside `workspace.yaml`.",
    why: "Teams and Environments are defined once per Workspace, so `prod` means the same thing in every Project. A second definition inside a Project could disagree with the first.",
    fix: "Move the definitions into `workspace.yaml` at the Workspace root.",
    related: ["unknown-team", "unknown-environment"],
    example: {
      failing: withServices("teams:\n  web-team:\n    name: Web\n"),
      passing: {
        ...base,
        "workspace.yaml": "teams:\n  core:\n    name: Core\n  web-team:\n    name: Web\nenvironments:\n  prod:\n    name: Production\n",
      },
    },
    check: findings("definition-outside-workspace"),
  },
  {
    id: "missing-repository",
    severity: "error",
    area: "workspace",
    since: "1.8.0",
    summary: "A `repositories:` entry's folder isn't on disk.",
    why: "A Project repository that isn't checked out contributes no Projects, so its Elements go missing and every reference to them fails. An error makes a forgotten submodule fail loudly instead of publishing a smaller Model.",
    fix: "Check the repository out with `git submodule update --init`, or correct the entry's `path` or `root`.",
    related: ["unknown-project"],
    example: {
      failing: { ...base, "workspace.yaml": `${base["workspace.yaml"]}repositories:\n  - path: payments-repo\n` },
      passing: inPaymentsRepo,
    },
    check: ({ ws }) =>
      ws.repositories.flatMap((r) =>
        r.present ? [] : [at(r.file, ["repositories", r.index], `Project repository "${r.path}" has no ${r.root} folder on disk; run \`git submodule update --init\` or correct the entry`)],
      ),
  },
  {
    id: "overlapping-repository",
    severity: "error",
    area: "workspace",
    since: "1.8.0",
    summary: "A `repositories:` entry shares a folder with another, sits inside another or inside a Project folder, or holds the Workspace repository.",
    why: "A file that two entries reach, or that a Project folder already holds, would be read twice and its Elements declared twice. An error stops the overlap before it duplicates or hides anything.",
    fix: "Point each entry at its own folder, and keep entries out of one another and out of Project folders.",
    related: ["missing-repository", "nested-project"],
    example: {
      failing: {
        ...base,
        "workspace.yaml": `${base["workspace.yaml"]}repositories:\n  - path: payments-repo\n  - path: payments-repo\n`,
        ...Object.fromEntries(Object.entries(payments).map(([path, text]) => [`payments-repo/archidocs/${path}`, text])),
      },
      passing: {
        ...base,
        "workspace.yaml": `${base["workspace.yaml"]}repositories:\n  - path: payments-repo\n`,
        ...Object.fromEntries(Object.entries(payments).map(([path, text]) => [`payments-repo/archidocs/${path}`, text])),
      },
    },
    check: ({ ws }) => {
      const inside = (a: string, b: string) => a === b || a.startsWith(`${b}/`);
      return ws.repositories.flatMap((r, i) => {
        const earlier = ws.repositories.slice(0, i).find((o) => inside(r.repoFolder, o.repoFolder) || inside(o.repoFolder, r.repoFolder));
        const project = ws.projects.find((p) => p.repository !== r.path && inside(r.repoFolder, p.folder));
        const root = ws.files.find((f) => f.role === "workspace" && inside(f.path.replace(/\/[^/]*$/, ""), r.repoFolder));
        // "", "..", "../.." …: the folder holds the whole Workspace repository.
        const holdsRepo = /^(\.\.(\/\.\.)*)?$/.test(r.repoFolder);
        const against = holdsRepo ? "the Workspace repository" : earlier ? `Project repository "${earlier.path}"` : project ? `Project ${project.id ?? project.folder}'s folder` : root ? "the Workspace root" : undefined;
        return against ? [at(r.file, ["repositories", r.index], `Project repository "${r.path}" overlaps ${against}; no file may be read twice`)] : [];
      });
    },
  },
  {
    id: "repository-not-submodule",
    severity: "error",
    area: "workspace",
    since: "1.8.0",
    summary: "A `repositories:` entry isn't a git submodule of the Workspace repository, when building history.",
    why: "A past Bundle is rebuilt from the commit each submodule was pinned to then. A sibling checkout has no pin in the Workspace repository's history, so its past Projects can't be read and history would silently lose them.",
    fix: "Add the Project repository with `git submodule add`, so `.gitmodules` lists its `path`. `archidocs dev`, `check` and the MCP server read a sibling checkout as it is.",
    related: ["missing-repository"],
    history: true,
    example: {
      failing: inPaymentsRepo,
      // `.gitmodules` sits at the repo root, the folder above the Workspace root.
      passing: { ...inPaymentsRepo, "../.gitmodules": '[submodule "payments"]\n\tpath = archidocs/payments-repo\n\turl = https://github.com/acme/payments\n' },
    },
    check: ({ ws }) =>
      ws.repositories.flatMap((r) =>
        r.submodule === false ? [at(r.file, ["repositories", r.index], `Project repository "${r.path}" is not a git submodule of the Workspace repository, so history can't read it at past commits; add it with \`git submodule add\``)] : [],
      ),
  },
  {
    id: "unknown-team",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "An `owner`, or a Saved View's `{team}` selector or Team Lens, names no Team.",
    why: "Every Element has exactly one Owner, so there is one Team to ask when something breaks. An `owner` that names no Team leaves nobody accountable, and a `{team}` selector or Team Lens that names none shows nothing.",
    fix: "Use the id of a Team defined in `workspace.yaml`, or define the Team there.",
    related: ["definition-outside-workspace"],
    example: {
      failing: withServices("services:\n  web:\n    name: Web\n    owner: cor\n"),
      passing: withServices("services:\n  web:\n    name: Web\n    owner: core\n"),
    },
    check: ({ ws }) => {
      const teams = new Set(ws.teams.map((t) => t.id));
      const message = (owner: string) => `Unknown Team "${owner}"${didYouMean(owner, teams)}`;
      const unknown = wellFormedButUnknown(teams);
      const issues: IssueDraft[] = [];
      for (const p of ws.projects) {
        if (unknown(p.owner)) issues.push(at(p.file, ["owner"], message(p.owner)));
      }
      for (const e of [...ws.elements, ...ws.targets]) {
        const owner = e.data.owner;
        if (unknown(owner)) issues.push(at(e.file, [...e.path, "owner"], message(owner)));
      }
      for (const v of ws.views) {
        for (const { path, value } of viewTeamRefs(v)) if (unknown(value)) issues.push(at(v.file, [...v.path, ...path], message(value)));
      }
      return issues;
    },
  },
  {
    id: "duplicate-team-code",
    severity: "warning",
    area: "workspace",
    since: "1.7.0",
    summary: "Two Teams show the same code. Reported at the later Team.",
    why: "A Team's code is the tag shown beside its Elements on diagrams. When two Teams share one, a reader can't tell whose Element they are looking at.",
    fix: "Set a distinct `code` on one of the Teams in `workspace.yaml`.",
    related: ["unknown-team"],
    example: {
      failing: {
        ...base,
        "workspace.yaml": "teams:\n  core:\n    name: Core\n  payments:\n    name: Payments\n  payroll:\n    name: Payroll\nenvironments:\n  prod:\n    name: Production\n",
      },
      passing: {
        ...base,
        "workspace.yaml": "teams:\n  core:\n    name: Core\n  payments:\n    name: Payments\n  payroll:\n    name: Payroll\n    code: PYR\nenvironments:\n  prod:\n    name: Production\n",
      },
    },
    check: ({ ws, bundle }) => {
      const byId = new Map(bundle.teams.map((t) => [t.id, t]));
      const seen = new Map<string, string>();
      return [...ws.teams]
        .sort((a, b) => a.line - b.line)
        .flatMap((t) => {
          const team = byId.get(t.id);
          if (!team) return [];
          const code = teamCode(team);
          const first = seen.get(code);
          seen.set(code, first ?? t.id);
          return first ? [at(t.file, ["teams", t.id, team.code ? "code" : "name"], `Team "${t.id}" has the same code "${code}" as Team "${first}"`)] : [];
        });
    },
  },
  {
    id: "unknown-project",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A `project:` prefix names no Project.",
    why: "A Qualified id names its Project first. If no Project has that id, the reference points at nothing, and the Relationship or Saved View that makes it can't be resolved.",
    fix: "Correct the prefix to the id of an existing Project.",
    related: ["own-project-prefix", "unknown-element", "duplicate-project-id"],
    example: {
      failing: { ...relating("to: paymnts:payments-api"), ...payments },
      passing: { ...relating("to: payments:payments-api"), ...payments },
    },
    check: ({ ws, elementRefs }) => {
      const projectIds = ws.projects.flatMap((p) => (p.id !== undefined && !p.duplicateOf ? [p.id] : []));
      const elementIds = ws.elements.filter((e) => e.project.id !== undefined && !e.project.duplicateOf).map(qualified);
      return elementRefs().flatMap(({ file, path, ref, resolved }) => {
        if (resolved.ok || resolved.reason !== "unknown-project") return [];
        const hint = didYouMean(ref, elementIds) || didYouMean(resolved.project, projectIds);
        return [at(file, path, `Unknown Project "${resolved.project}" in "${ref}"${hint}`)];
      });
    },
  },
  {
    id: "own-project-prefix",
    severity: "error",
    area: "workspace",
    since: "1.0.0",
    summary: "A Project qualifies its own ids.",
    why: "Every id has one spelling: bare inside its own Project, qualified from any other. If `cart` and `shop:cart` both worked inside `shop`, one Element would be written two ways in the same Project's files.",
    fix: "Drop the `project:` prefix; within its own Project an id is written bare.",
    related: ["unknown-project"],
    example: {
      failing: relating("to: shop:cart", cart),
      passing: relating("to: cart", cart),
    },
    check: ({ elementRefs }) =>
      elementRefs().flatMap(({ file, path, project, ref, resolved }) =>
        resolved.ok && resolved.ownPrefix ? [at(file, path, `Write "${resolved.element.id}", not "${ref}", inside Project "${project.id}"`)] : [],
      ),
  },
];
