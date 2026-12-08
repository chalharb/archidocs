import { readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { changedIds, countChanges, diff, load, nodeFileSystem, readRepositories, repositoryEntries, type FileSystem } from "../core/index.ts";
import { Bundle, SCHEMA_VERSION } from "../schema/bundle.ts";
import { git } from "../git.ts";
import { BUNDLES_DIR, INDEX_PATH, INDEX_VERSION, pastBundleFile, serializeBundle, serializeIndex, timeSpan, type PreviewMark, type RevisionEntry, type RevisionIndex } from "../revisions/index.ts";
import { commitInfo, defaultBranch, firstParentCommitsTouching, gitFileSystem, joinRepo, submoduleName, submodulePin, tagsByCommit, treeAt, type CommitInfo, type PathChange } from "./git.ts";
import { pointMessage, resolvePoint } from "./points.ts";
import { writeSite, type PastBundle, type SiteContent } from "./site.ts";

export { migrateBundle, migrations, type Migration } from "../revisions/index.ts";
export { type CommitInfo } from "./git.ts";
export { writeSite, type PastBundle, type SiteContent } from "./site.ts";
export { resolvePoint, pointMessage, type PointFailure, type ResolvedPoint } from "./points.ts";

/** The cache a checkout keeps past Bundles and their index entries in, under the repo root. */
export const CACHE_DIR = join(".archidocs", "cache");

/** Where a Workspace's history lives: its git repo and the Workspace root within it. */
export interface History {
  repoRoot: string;
  /** The Workspace root relative to the repo root, with `/` separators; "" when they are the same folder. */
  workspacePath: string;
}

export const history = (repoRoot: string, workspaceRoot: string): History => ({
  repoRoot,
  workspacePath: relative(repoRoot, workspaceRoot).split(sep).join("/"),
});

/**
 * The cache's layout: each Workspace keeps its index and past Bundles under
 * `workspaces/<workspacePath>/`, so Workspaces in one repo never share them.
 * The old commit-only `bundles/` beside it is never read; users may delete it.
 */
const workspaceCache = (h: History) => join(h.repoRoot, CACHE_DIR, "workspaces", h.workspacePath);
const bundlesDir = (h: History) => join(workspaceCache(h), BUNDLES_DIR);
const bundleFile = (h: History, sha: string) => join(bundlesDir(h), pastBundleFile(sha));
const indexFile = (h: History) => join(workspaceCache(h), INDEX_PATH);

/** Writes a cache file whole. The cache is optional, so a failed write (such as a rename Windows refuses) is dropped and the next run rebuilds it. */
const writeCache = (file: string, text: string) => nodeFileSystem().writeFile(file, text).catch(() => {});

/**
 * The Revisions: first-parent commits on `branch` (the default branch when
 * omitted), newest first, that changed something under the Workspace root
 * or bumped a Project repository's pin to a commit whose `root` differs.
 */
export async function revisions(h: History, branch?: string): Promise<CommitInfo[]> {
  const ref = branch ?? (await defaultBranch(h.repoRoot));
  const root = joinRepo(h.repoRoot, h.workspacePath);
  // shortcut: bumps are looked for at the paths `repositories:` lists at the branch tip, so an entry since removed has no bump Revisions; read each commit's entries if that matters.
  const paths = (await repositoriesAt(h, ref)).map((r) => repoPath(h, root, r.path)).filter((p) => !p.startsWith("../"));
  const found: CommitInfo[] = [];
  for (const { changes, ...commit } of await firstParentCommitsTouching(h.repoRoot, ref, [h.workspacePath, ...paths])) {
    if (await changesModel(h, root, commit.sha, changes)) found.push(commit);
  }
  return found;
}

/** A Project repository's `path` relative to the repo root, with `/` separators; it starts with `../` when outside the repo. */
const repoPath = (h: History, root: string, path: string) => relative(h.repoRoot, join(root, path)).split(sep).join("/");

/** The `repositories:` entries of `workspace.yaml` at `rev`; none when it has none. */
const repositoriesAt = async (h: History, rev: string) =>
  repositoryEntries(await git(h.repoRoot, "show", `${rev}:${h.workspacePath === "" ? "" : `${h.workspacePath}/`}workspace.yaml`).catch(() => ""));

/** `changesModel`'s verdict on a commit's pin bumps, by repo, Workspace, commit and bumped paths: a commit's trees never change, so it is decided once per process. */
const bumpVerdicts = new Map<string, Promise<boolean>>();

/** Whether a commit changed a file under the Workspace root, or moved a `repositories:` pin to a commit whose `root` folder differs. */
async function changesModel(h: History, root: string, sha: string, changes: PathChange[]): Promise<boolean> {
  const inRoot = (path: string) => h.workspacePath === "" || path.startsWith(`${h.workspacePath}/`);
  if (changes.some((c) => !c.gitlink && inRoot(c.path))) return true;
  const bumps = new Map(changes.filter((c) => c.gitlink).map((c) => [c.path, c]));
  if (bumps.size === 0) return false;
  const key = [h.repoRoot, h.workspacePath, sha, ...bumps.keys()].join("\0");
  const verdict = bumpVerdicts.get(key) ?? bumpsChangeModel(h, root, sha, bumps);
  bumpVerdicts.set(key, verdict);
  // A failure (a pin missing from a shallow submodule) is not remembered: the next call tries again.
  verdict.catch(() => bumpVerdicts.delete(key));
  return verdict;
}

async function bumpsChangeModel(h: History, root: string, sha: string, bumps: Map<string, PathChange>): Promise<boolean> {
  for (const repo of await repositoriesAt(h, sha)) {
    const path = repoPath(h, root, repo.path);
    const bump = bumps.get(path);
    if (!bump) continue;
    if (bump.to === undefined) return true; // the submodule is gone, and its Projects with it
    const gitDir = await submoduleGitDir(h, sha, path);
    if (!gitDir) continue;
    const tree = async (pin: string | undefined) => (pin === undefined ? "" : treeAt(gitDir, pin, repo.root).catch((e: unknown) => { throw missingPin(repo.path, pin, sha, e); }));
    if ((await tree(bump.from)) !== (await tree(bump.to))) return true;
  }
  return false;
}

/**
 * The git folder of the submodule at `path` (relative to the repo root) in `sha`'s `.gitmodules`, or undefined when it names none.
 * Anyone can write that name in a commit, so one that would leave `modules/` names none.
 */
async function submoduleGitDir(h: History, sha: string, path: string): Promise<string | undefined> {
  const name = await submoduleName(h.repoRoot, sha, path);
  if (!name || isAbsolute(name) || name.split(/[\\/]/).includes("..")) return undefined;
  const [common, dir] = (await git(h.repoRoot, "rev-parse", "--git-common-dir", "--git-path", `modules/${name}`)).trim().split("\n").map((p) => resolve(h.repoRoot, p)) as [string, string];
  return dir.startsWith(join(common, "modules") + sep) ? dir : undefined;
}

const missingPin = (path: string, pin: string, sha: string, cause: unknown) =>
  new HistoryError(`Project repository "${path}" is pinned to ${pin.slice(0, 7)} at ${sha.slice(0, 7)}, which its git history here doesn't have; check submodules out with full history (\`git submodule update --init\`, \`fetch-depth: 0\`).`, { cause });

/**
 * Builds the Bundle at one commit by reading the Workspace's files there
 * with git, with no worktree. A commit without the Workspace has an empty
 * Model. Issues are not reported: a past Bundle is what was there.
 */
export async function buildBundleAt(h: History, sha: string): Promise<Bundle> {
  const workspaceFs = await gitFileSystem(h.repoRoot, sha, h.workspacePath);
  const { date } = await commitInfo(h.repoRoot, sha);
  const root = joinRepo(h.repoRoot, h.workspacePath);
  if (!(await workspaceFs.exists(join(root, "workspace.yaml")))) return emptyBundle(sha, date);
  const { fs, pins } = await withSubmodules(h, sha, root, workspaceFs);
  return (await load({ fs, root, repoRoot: h.repoRoot, commit: sha, builtAt: date, repositoryCommit: async (path) => pins.get(path) ?? null })).bundle;
}

/**
 * `workspaceFs` with each `repositories:` entry that is a submodule at `sha`
 * read from the submodule's own history at its pinned commit. An entry that
 * is no submodule there contributes nothing. Pins are by the entry's `path`.
 */
async function withSubmodules(h: History, sha: string, root: string, workspaceFs: FileSystem): Promise<{ fs: FileSystem; pins: Map<string, string> }> {
  const mounts: { folder: string; fs: FileSystem }[] = [];
  const pins = new Map<string, string>();
  for (const repo of await readRepositories(workspaceFs, root)) {
    const path = repoPath(h, root, repo.path);
    const pin = path.startsWith("../") ? undefined : await submodulePin(h.repoRoot, sha, path);
    const gitDir = pin && (await submoduleGitDir(h, sha, path));
    if (!pin || !gitDir) continue;
    const folder = join(h.repoRoot, path);
    const fs = await gitFileSystem(folder, pin, repo.root, gitDir).catch((e: unknown) => {
      throw missingPin(repo.path, pin, sha, e);
    });
    mounts.push({ folder, fs });
    pins.set(repo.path, pin);
  }
  const pick = (path: string) => mounts.find((m) => path === m.folder || path.startsWith(m.folder + sep))?.fs ?? workspaceFs;
  return { fs: { readFile: (p) => pick(p).readFile(p), readDir: (p) => pick(p).readDir(p), exists: (p) => pick(p).exists(p) }, pins };
}

/**
 * The Bundle at one commit from the cache, built and cached when missing.
 * A cached Bundle from another `schemaVersion` is rebuilt with this
 * Archidocs and overwritten, never compared raw.
 */
export async function bundleAt(h: History, sha: string): Promise<{ bundle: Bundle; built: boolean }> {
  const cached = await readCached(h, sha);
  if (cached) return { bundle: cached, built: false };
  const bundle = await buildBundleAt(h, sha);
  await writeCache(bundleFile(h, sha), serializeBundle(bundle));
  return { bundle, built: true };
}

async function readCached(h: History, sha: string): Promise<Bundle | undefined> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(bundleFile(h, sha), "utf8"));
  } catch {
    return undefined;
  }
  if ((raw as { schemaVersion?: unknown }).schemaVersion !== SCHEMA_VERSION) return undefined;
  const parsed = Bundle.safeParse(raw);
  return parsed.success && parsed.data.commit === sha ? parsed.data : undefined;
}

export async function readIndex(h: History): Promise<RevisionIndex> {
  try {
    const index = JSON.parse(await readFile(indexFile(h), "utf8")) as RevisionIndex;
    if (index.schemaVersion === INDEX_VERSION && Array.isArray(index.revisions)) return index;
  } catch {
    // No index yet, or an unreadable one: start again.
  }
  return { schemaVersion: INDEX_VERSION, revisions: [] };
}

export interface BuildResult {
  /** Revisions in scope, and how many of them needed a Bundle or index entry built. */
  revisions: number;
  built: number;
  /** The Revision index as built, even when the cache could not keep it. */
  index: RevisionIndex;
}

/**
 * Backfills cached Bundles and index entries for every Revision, or those
 * at or after `since` (a ref's commit time, or the start of a date).
 * Idempotent: a Revision whose entry and Bundle are already cached is
 * skipped, so a second run builds nothing.
 */
export async function buildHistory(h: History, options: { since?: string } = {}): Promise<BuildResult> {
  const all = await revisions(h);
  const since = options.since === undefined ? undefined : await sinceTime(h, options.since);
  const inScope = since === undefined ? all : all.filter((r) => Date.parse(r.date) >= since);
  const index = await readIndex(h);
  const entries = new Map(index.revisions.map((e) => [e.sha, e]));
  const tags = await tagsByCommit(h.repoRoot);
  let built = 0;
  let changed = false;

  for (const rev of [...inScope].reverse()) {
    const entry = entries.get(rev.sha);
    const cached = entry ? await readCached(h, rev.sha) : undefined;
    if (entry && cached) continue;
    const { bundle } = await bundleAt(h, rev.sha);
    const previous = all[all.indexOf(rev) + 1];
    const before = previous ? (await bundleAt(h, previous.sha)).bundle : emptyBundle(null, null);
    const changes = diff(before, bundle);
    entries.set(rev.sha, { ...rev, tags: [], counts: countChanges(changes), changedIds: changedIds(changes), bundle: true });
    built++;
    changed = true;
  }

  // Tags move independently of commits, so refresh them on every run.
  for (const [sha, entry] of entries) {
    const now = tags.get(sha) ?? [];
    if (JSON.stringify(now) !== JSON.stringify(entry.tags)) {
      entries.set(sha, { ...entry, tags: now });
      changed = true;
    }
  }
  // A cached entry whose commit left the branch (a reset or rebase) must be dropped, even when nothing was built.
  const onBranch = new Set(all.map((r) => r.sha));
  if ([...entries.keys()].some((sha) => !onBranch.has(sha))) changed = true;
  if (!changed) return { revisions: inScope.length, built, index };
  const order = new Map(all.map((r, i) => [r.sha, i]));
  const revisionsOut = [...entries.values()]
    .filter((e) => order.has(e.sha))
    .sort((a, b) => order.get(a.sha)! - order.get(b.sha)!)
    .map(({ sha, date, subject, author, tags: t, counts, changedIds: ids, bundle }) => ({ sha, date, subject, author, tags: t, counts, changedIds: ids, bundle }));
  const fresh = { schemaVersion: INDEX_VERSION, revisions: revisionsOut };
  await writeCache(indexFile(h), serializeIndex(fresh));
  return { revisions: inScope.length, built, index: fresh };
}

/** Where `--since` starts: a day's start, a time as given (UTC without a zone), else the commit date of the commit the point names. */
async function sinceTime(h: History, since: string): Promise<number> {
  const own = timeSpan(since);
  if (own) return own.start;
  const point = await resolvePoint(h, since);
  if (!point.ok) throw new HistoryError(pointMessage(since, point));
  return Date.parse((await commitInfo(h.repoRoot, point.sha)).date);
}

/** Past Bundles a published site keeps by default: the latest 200 Revisions, plus every tagged one. */
export const DEFAULT_KEEP = 200;

/** The latest Bundle and the Workspace's name, which a site holds beside its history. */
export type Latest = Pick<SiteContent, "bundle" | "workspace" | "mcp">;

export interface PublishResult {
  revisions: number;
  kept: number;
}

/**
 * Writes a site through {@link writeSite}: the latest Bundle and its name,
 * `bundles/<sha>.json` for each kept Revision and `bundles/index.json`
 * listing every Revision. Kept are the
 * latest `keep` Revisions plus every tagged one; the others stay in the
 * index with `bundle: false`. Bundles come from the checkout's cache,
 * backfilled from git first, so nothing is fetched. A Bundle file left in
 * the folder by an earlier build is removed once its Revision is dropped.
 */
export async function publishHistory(h: History, out: string, latest: Latest, { keep = DEFAULT_KEEP }: { keep?: number | "all" } = {}): Promise<PublishResult> {
  const index = (await gitHasCommits(h.repoRoot)) ? (await buildHistory(h)).index : { schemaVersion: INDEX_VERSION, revisions: [] };
  const revisionsOut = index.revisions.map((entry, i) => ({ ...entry, bundle: keep === "all" || i < keep || entry.tags.length > 0 }));
  const past: PastBundle[] = [];
  for (const { sha, bundle: keepIt } of revisionsOut) {
    if (!keepIt) continue;
    // Copy only a cache file readCached accepted; one the cache could not rewrite may be stale, so publish the fresh build.
    const { bundle, built } = await bundleAt(h, sha);
    past.push(built ? { sha, bundle } : { sha, from: bundleFile(h, sha) });
  }
  await writeSite(out, { ...latest, index: { schemaVersion: INDEX_VERSION, revisions: revisionsOut }, past });
  return { revisions: revisionsOut.length, kept: past.length };
}

/** The two sides a preview site Compares: the base branch's latest Revision and the PR head. */
export interface PreviewSides {
  /** The base branch's name, such as `main`; its Revision is read from `origin/<base>`. */
  base: string;
  baseRevision: CommitInfo;
  baseBundle: Bundle;
  /** The Bundle of the Revision before the base's, for the base entry's counts. */
  beforeBase: Bundle;
  head: CommitInfo;
}

/**
 * Finds a preview's sides from what the checkout already has: the latest
 * Revision on `origin/<base>` (or its tip, when the base has no Revision
 * yet) and HEAD. It never fetches; a missing `origin/<base>` is an error.
 */
export async function previewSides(h: History, base: string): Promise<PreviewSides> {
  const ref = `refs/remotes/origin/${base}`;
  const tip = (await git(h.repoRoot, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`).catch(() => "")).trim();
  if (!tip) throw new HistoryError(`origin/${base} is not in this checkout; fetch the base branch before building (archidocs never fetches).`);
  const headSha = (await git(h.repoRoot, "rev-parse", "--verify", "--quiet", "HEAD^{commit}").catch(() => "")).trim();
  if (!headSha) throw new HistoryError("A preview needs HEAD to be a commit.");
  const onBase = await revisions(h, ref);
  const baseRevision = onBase[0] ?? (await commitInfo(h.repoRoot, tip));
  const before = onBase[1];
  return {
    base,
    baseRevision,
    baseBundle: (await bundleAt(h, baseRevision.sha)).bundle,
    beforeBase: before ? (await bundleAt(h, before.sha)).bundle : emptyBundle(null, null),
    head: await commitInfo(h.repoRoot, headSha),
  };
}

/**
 * Writes a preview site through {@link writeSite}: the head as the latest
 * Bundle, and in `bundles/` the base's Bundle, the head's (the
 * checkout as built) and an index of the two, newest first, marked with
 * `preview`. The head's counts are against the base.
 */
export async function publishPreview(h: History, out: string, sides: PreviewSides, latest: Latest): Promise<PreviewMark> {
  const head = latest.bundle;
  const tags = await tagsByCommit(h.repoRoot);
  const entry = (rev: CommitInfo, before: Bundle, after: Bundle): RevisionEntry => {
    const changes = diff(before, after);
    const { sha, date, subject, author } = rev;
    return { sha, date, subject, author, tags: tags.get(sha) ?? [], counts: countChanges(changes), changedIds: changedIds(changes), bundle: true };
  };
  const { baseRevision, baseBundle } = sides;
  const revisionsOut = [entry(sides.head, baseBundle, head)];
  if (sides.head.sha !== baseRevision.sha) revisionsOut.push(entry(baseRevision, sides.beforeBase, baseBundle));
  const preview = { base: sides.base, baseSha: baseRevision.sha, headSha: sides.head.sha };
  await writeSite(out, {
    ...latest,
    index: { schemaVersion: INDEX_VERSION, preview, revisions: revisionsOut },
    past: [
      { sha: baseRevision.sha, bundle: baseBundle },
      { sha: sides.head.sha, bundle: head },
    ],
  });
  return preview;
}

/** The base branch origin/HEAD names, else `main`. */
export async function defaultBaseBranch(repoRoot: string): Promise<string> {
  const ref = (await git(repoRoot, "symbolic-ref", "--quiet", "refs/remotes/origin/HEAD").catch(() => "")).trim();
  return ref.startsWith("refs/remotes/origin/") ? ref.slice("refs/remotes/origin/".length) : "main";
}

async function gitHasCommits(repoRoot: string): Promise<boolean> {
  return git(repoRoot, "rev-parse", "--verify", "--quiet", "HEAD^{commit}").then(
    () => true,
    () => false,
  );
}

/** A point in time that names no commit, or history that can't be read. */
export class HistoryError extends Error {}

/** The Bundle of a commit with no Workspace, or before the first Revision: an empty Model. */
export function emptyBundle(commit: string | null, builtAt: string | null): Bundle {
  return { schemaVersion: SCHEMA_VERSION, commit, builtAt, repositories: [], teams: [], environments: [], viewer: { brokers: false }, projects: [], elements: [], relationships: [], targets: [], deployments: [], views: [], adrs: [] };
}
