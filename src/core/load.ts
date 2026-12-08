import { basename, dirname, join, relative, sep } from "node:path";
import { Bundle, SCHEMA_VERSION, type BundleStepEntry, type BundleDeployment, type BundleElement, type BundleRelationship, type BundleSelector, type BundleStructuralView, type BundleTarget, type BundleView } from "../schema/bundle.ts";
import { DynamicView, Instances, ProjectRepository, fragmentOperatorOf, stepEntryChecks, type OperandInput, type StepEntryInput, ProjectFile, StructuralView, WorkspaceFile, type LensInput, type SelectorInput, childKindOf, collectionOf, kindOfCollection, lensSchemaFor, parentKindOf, selectorSchemaFor, shallow, workspaceOnlyKeys, type ElementKind } from "../schema/workspace.ts";
import type { FileSystem } from "./fs.ts";
import type { ElementDecl, Finding, Issue, LoadedWorkspace, Project, RepositoryDecl, SourceFile, TargetDecl, ViewDecl } from "./model.ts";
import { asRecord, indexByQualifiedId, qualified, qualify, referenceResolver } from "./refs.ts";
import { issueMessage, ruleContext, rules } from "./rules/index.ts";
import { byPosition, cmp } from "./sort.ts";
import { checkSchema } from "./schema-check.ts";
import { bundleAdrs } from "./adrs.ts";
import { PROJECT_TEMPLATE, readAdr } from "./adr.ts";
import { parseYaml, type ParsedYaml } from "./yaml.ts";
import { isSkippedName, isWorkspaceFile } from "./workspace-files.ts";
import { PROJECTS_ALONE_SKIPPED, withoutSkipped, type SkippedCheck } from "./projects-alone.ts";
import type { z } from "zod";

/** Rules whose finding is a reference from one file to something elsewhere; in a Project repository they name it. */
const REFERENCE_RULES = new Set([
  "unknown-element",
  "unknown-project",
  "wrong-kind",
  "unknown-target",
  "unknown-adr-link",
  "unknown-team",
  "unknown-environment",
  "missing-step",
  "ambiguous-step",
  "return-without-relationship",
  "return-on-async",
]);

export interface LoadOptions {
  fs: FileSystem;
  /** The Workspace root: the folder holding `workspace.yaml`. */
  root: string;
  /** Issue and source paths are relative to this. Defaults to the nearest ancestor holding `.git`, else `root`. */
  repoRoot?: string;
  /** Recorded in the Bundle header. */
  commit?: string | null;
  builtAt?: string | null;
  /** YAML parses by file text, shared between Loads so an unchanged file is parsed once; Load adds what it parses. */
  parses?: Map<string, ParsedYaml>;
  /** No `workspace.yaml` was found: read the Project folders under `root` alone and leave out the checks that need the rest of the Workspace. */
  projectsAlone?: boolean;
  /** The commit a `repositories:` entry (by its `path`) was read at, recorded in the Bundle header. */
  repositoryCommit?: (path: string) => Promise<string | null>;
  /** Building history: every `repositories:` path must be a submodule listed in the repo root's `.gitmodules`. */
  history?: boolean;
}

export interface LoadResult {
  bundle: Bundle;
  issues: Issue[];
  /** In Projects-alone mode: the checks left out. Absent otherwise. */
  skipped?: readonly SkippedCheck[];
}

const WORKSPACE_FILE = "workspace.yaml";
const PROJECT_FILE = "project.yaml";
const ADR_DIR = "adr";

/**
 * Reads a Workspace: discovers Projects, parses and merges their files,
 * resolves references and runs every check rule. The Bundle is always
 * returned; callers must not publish it when `issues` holds an error.
 */
export async function load(options: LoadOptions): Promise<LoadResult> {
  const { bundle, issues, skipped } = await loadDetailed(options);
  return { bundle, issues, ...(skipped ? { skipped } : {}) };
}

/** Load, also returning the declarations as read (with their paths in each file) and the repo root paths are relative to. For the YAML writer. */
export async function loadDetailed(options: LoadOptions): Promise<LoadResult & { workspace: LoadedWorkspace; repoRoot: string }> {
  const { fs, root } = options;
  const repoRoot = options.repoRoot ?? (await findRepoRoot(fs, root));
  const toRepoPath = (abs: string) => repoPath(repoRoot, abs);

  const repos = await readRepositories(fs, root, options.parses);
  const submodules = options.history ? await submodulePaths(fs, repoRoot) : undefined;
  const described = await Promise.all(
    repos.map(async (r) => ({
      ...r,
      commit: (await options.repositoryCommit?.(r.path)) ?? null,
      ...(submodules ? { submodule: submodules.has(toRepoPath(join(root, r.path))) } : {}),
    })),
  );
  // A folder holding the Workspace repository would read it twice, or the whole disk; `overlapping-repository` reports it.
  const readable = repos.filter((r) => r.present && !(repoRoot === r.folder || repoRoot.startsWith(r.folder + sep)));
  // A repository checked out inside the root is read only through its Archidocs folder.
  const checkouts = new Set(repos.map((r) => join(root, r.path)));
  const walked = await Promise.all([root, ...readable.map((r) => r.folder)].map((dir) => walk(fs, dir, checkouts)));
  const merged = (pick: "files" | "markdown" | "dirs") => [...new Set(walked.flatMap((w) => w[pick]))].sort(cmp);
  const yamlPaths = merged("files");
  const markdown = merged("markdown");
  const dirs = merged("dirs");
  const yamlPathSet = new Set(yamlPaths);
  const projectDirs = dirs.filter((d) => yamlPathSet.has(join(d, PROJECT_FILE)));
  const nearestProjectDir = (dir: string, strict: boolean) =>
    projectDirs
      .filter((p) => (strict ? dir.startsWith(p + sep) : dir === p || dir.startsWith(p + sep)))
      .sort((a, b) => b.length - a.length)[0];

  const ws: LoadedWorkspace = { ...(options.projectsAlone ? { projectsAlone: true } : {}), files: [], repositories: [], projects: [], teams: [], environments: [], viewer: { brokers: false }, elements: [], relationships: [], targets: [], deployments: [], views: [], adrs: [] };
  const projectByDir = new Map<string, Project>();

  const isProjectFile = (path: string) => basename(path) === PROJECT_FILE;
  const ordered = [...yamlPaths.filter(isProjectFile), ...yamlPaths.filter((path) => !isProjectFile(path))];
  const texts = await readAll(fs, ordered);
  for (const [i, abs] of ordered.entries()) {
    const text = texts[i]!;
    const parsed = options.parses?.get(text) ?? parseYaml(text);
    options.parses?.set(text, parsed);
    const dir = dirname(abs);
    const role: SourceFile["role"] =
      abs === join(root, WORKSPACE_FILE) ? "workspace" : basename(abs) === PROJECT_FILE ? "project" : nearestProjectDir(dir, false) ? "model" : "outside";
    const file: SourceFile = { path: toRepoPath(abs), role, parsed, findings: [] };
    ws.files.push(file);
    if (parsed.data === undefined) {
      if (role === "project") projectByDir.set(dir, { name: "", folder: toRepoPath(dir), file });
      continue;
    }

    if (role === "workspace") readWorkspaceFile(file, ws);
    else if (role === "project") projectByDir.set(dir, readProjectFile(file, toRepoPath(dir)));
    else if (role === "model") {
      file.project = projectByDir.get(nearestProjectDir(dir, false)!)!;
      readModelFile(file, ws);
    }
  }
  ws.files.sort((a, b) => cmp(a.path, b.path));
  const workspaceFile = ws.files.find((f) => f.role === "workspace");
  if (workspaceFile) ws.repositories = described.map((r) => ({ ...r, repoFolder: toRepoPath(r.folder), file: workspaceFile }));

  const adrs = markdown.flatMap((abs) => {
    const dir = dirname(abs);
    const project = basename(dir) === ADR_DIR ? projectByDir.get(dirname(dir)) : undefined;
    return project && basename(abs) !== PROJECT_TEMPLATE ? [{ abs, project }] : [];
  });
  const adrTexts = await readAll(fs, adrs.map((a) => a.abs));
  ws.adrs.push(...adrs.map(({ abs, project }, i) => readAdr(adrTexts[i]!, { project, path: toRepoPath(abs), filename: basename(abs) })));

  const firstById = new Map<string, Project>();
  for (const [dir, project] of [...projectByDir].sort(([a], [b]) => cmp(a, b))) {
    project.file.project = project;
    const repo = repositoryOf(readable, dir);
    if (repo) project.repository = repo.path;
    const outer = nearestProjectDir(dir, true);
    if (outer) project.nestedIn = projectByDir.get(outer);
    if (project.id !== undefined) {
      const first = firstById.get(project.id);
      if (first) project.duplicateOf = first;
      else firstById.set(project.id, project);
    }
    ws.projects.push(project);
  }
  ws.elements.sort(byPosition);
  ws.targets.sort(byPosition);
  ws.deployments.sort(byPosition);
  ws.relationships.sort(byPosition);
  ws.views.sort(byPosition);
  resolveParents(ws);
  resolveDeployments(ws);

  const bundle = toBundle(ws, options);
  const ctx = ruleContext(ws, bundle);
  const all = rules
    .flatMap((rule) =>
      rule.check(ctx).map(({ file, line, column, message, duplicateOf }) => {
        const repo = REFERENCE_RULES.has(rule.id) ? repositoryOf(ws.repositories, join(repoRoot, file)) : undefined;
        return {
          file,
          line,
          ...(column === undefined ? {} : { column }),
          rule: rule.id,
          severity: rule.severity,
          message: repo ? `${message} (in Project repository "${repo.path}")` : message,
          ...(duplicateOf ? { duplicateOf } : {}),
        };
      }),
    )
    .sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.rule, b.rule) || (a.column ?? 0) - (b.column ?? 0) || cmp(issueMessage(a), issueMessage(b)));

  if (!options.projectsAlone) return { bundle, issues: all, workspace: ws, repoRoot };
  return { bundle, issues: withoutSkipped(all), skipped: PROJECTS_ALONE_SKIPPED, workspace: ws, repoRoot };
}

/** `abs` relative to `repoRoot`, with `/` separators; it starts with `../` when outside it. */
export const repoPath = (repoRoot: string, abs: string) => relative(repoRoot, abs).split(sep).join("/");

/** The repository whose Archidocs folder holds `abs`, the deepest when one sits inside another. */
export const repositoryOf = <R extends { folder: string }>(repos: readonly R[], abs: string): R | undefined =>
  repos.filter((r) => abs === r.folder || abs.startsWith(r.folder + sep)).sort((a, b) => b.folder.length - a.folder.length)[0];

/** Walks up from `start` to the folder holding `workspace.yaml`, also looking in each folder's `archidocs/`. */
export async function findWorkspaceRoot(fs: FileSystem, start: string): Promise<string | undefined> {
  for (let dir = start; ; dir = dirname(dir)) {
    for (const candidate of [dir, join(dir, "archidocs")]) {
      if (await fs.exists(join(candidate, WORKSPACE_FILE))) return candidate;
    }
    if (dirname(dir) === dir) return undefined;
  }
}

/** The `repositories:` entries of `workspace.yaml`'s text, with their index in the list. An entry the schema refuses is left out; `readWorkspaceFile` reports it. */
export function repositoryEntries(text: string, parses?: LoadOptions["parses"]): { path: string; root: string; url: string | null; index: number }[] {
  const parsed = parses?.get(text) ?? parseYaml(text);
  parses?.set(text, parsed);
  const list = asRecord(parsed.data).repositories;
  if (!Array.isArray(list)) return [];
  return list.flatMap((value, index) => {
    const entry = ProjectRepository.safeParse(value);
    return entry.success ? [{ path: entry.data.path, root: entry.data.root, url: entry.data.url ?? null, index }] : [];
  });
}

/** The `repositories:` entries of `workspace.yaml`, each with its Archidocs folder and whether that is on disk. */
export async function readRepositories(fs: FileSystem, root: string, parses?: LoadOptions["parses"]): Promise<Omit<RepositoryDecl, "file" | "repoFolder" | "commit">[]> {
  const path = join(root, WORKSPACE_FILE);
  if (!(await fs.exists(path))) return [];
  return Promise.all(
    repositoryEntries(await fs.readFile(path), parses).map(async (entry) => {
      const folder = join(root, entry.path, entry.root);
      return { ...entry, folder, present: await fs.exists(folder) };
    }),
  );
}

/** The submodule paths `.gitmodules` at the repo root lists, relative to it. */
async function submodulePaths(fs: FileSystem, repoRoot: string): Promise<Set<string>> {
  const file = join(repoRoot, ".gitmodules");
  const text = (await fs.exists(file)) ? await fs.readFile(file) : "";
  return new Set([...text.matchAll(/^\s*path\s*=(.*)$/gim)].map((m) => configValue(m[1]!)));
}

/** A git config value as git reads it: quotes dropped, escapes applied, a `#` or `;` comment and the whitespace around it cut. */
function configValue(raw: string): string {
  let value = "";
  let space = "";
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (!quoted && (c === "#" || c === ";")) break;
    if (!quoted && (c === " " || c === "\t")) {
      if (value) space += c;
      continue;
    }
    value += space;
    space = "";
    if (c === '"') quoted = !quoted;
    else if (c === "\\") value += ({ n: "\n", t: "\t", b: "\b" } as Record<string, string>)[raw[++i] ?? ""] ?? raw[i] ?? "";
    else value += c;
  }
  return value;
}

/**
 * Where Projects alone are found, when there is no `workspace.yaml`: walking up from `start` to its repository root (`start` alone outside a repository),
 * the first folder, or its `archidocs/`, that is a Project folder or holds one directly. shortcut: a Project nested deeper than one folder below isn't looked for, the same limit a folder-less repo has; widen when a layout needs it.
 */
export async function findProjectsRoot(fs: FileSystem, start: string): Promise<string | undefined> {
  const holdsProject = async (dir: string) => {
    if (await fs.exists(join(dir, PROJECT_FILE))) return true;
    const entries = await fs.readDir(dir).catch(() => []);
    return (await Promise.all(entries.filter((e) => e.isDirectory && !isSkippedName(e.name)).map((e) => fs.exists(join(dir, e.name, PROJECT_FILE))))).some(Boolean);
  };
  const top = await findRepoRoot(fs, start);
  for (let dir = start; ; dir = dirname(dir)) {
    for (const candidate of [join(dir, "archidocs"), dir]) if (await holdsProject(candidate)) return candidate;
    if (dir === top || dirname(dir) === dir) return undefined;
  }
}

async function findRepoRoot(fs: FileSystem, root: string): Promise<string> {
  for (let dir = root; ; dir = dirname(dir)) {
    if (await fs.exists(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return root;
  }
}

/** Files read at once: enough to overlap I/O, well under the open-file limit. */
const READ_BATCH = 32;

/** Reads `paths` in parallel, a batch at a time so a large Workspace never opens every file at once. */
async function readAll(fs: FileSystem, paths: string[]): Promise<string[]> {
  const texts: string[] = [];
  for (let i = 0; i < paths.length; i += READ_BATCH) texts.push(...(await Promise.all(paths.slice(i, i + READ_BATCH).map((path) => fs.readFile(path)))));
  return texts;
}

/** Every Workspace file and folder under `root`, but none under a folder in `skip`. */
async function walk(fs: FileSystem, root: string, skip: ReadonlySet<string>): Promise<{ files: string[]; markdown: string[]; dirs: string[] }> {
  const files: string[] = [];
  const markdown: string[] = [];
  const dirs: string[] = [root];
  for (let i = 0; i < dirs.length; i++) {
    for (const entry of await fs.readDir(dirs[i]!)) {
      if (isSkippedName(entry.name)) continue;
      const path = join(dirs[i]!, entry.name);
      if (skip.has(path)) continue;
      if (entry.isDirectory) dirs.push(path);
      else if (!isWorkspaceFile(entry.name)) continue;
      else if (entry.name.endsWith(".yaml")) files.push(path);
      else markdown.push(path);
    }
  }
  return { files: files.sort(cmp), markdown: markdown.sort(cmp), dirs: dirs.sort(cmp) };
}

function readWorkspaceFile(file: SourceFile, ws: LoadedWorkspace) {
  const data = asRecord(file.parsed.data);
  file.findings.push(...checkSchema(WorkspaceFile, data, file.parsed));
  for (const [key, list] of [["teams", ws.teams], ["environments", ws.environments]] as const) {
    for (const [id, value] of Object.entries(asRecord(data[key]))) {
      list.push({ id, file, data: asRecord(value), ...file.parsed.positionOf([key, id], { key: true }) });
    }
  }
  ws.viewer.brokers = asRecord(data.viewer).brokers === true;
}

function readProjectFile(file: SourceFile, folder: string): Project {
  const data = withoutWorkspaceKeys(file);
  file.findings.push(...checkSchema(ProjectFile, data, file.parsed));
  const valid = ProjectFile.safeParse(data);
  return {
    id: valid.success || typeof data.id === "string" ? String(data.id) : undefined,
    name: typeof data.name === "string" ? data.name : "",
    owner: typeof data.owner === "string" ? data.owner : undefined,
    folder,
    file,
  };
}

function readModelFile(file: SourceFile, ws: LoadedWorkspace) {
  const data = withoutWorkspaceKeys(file);
  file.findings.push(...checkSchema(shallow.file, data, file.parsed));
  readElements(file, ws, data, [], undefined);
  readTargets(file, ws, data, [], undefined);
  readDeployments(file, ws, data);
  readViews(file, ws, data);
}

/** Registers every Saved View under `views: structural:` and `views: dynamic:`, checking each selector and the Lens against the form it is written in. */
function readViews(file: SourceFile, ws: LoadedWorkspace, data: Record<string, unknown>) {
  for (const [id, value] of Object.entries(asRecord(asRecord(data.views).structural))) {
    const path = ["views", "structural", id];
    file.findings.push(...checkSchema(shallow.view, value, file.parsed, path));
    const view: ViewDecl = { kind: "structural", id, project: file.project!, file, path, data: asRecord(value), ...file.parsed.positionOf(path, { key: true }) };
    ws.views.push(view);
    for (const key of ["include", "exclude"] as const) {
      const list = view.data[key];
      if (!Array.isArray(list)) continue;
      list.forEach((selector: unknown, i) => {
        const at = [...path, key, i];
        const schema = selectorSchemaFor(selector);
        if (schema) file.findings.push(...checkSchema(schema, selector, file.parsed, at));
        else file.findings.push({ rule: "invalid-value", ...file.parsed.positionOf(at), message: `Invalid value for "${key}.${i}": a selector is an id, or a map with \`element\`, \`team\`, \`tag\` or \`from\` and \`to\`` });
      });
    }
    if (view.data.lens !== undefined) {
      const schema = lensSchemaFor(view.data.lens);
      if (schema) file.findings.push(...checkSchema(schema, view.data.lens, file.parsed, [...path, "lens"]));
      else file.findings.push({ rule: "invalid-value", ...file.parsed.positionOf([...path, "lens"]), message: 'Invalid value for "lens": a Lens is a map with `impact`, `team` or `path`' });
    }
    const deployment = view.data.level === "deployment";
    if (deployment && view.data.environment === undefined) {
      file.findings.push({ rule: "missing-field", ...file.parsed.positionOf(path, { key: true }), message: 'Missing required field "environment": a Deployment View names its Environment' });
    }
    for (const key of ["environment", "targets"] as const) {
      if (!deployment && view.data[key] !== undefined) {
        file.findings.push({ rule: "invalid-value", ...file.parsed.positionOf([...path, key], { key: true }), message: `Invalid value for "${key}": only a \`level: deployment\` View takes \`${key}\`` });
      }
    }
  }
  for (const [id, value] of Object.entries(asRecord(asRecord(data.views).dynamic))) {
    const path = ["views", "dynamic", id];
    file.findings.push(...checkSchema(shallow.dynamicView, value, file.parsed, path));
    for (const { value: entry, at, schema } of stepEntryChecks(asRecord(value).steps, ["steps"])) file.findings.push(...checkSchema(schema, entry, file.parsed, [...path, ...at], at));
    ws.views.push({ kind: "dynamic", id, project: file.project!, file, path, data: asRecord(value), ...file.parsed.positionOf(path, { key: true }) });
  }
}

/** Registers every Deployment Target declared under `container`, recursing into nested `targets`. */
function readTargets(file: SourceFile, ws: LoadedWorkspace, container: Record<string, unknown>, at: string[], parent: TargetDecl | undefined) {
  for (const [id, value] of Object.entries(asRecord(container.targets))) {
    const path = [...at, "targets", id];
    file.findings.push(...checkSchema(shallow.target, value, file.parsed, path));
    const target: TargetDecl = { id, project: file.project!, file, path, data: asRecord(value), parent, ...file.parsed.positionOf(path, { key: true }) };
    ws.targets.push(target);
    readTargets(file, ws, target.data, path, target);
  }
}

function readDeployments(file: SourceFile, ws: LoadedWorkspace, data: Record<string, unknown>) {
  if (!Array.isArray(data.deployments)) return;
  data.deployments.forEach((value: unknown, i) => {
    const path = ["deployments", i];
    file.findings.push(...checkSchema(shallow.deployment, value, file.parsed, path));
    ws.deployments.push({ project: file.project!, file, path, data: asRecord(value), ...file.parsed.positionOf(path) });
  });
}

/** Resolves each Deployment's `service` and `target`, across Projects too. */
function resolveDeployments(ws: LoadedWorkspace) {
  const elements = indexByQualifiedId(ws.elements);
  const targets = indexByQualifiedId(ws.targets);
  for (const d of ws.deployments) {
    const service = qualify(d.data.service, d.project);
    const target = qualify(d.data.target, d.project);
    d.service = service === undefined ? undefined : elements.get(service);
    d.target = target === undefined ? undefined : targets.get(target);
  }
}

/**
 * Registers every Element declared under `container` (a file's top level, or
 * an Element), recursing into nested collections. A collection under the
 * wrong kind (say `components` under a System) is still read, so its Elements
 * keep their ids; `invalid-nesting` reports them.
 */
function readElements(file: SourceFile, ws: LoadedWorkspace, container: Record<string, unknown>, at: string[], nestedIn: ElementDecl | undefined) {
  for (const [key, kind] of Object.entries(kindOfCollection)) {
    for (const [id, value] of Object.entries(asRecord(container[key]))) {
      const path = [...at, key, id];
      const data = asRecord(value);
      // Each Element is checked on its own, without collections that `invalid-nesting` reports; a bad one still registers its id.
      const checked = value !== null && typeof value === "object" && !Array.isArray(value) ? withoutForeignCollections(kind, data) : value;
      file.findings.push(...checkSchema(shallow[kind], checked, file.parsed, path));
      const element: ElementDecl = { kind, id, project: file.project!, file, path, data, nestedIn, ...file.parsed.positionOf(path, { key: true }) };
      ws.elements.push(element);
      readRelationships(file, ws, element);
      readElements(file, ws, data, path, element);
    }
  }
}

function readRelationships(file: SourceFile, ws: LoadedWorkspace, from: ElementDecl) {
  const list = from.data.relationships;
  if (!Array.isArray(list)) return;
  list.forEach((value, i) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return;
    const path = [...from.path, "relationships", i];
    ws.relationships.push({ from, file, path, data: value as Record<string, unknown>, ...file.parsed.positionOf(path) });
  });
}

function withoutForeignCollections(kind: ElementKind, data: Record<string, unknown>): Record<string, unknown> {
  const own = childKindOf[kind] && collectionOf[childKindOf[kind]];
  return Object.fromEntries(Object.entries(data).filter(([k]) => k === own || !(k in kindOfCollection)));
}

/** Sets each Element's parent: the Element it is nested under, else the one its `in:` names in its Project. */
function resolveParents(ws: LoadedWorkspace) {
  const byId = new Map<string, ElementDecl>();
  for (const e of ws.elements) {
    const key = `${e.project.folder}\0${e.id}`;
    if (!byId.has(key)) byId.set(key, e);
  }
  for (const e of ws.elements) {
    const ref = e.data.in;
    e.parent = e.nestedIn ?? (typeof ref === "string" ? byId.get(`${e.project.folder}\0${ref}`) : undefined);
  }
}

/** Reports and drops `teams`/`environments` from a file other than `workspace.yaml`. */
function withoutWorkspaceKeys(file: SourceFile): Record<string, unknown> {
  const data = { ...asRecord(file.parsed.data) };
  for (const key of workspaceOnlyKeys) {
    if (!(key in data)) continue;
    delete data[key];
    const finding: Finding = {
      rule: "definition-outside-workspace",
      ...file.parsed.positionOf([key], { key: true }),
      message: `"${key}" may only be defined in workspace.yaml`,
    };
    file.findings.push(finding);
  }
  return data;
}

function toBundle(ws: LoadedWorkspace, options: LoadOptions): Bundle {
  const source = (l: { file: SourceFile; line: number }) => ({ file: l.file.path, line: l.line });
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const links = (v: unknown) =>
    Array.isArray(v) ? v.map(asRecord).map((l) => ({ label: String(l.label ?? ""), url: String(l.url ?? "") })) : [];
  const scalarMetadata = (v: unknown) =>
    Object.fromEntries(Object.entries(asRecord(v)).flatMap(([k, x]) => (["string", "number", "boolean"].includes(typeof x) ? [[k, String(x)]] : [])));
  const byId = <T extends { id: string }>(a: T, b: T) => cmp(a.id, b.id);
  const projects = ws.projects.filter((p): p is Project & { id: string } => p.id !== undefined && !p.duplicateOf);

  const elements: BundleElement[] = ws.elements
    .filter((e) => e.project.id !== undefined && !e.project.duplicateOf)
    .map((e): BundleElement => {
      const d = e.data;
      const common = {
        id: `${e.project.id}:${e.id}`,
        // A parent `invalid-nesting` rejects is dropped.
        parent: e.parent && parentKindOf[e.kind] === e.parent.kind ? `${e.parent.project.id}:${e.parent.id}` : null,
        name: str(d.name) ?? e.id,
        description: str(d.description),
        owner: str(d.owner) ?? e.project.owner ?? "",
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        links: links(d.links),
        metadata: scalarMetadata(d.metadata),
        source: source(e),
      };
      const external = d.external === true;
      const technology = str(d.technology);
      const repository = str(d.repository);
      switch (e.kind) {
        case "person":
          return { ...common, kind: e.kind };
        case "system":
          return { ...common, kind: e.kind, external, repository };
        case "service":
          return { ...common, kind: e.kind, type: (["app", "datastore", "broker"] as const).find((t) => t === d.type) ?? "app", technology, external, repository };
        case "component":
          return { ...common, kind: e.kind, technology, repository };
      }
    });

  const inBundle = (p: Project) => p.id !== undefined && !p.duplicateOf;
  const resolve = referenceResolver(ws);
  const relationships = ws.relationships.flatMap((r): BundleRelationship[] => {
    const to = resolve(r.data.to, r.from.project);
    if (!inBundle(r.from.project) || !to.ok) return [];
    const via = resolve(r.data.via, r.from.project);
    const d = r.data;
    return [
      {
        id: typeof d.id === "string" ? `${r.from.project.id}:${d.id}` : null,
        from: qualified(r.from),
        to: qualified(to.element),
        description: str(d.description),
        technology: str(d.technology),
        interaction: d.interaction === "async" ? "async" : "sync",
        via: via.ok ? qualified(via.element) : null,
        channel: str(d.channel),
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        source: source(r),
      },
    ];
  });
  const bySource = (a: BundleRelationship, b: BundleRelationship) => cmp(a.source.file, b.source.file) || a.source.line - b.source.line;

  const ownerOf = (decl: { data: Record<string, unknown>; project: Project }) => str(decl.data.owner) ?? decl.project.owner ?? "";

  const targets: BundleTarget[] = ws.targets.filter((t) => inBundle(t.project)).map((t) => ({
    id: `${t.project.id}:${t.id}`,
    parent: t.parent ? `${t.project.id}:${t.parent.id}` : null,
    name: str(t.data.name) ?? t.id,
    kind: str(t.data.kind) ?? "",
    description: str(t.data.description),
    owner: ownerOf(t),
    tags: Array.isArray(t.data.tags) ? t.data.tags.map(String) : [],
    links: links(t.data.links),
    source: source(t),
  }));

  const deployments: BundleDeployment[] = ws.deployments.filter((d) => inBundle(d.project)).map((d) => ({
    service: qualify(d.data.service, d.project) ?? String(d.data.service ?? ""),
    environment: str(d.data.environment) ?? "",
    target: qualify(d.data.target, d.project) ?? String(d.data.target ?? ""),
    url: str(d.data.url),
    endpoints: Array.isArray(d.data.endpoints) ? d.data.endpoints.map(asRecord).map((e) => ({ name: String(e.name ?? ""), url: String(e.url ?? "") })) : [],
    instances: instancesOf(d.data.instances),
    owner: d.service ? ownerOf(d.service) : (d.project.owner ?? ""),
    source: source(d),
  }));

  const views = ws.views.filter((v) => inBundle(v.project)).flatMap((v): BundleView[] => {
    const ref = (r: string) => qualify(r, v.project) ?? r;
    if (v.kind === "dynamic") {
      const entry = (e: StepEntryInput): BundleStepEntry => {
        if (!("from" in e)) {
          const operator = fragmentOperatorOf(e)!;
          const raw = (e as Record<string, OperandInput | OperandInput[]>)[operator]!;
          return {
            operator,
            operands: [raw].flat().map((o) => ({ when: o.when ?? null, else: o.else === true, steps: o.steps.map(entry) })),
          };
        }
        return {
          from: ref(e.from),
          to: ref(e.to),
          relationship: e.relationship === undefined ? null : ref(e.relationship),
          description: e.description ?? null,
          note: e.note ?? null,
          return: e.return === true,
        };
      };
      const parsed = DynamicView.safeParse(v.data);
      if (!parsed.success) return [];
      const d = parsed.data;
      return [
        {
          id: `${v.project.id}:${v.id}`,
          project: v.project.id!,
          kind: "dynamic",
          title: d.title,
          folder: d.folder ?? null,
          description: d.description ?? null,
          tags: d.tags ?? [],
          participants: d.participants ? d.participants.map(ref) : null,
          steps: d.steps.map(entry),
          source: source(v),
        },
      ];
    }
    const parsed = StructuralView.safeParse(v.data);
    if (!parsed.success) return [];
    const d = parsed.data;
    const selector = (s: SelectorInput): BundleSelector =>
      typeof s === "string" ? ref(s) : "element" in s ? { ...s, element: ref(s.element) } : "from" in s ? { ...s, from: ref(s.from), to: ref(s.to) } : s;
    const lens = (l: LensInput): NonNullable<BundleStructuralView["lens"]> =>
      "impact" in l ? { impact: ref(l.impact), direction: l.direction ?? "both" } : "path" in l ? { path: { ...l.path, from: ref(l.path.from), to: ref(l.path.to) } } : l;
    return [
      {
        id: `${v.project.id}:${v.id}`,
        project: v.project.id!,
        kind: "structural",
        title: d.title,
        folder: d.folder ?? null,
        description: d.description ?? null,
        tags: d.tags ?? [],
        level: d.level,
        include: d.include ? d.include.map(selector) : null,
        exclude: (d.exclude ?? []).map(selector),
        expand: (d.expand ?? []).map(ref),
        collapse: (d.collapse ?? []).map(ref),
        direction: d.direction ?? null,
        lens: d.lens ? lens(d.lens) : null,
        environment: d.environment ?? null,
        targets: (d.targets ?? []).map(ref),
        source: source(v),
      },
    ];
  });

  const bundle: z.input<typeof Bundle> = {
    schemaVersion: SCHEMA_VERSION,
    commit: options.commit ?? null,
    builtAt: options.builtAt ?? null,
    repositories: ws.repositories.map(({ path, url, commit }) => ({ path, url, commit })),
    teams: ws.teams
      .map((t) => ({ id: t.id, name: str(t.data.name) ?? t.id, code: str(t.data.code), description: str(t.data.description), links: links(t.data.links), source: source(t) }))
      .sort(byId),
    environments: ws.environments
      .map((e) => ({ id: e.id, name: str(e.data.name) ?? e.id, description: str(e.data.description), source: source(e) }))
      .sort(byId),
    viewer: ws.viewer,
    projects: projects
      .map((p) => ({ id: p.id, name: p.name, owner: p.owner ?? "", folder: p.folder, repository: p.repository ?? null, source: { file: p.file.path, line: 1 } }))
      .sort(byId),
    elements: elements.sort(byId),
    relationships: relationships.sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || bySource(a, b)),
    targets: targets.sort(byId),
    deployments: deployments.sort((a, b) => cmp(a.service, b.service) || cmp(a.environment, b.environment) || cmp(a.target, b.target) || cmp(a.source.file, b.source.file) || a.source.line - b.source.line),
    views: firstPerId(views).sort(byId),
    adrs: bundleAdrs(ws),
  };
  return inSchemaKeyOrder(bundle);
}

const inSchemaKeyOrder = (bundle: z.input<typeof Bundle>) => Bundle.parse(bundle);

const firstPerId = <T extends { id: string }>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((x) => !seen.has(x.id) && seen.add(x.id));
};

/** A Deployment's `instances` as the Bundle carries it: 1 when absent or invalid (Load has already reported an invalid one). */
function instancesOf(value: unknown): number | { min: number; max: number } {
  const parsed = Instances.safeParse(value);
  return parsed.success ? parsed.data : 1;
}
