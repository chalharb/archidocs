import { join, relative, sep } from "node:path";
import type { DirEntry, FileSystem } from "../core/fs.ts";
import { git } from "../git.ts";

/**
 * A read-only FileSystem over `folder` (relative to the repo root; "" is the
 * whole repo) in the tree of one commit, and the folders above it. Paths are
 * absolute under `repoRoot`, as on disk; files are read with `git show`, so
 * no worktree is needed. git runs in `gitDir`, such as a submodule's git
 * folder when `repoRoot` is where the submodule is checked out.
 */
export async function gitFileSystem(repoRoot: string, commit: string, folder: string, gitDir = repoRoot): Promise<FileSystem> {
  const run = (...args: string[]) => inGitDir(gitDir, ...args);
  // Every blob and tree under `folder` and above it, by its folder.
  const children = new Map<string, DirEntry[]>([["", []]]);
  const kinds = new Map<string, "blob" | "tree">([["", "tree"]]);
  const pathspec = folder === "" ? [] : ["--", `:(literal)${folder}`];
  for (const line of (await run("ls-tree", "-r", "-t", "-z", "--full-tree", commit, ...pathspec)).split("\0")) {
    const match = /^\d+ (blob|tree) \S+\t(.*)$/s.exec(line);
    if (!match) continue; // submodules and the trailing empty entry
    const [, kind, path] = match as unknown as [string, "blob" | "tree", string];
    kinds.set(path, kind);
    if (kind === "tree") children.set(path, children.get(path) ?? []);
    const slash = path.lastIndexOf("/");
    const dir = slash < 0 ? "" : path.slice(0, slash);
    // ls-tree lists a tree before its entries, so the folder's list exists.
    children.get(dir)!.push({ name: path.slice(slash + 1), isDirectory: kind === "tree" });
  }
  const inRepo = (path: string) => {
    const rel = relative(repoRoot, path).split(sep).join("/");
    return rel.startsWith("..") ? undefined : rel;
  };
  const missing = (path: string) => Object.assign(new Error(`ENOENT: no such file or directory at ${commit.slice(0, 7)}, '${path}'`), { code: "ENOENT" });
  return {
    readFile: async (path) => {
      const rel = inRepo(path);
      if (rel === undefined || kinds.get(rel) !== "blob") throw missing(path);
      return run("show", `${commit}:${rel}`);
    },
    readDir: async (path) => {
      const rel = inRepo(path);
      const entries = rel === undefined ? undefined : children.get(rel);
      if (!entries) throw missing(path);
      return entries;
    },
    exists: async (path) => {
      const rel = inRepo(path);
      return rel !== undefined && kinds.has(rel);
    },
  };
}

// A removed submodule's git folder keeps a `core.worktree` that no longer exists, which git would chdir to; these reads need no worktree.
const inGitDir = (gitDir: string, ...args: string[]) => git(gitDir, "--work-tree=.", ...args);

/** A commit's sha, committer date (ISO 8601), author name and subject. */
export interface CommitInfo {
  sha: string;
  date: string;
  author: string;
  subject: string;
}

const COMMIT_FORMAT = "%H%x00%cI%x00%an%x00%s";
const parseCommit = (line: string): CommitInfo => {
  const [sha, date, author, subject] = line.split("\0") as [string, string, string, string];
  return { sha, date, author, subject };
};

export async function commitInfo(repoRoot: string, sha: string): Promise<CommitInfo> {
  return parseCommit((await git(repoRoot, "log", "-1", `--format=${COMMIT_FORMAT}`, sha)).trim());
}

/**
 * The default branch: what `origin/HEAD` points at, else a local `main` or
 * `master`, else HEAD.
 */
export async function defaultBranch(repoRoot: string): Promise<string> {
  for (const candidate of ["refs/remotes/origin/HEAD", "refs/heads/main", "refs/heads/master"]) {
    if (await git(repoRoot, "rev-parse", "--verify", "--quiet", `${candidate}^{commit}`).then(() => true, () => false)) return candidate;
  }
  return "HEAD";
}

/** A path a commit changed against its first parent. */
export interface PathChange {
  path: string;
  /** True when either side is a submodule's gitlink. */
  gitlink: boolean;
  /** The submodule commit pinned before and after; undefined on a side with no gitlink (nothing, a file or a folder). */
  from?: string;
  to?: string;
}

/**
 * First-parent commits on `branch`, newest first, that changed something
 * under any of `paths` (relative to the repo root; "" is the whole repo)
 * against their first parent, with what they changed there. A merge counts
 * by what it brought to the branch.
 */
export async function firstParentCommitsTouching(repoRoot: string, branch: string, paths: string[]): Promise<(CommitInfo & { changes: PathChange[] })[]> {
  // `:(literal)` keeps spaces and glob characters in a path literal; `--` keeps a path that is gone from the tip a path.
  // The whole repo is still a pathspec ("."), so commits that change nothing drop out as they do for any folder.
  const pathspecs = paths.map((path) => (path === "" ? "." : `:(literal)${path}`));
  const out = await git(repoRoot, "log", "--first-parent", "--diff-merges=first-parent", "--raw", "--no-renames", "--no-abbrev", "-z", `--format=%x01${COMMIT_FORMAT}`, branch, "--", ...pathspecs);
  return out.split("\x01").filter(Boolean).map((chunk) => {
    const [sha, date, author, subject, ...raw] = chunk.split("\0") as [string, string, string, string, ...string[]];
    const changes: PathChange[] = [];
    // Each change is `:<mode> <mode> <sha> <sha> <status>` then its path.
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const [fromMode, toMode, from, to] = raw[i]!.trim().slice(1).split(" ") as [string, string, string, string];
      const [fromLink, toLink] = [fromMode === "160000", toMode === "160000"];
      changes.push({ path: raw[i + 1]!, gitlink: fromLink || toLink, ...(fromLink ? { from } : {}), ...(toLink ? { to } : {}) });
    }
    return { sha, date, author, subject, changes };
  });
}

/** The tree id at `path` in `commit` of the repo in `gitDir`, or "" when `path` isn't there. Throws when `commit` isn't. */
export async function treeAt(gitDir: string, commit: string, path: string): Promise<string> {
  await inGitDir(gitDir, "cat-file", "-e", `${commit}^{commit}`);
  return (await inGitDir(gitDir, "rev-parse", "--verify", "--quiet", `${commit}:${path}`).catch(() => "")).trim();
}

/** Tag names by the commit they point at. */
export async function tagsByCommit(repoRoot: string): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  const out = await git(repoRoot, "for-each-ref", "--format=%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end) %(refname:short)", "refs/tags");
  for (const line of out.split("\n").filter(Boolean)) {
    const [sha, name] = line.split(" ") as [string, string];
    map.set(sha, [...(map.get(sha) ?? []), name].sort());
  }
  return map;
}

/** The commit a submodule at `path` (relative to the repo root) is pinned to in `commit`'s tree, or undefined when `path` is no submodule there. */
export async function submodulePin(repoRoot: string, commit: string, path: string): Promise<string | undefined> {
  const entry = await git(repoRoot, "ls-tree", "-z", commit, "--", `:(literal)${path}`);
  return /^160000 commit (\S+)\t/.exec(entry)?.[1];
}

/** The name `.gitmodules` in `commit` gives the submodule at `path`, which names its git folder under `modules/`. */
export async function submoduleName(repoRoot: string, commit: string, path: string): Promise<string | undefined> {
  const out = await git(repoRoot, "config", "--blob", `${commit}:.gitmodules`, "-z", "--get-regexp", "^submodule\\..*\\.path$").catch(() => "");
  for (const entry of out.split("\0")) {
    const [key, value] = entry.split("\n") as [string, string | undefined];
    if (value === path) return key.slice("submodule.".length, -".path".length);
  }
  return undefined;
}

export const joinRepo = (repoRoot: string, rel: string) => (rel === "" ? repoRoot : join(repoRoot, rel));
