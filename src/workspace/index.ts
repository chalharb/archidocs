import { readdir, realpath, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { findProjectsRoot, findWorkspaceRoot, load, nodeFileSystem, readRepositories, type LoadResult } from "../core/index.ts";
import { isSkippedName, isWorkspaceFile } from "../core/workspace-files.ts";
import { gitHead, gitTopLevel } from "../git.ts";
import { history, type History } from "../history/index.ts";

export { isWorkspaceFile } from "../core/workspace-files.ts";

/** The git repo a Checkout is in: the Workspace root with symlinks resolved, git's top level, and the History handle over both. */
export interface Repo {
  /** The Workspace root, realpath'd. */
  realRoot: string;
  /** `git rev-parse --show-toplevel` from `realRoot`. */
  repoRoot: string;
  history: History;
}

/**
 * A Workspace root on disk, possibly inside a git repo: what the CLI, dev and
 * the MCP server read a Workspace from. Git facts are looked up lazily; HEAD
 * and the files are read on every call, so a commit or an edit is seen.
 */
export interface Checkout {
  /** The folder read, as given or found and not realpath'd (what users see): the Workspace root, or in Projects-alone mode the folder the Projects were found in. */
  readonly root: string;
  /** Whether the Projects are loaded without a `workspace.yaml`, so checks that need the rest of the Workspace are skipped. */
  readonly projectsAlone: boolean;
  /** The git repo, or undefined outside git. Looked up once. */
  repo(): Promise<Repo | undefined>;
  /** How the Workspace is named (a picture's source line, a site's `site.json`): its repo's folder, else the root's. */
  name(): Promise<string>;
  /** HEAD's sha and commit time, read on every call; both null outside git or before the first commit. */
  head(): Promise<{ commit: string | null; builtAt: string | null }>;
  /** The working tree's Bundle and issues, recorded at HEAD; with `history`, also checks it can be read at past commits. */
  load(options?: { history?: boolean }): Promise<LoadResult>;
  /** The Archidocs folder of each `repositories:` entry that is on disk, absolute. */
  repositoryFolders(): Promise<string[]>;
  /** Path, mtime and size of every Workspace file, in the root and each repository folder, in a stable order: changes when a Workspace file does. */
  fingerprint(): Promise<string>;
}

/** A Checkout at a known Workspace root (the folder holding `workspace.yaml`), or with `projectsAlone` at a folder of Projects with no `workspace.yaml`. */
export function checkoutAt(root: string, { projectsAlone = false }: { projectsAlone?: boolean } = {}): Checkout {
  let repo: Promise<Repo | undefined> | undefined;
  const checkout: Checkout = {
    root,
    projectsAlone,
    repo: () =>
      (repo ??= (async () => {
        // Resolve first: `history()` and `load` make paths relative to git's top level, which git resolves.
        const realRoot = await realpath(root);
        const repoRoot = await gitTopLevel(realRoot);
        return repoRoot ? { realRoot, repoRoot, history: history(repoRoot, realRoot) } : undefined;
      })()),
    name: async () => basename((await checkout.repo())?.repoRoot ?? root),
    head: () => gitHead(root),
    load: async (options = {}) => {
      const [found, { commit, builtAt }] = await Promise.all([checkout.repo(), checkout.head()]);
      const fs = nodeFileSystem();
      const mode = { ...(projectsAlone ? { projectsAlone } : {}), ...(options.history ? { history: true } : {}), repositoryCommit: (path: string) => checkoutHead(join(root, path)) };
      return found ? load({ fs, root: found.realRoot, repoRoot: found.repoRoot, commit, builtAt, ...mode }) : load({ fs, root, commit, builtAt, ...mode });
    },
    repositoryFolders: async () => {
      const base = (await checkout.repo())?.realRoot ?? root;
      return (await readRepositories(nodeFileSystem(), base)).filter((r) => r.present).map((r) => r.folder);
    },
    fingerprint: async () => (await Promise.all([root, ...(await checkout.repositoryFolders())].map(fingerprint))).join("\n"),
  };
  return checkout;
}

/** The Checkout whose Workspace holds `start`: walking up from it, a folder holding `workspace.yaml` or its `archidocs/` one. Undefined when there is none. */
export async function findCheckout(start: string): Promise<Checkout | undefined> {
  const root = await findWorkspaceRoot(nodeFileSystem(), start);
  return root === undefined ? undefined : checkoutAt(root);
}

/** The Checkout of the Projects found from `start` when there is no Workspace: what `check` and the MCP server use inside a Project repository. */
export async function findProjectsCheckout(start: string): Promise<Checkout | undefined> {
  const root = await findProjectsRoot(nodeFileSystem(), start);
  return root === undefined ? undefined : checkoutAt(root, { projectsAlone: true });
}

/** HEAD of the git checkout whose top folder is `dir`; null when `dir` is missing, outside git or inside another checkout. */
async function checkoutHead(dir: string): Promise<string | null> {
  const real = await realpath(dir).catch(() => undefined);
  return real !== undefined && (await gitTopLevel(real)) === real ? (await gitHead(real)).commit : null;
}

async function fingerprint(root: string): Promise<string> {
  const lines: string[] = [];
  const dirs = [root];
  for (let i = 0; i < dirs.length; i++) {
    for (const entry of await readdir(dirs[i]!, { withFileTypes: true })) {
      if (isSkippedName(entry.name)) continue;
      const path = join(dirs[i]!, entry.name);
      if (entry.isDirectory()) dirs.push(path);
      else if (isWorkspaceFile(relative(root, path))) {
        const s = await stat(path);
        lines.push(`${path}\0${s.mtimeMs}\0${s.size}`);
      }
    }
  }
  return lines.sort().join("\n");
}
