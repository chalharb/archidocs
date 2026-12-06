/**
 * Paths into the repo this site documents. The site builds from the repo's
 * own code and files, never from the npm release, so its reference pages and
 * diagrams match the commit they were built from.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * The repo root, with a trailing slash: the nearest folder at or above the
 * working directory that holds `src/cli/commands.ts`. Found from the working
 * directory, not `import.meta.url`, because the build bundles this module.
 */
export const REPO_ROOT: URL = findRoot(process.cwd());

function findRoot(from: string): URL {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "src/cli/commands.ts")) && existsSync(join(dir, "website"))) return pathToFileURL(`${dir}/`);
    if (dirname(dir) === dir) throw new Error(`Run the docs build inside the archidocs repo; no repo root above ${from}.`);
  }
}

/** The site's own folder, `website/`, with a trailing slash. */
export const WEBSITE_ROOT = new URL("website/", REPO_ROOT);

export const repoPath = (path: string): string => fileURLToPath(new URL(path, REPO_ROOT));

export const readRepoFile = (path: string): string => readFileSync(repoPath(path), "utf8");

/**
 * The latest stable release to document. A stable `package.json` version is it. A beta commits its prerelease
 * version back, so then the highest stable tag in `tags` stands in, else the prerelease version itself.
 */
export function stableVersion(packageVersion: string, tags: readonly string[]): string {
  if (!packageVersion.includes("-")) return packageVersion;
  const newer = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  const stable = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t)).map((t) => t.slice(1));
  return stable.sort(newer).at(-1) ?? packageVersion;
}

function gitTags(): string[] {
  try {
    return execFileSync("git", ["tag", "--list", "v*"], { cwd: fileURLToPath(REPO_ROOT), encoding: "utf8" }).split("\n");
  } catch {
    return [];
  }
}

/**
 * The release the site documents: `ARCHIDOCS_DOCS_VERSION` when set (the publish workflow sets it, since a
 * stable release no longer commits `package.json`), else the latest stable release: the root `package.json`'s
 * version, or the last stable tag when betas have committed a prerelease version there.
 */
export const VERSION: string = process.env.ARCHIDOCS_DOCS_VERSION || stableVersion((JSON.parse(readRepoFile("package.json")) as { version: string }).version, gitTags());

/** The GitHub repository, for links to source files and releases. */
export const GITHUB_URL = "https://github.com/chalharb/archidocs";
