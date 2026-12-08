import type { ElementKind } from "../schema/workspace.ts";
import type { SchemaFinding } from "./schema-check.ts";
import type { ParsedYaml, Position } from "./yaml.ts";

export type Severity = "error" | "warning";

/** One problem found in a Workspace. `file` is relative to the repo root. */
export interface Issue {
  file: string;
  line: number;
  column?: number;
  rule: string;
  severity: Severity;
  message: string;
  /** Where the earlier declaration this one duplicates is. Output appends it to `message` as ` at <file>:<line>`. */
  duplicateOf?: { file: string; line: number };
}

/** An issue as a rule's check reports it; the registry adds rule id and severity. */
export type IssueDraft = Omit<Issue, "rule" | "severity">;

export type FileRole = "workspace" | "project" | "model" | "outside";

export interface Finding extends Position {
  rule: SchemaFinding["rule"] | "definition-outside-workspace";
  message: string;
}

/** A `*.yaml` file found under the Workspace root. */
export interface SourceFile {
  /** Repo-relative, with `/` separators. */
  path: string;
  role: FileRole;
  project?: Project;
  parsed: ParsedYaml;
  /** Schema problems found while reading the file. */
  findings: Finding[];
}

export interface Project {
  /** Undefined when `project.yaml` has no usable id. */
  id?: string;
  name: string;
  owner?: string;
  ownerPosition?: Position;
  /** Repo-relative folder. */
  folder: string;
  /** The `path` of the Project repository the folder is in; undefined for the Workspace repository. */
  repository?: string;
  file: SourceFile;
  /** The Project whose folder contains this one, if any. */
  nestedIn?: Project;
  /** An earlier Project (in path order) with the same id, if any. */
  duplicateOf?: Project;
}

export interface Located<T> extends Position {
  id: string;
  file: SourceFile;
  data: T;
}

export interface ElementDecl extends Position {
  kind: ElementKind;
  id: string;
  project: Project;
  file: SourceFile;
  /** Where the declaration sits in its file, e.g. `["systems", "shop", "services", "web"]`. */
  path: string[];
  data: Record<string, unknown>;
  /** The Element it is nested under in its file, if any. */
  nestedIn?: ElementDecl;
  /** Its parent: the Element it is nested under, or the one its `in:` names. Set once every file is read. */
  parent?: ElementDecl;
}

/** One entry of an Element's `relationships`, as declared. */
export interface RelationshipDecl extends Position {
  /** The consumer: the Element it is declared under. */
  from: ElementDecl;
  file: SourceFile;
  /** Where the entry sits in its file, e.g. `["services", "web", "relationships", 0]`. */
  path: (string | number)[];
  data: Record<string, unknown>;
}

export interface TargetDecl extends Position {
  id: string;
  project: Project;
  file: SourceFile;
  /** Where the declaration sits in its file, e.g. `["targets", "aws-eu", "targets", "eks-prod"]`. */
  path: string[];
  data: Record<string, unknown>;
  /** The Target it is nested under, if any. */
  parent?: TargetDecl;
}

export interface DeploymentDecl extends Position {
  project: Project;
  file: SourceFile;
  /** `["deployments", index]` in its file. */
  path: (string | number)[];
  data: Record<string, unknown>;
  /** What `service` and `target` resolve to, if anything. Set once every file is read. */
  service?: ElementDecl;
  target?: TargetDecl;
}

/** One Saved View under `views: structural:` or `views: dynamic:` in a Project file. */
export interface ViewDecl extends Position {
  kind: "structural" | "dynamic";
  id: string;
  project: Project;
  file: SourceFile;
  /** `["views", kind, id]` in its file. */
  path: string[];
  data: Record<string, unknown>;
}

/** One ADR file in a Project's `adr/` folder (any `.md` there but `template.md`). */
export interface AdrDecl {
  project: Project;
  /** Repo-relative, with `/` separators. */
  path: string;
  filename: string;
  /** The four-digit number, when the filename is `NNNN-slug.md`. */
  number?: string;
  /** The frontmatter's YAML, parsed; undefined when the file has no frontmatter. */
  frontmatter?: ParsedYaml;
  /** The frontmatter as plain data; empty when missing or unparsable. */
  data: Record<string, unknown>;
  /** The body's first `# ` heading, and its line in the file. */
  title?: { text: string; line: number };
  /** Everything after the frontmatter and the blank lines below it. */
  body: string;
  /** The line the body starts at. */
  bodyLine: number;
}

/** Everything Load read from disk, before rules run and the Bundle is built. */
/** A `repositories:` entry of `workspace.yaml`. */
export interface RepositoryDecl {
  path: string;
  /** The Archidocs folder inside it. */
  root: string;
  /** That folder, absolute. */
  folder: string;
  /** That folder, relative to the repository root, as issue paths are. */
  repoFolder: string;
  /** False when the folder isn't on disk. */
  present: boolean;
  url: string | null;
  /** The commit its files were read at, as the caller of Load knows it; null when unknown. */
  commit: string | null;
  /** Whether `path` is a git submodule of the Workspace repository; only checked when building history. */
  submodule?: boolean;
  file: SourceFile;
  index: number;
}

export interface LoadedWorkspace {
  /** Loaded in Projects-alone mode: a reference into a Project that isn't loaded is outside what is checked. */
  projectsAlone?: boolean;
  files: SourceFile[];
  repositories: RepositoryDecl[];
  /** Sorted by folder. */
  projects: Project[];
  teams: Located<Record<string, unknown>>[];
  environments: Located<Record<string, unknown>>[];
  /** `workspace.yaml`'s `viewer:` settings, defaults filled in. */
  viewer: { brokers: boolean };
  /** Sorted by file, then line. */
  elements: ElementDecl[];
  /** Sorted by file, then line. */
  relationships: RelationshipDecl[];
  /** Sorted by file, then line. */
  targets: TargetDecl[];
  /** Sorted by file, then line. */
  deployments: DeploymentDecl[];
  /** Sorted by file, then line. */
  views: ViewDecl[];
  /** Sorted by path. */
  adrs: AdrDecl[];
}
