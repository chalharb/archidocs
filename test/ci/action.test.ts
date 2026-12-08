import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const action = parse(readFileSync(new URL("../../action.yml", import.meta.url), "utf8"));
const script: string = action.runs.steps.find((s: { name?: string }) => s.name === "Install archidocs").run;

// Runs the install step with npm and pnpm stubbed to print their arguments.
function install(env: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "action-"));
  for (const tool of ["npm", "pnpm"]) {
    writeFileSync(join(dir, tool), `#!/bin/sh\necho "${tool} $*"\n`);
    chmodSync(join(dir, tool), 0o755);
  }
  return execFileSync("bash", ["-c", script], {
    encoding: "utf8",
    env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_PATH: join(dir, "path"), GITHUB_ACTION_PATH: dir, VERSION: "", ACTION_REF: "", ...env },
  });
}

describe("the Action's install step", () => {
  it.each([["v1", "1"], ["v1.4", "1.4"], ["v1.4.0", "1.4.0"]])("installs %s from npm", (ref, version) => {
    const out = install({ ACTION_REF: ref });
    expect(out).toContain(`npm install --global archidocs@${version}`);
    expect(out).not.toContain("pnpm");
  });

  it("lets the version input win over the tag", () => {
    expect(install({ ACTION_REF: "v1", VERSION: "1.2.0" })).toContain("archidocs@1.2.0");
  });

  it.each(["", "beta", "main", "v1-beta", "1a2b3c4d5e6f", "v1.2.3.4"])("builds from source at ref %j", (ref) => {
    const out = install({ ACTION_REF: ref });
    expect(out).toContain("pnpm build");
    expect(out).not.toContain("archidocs@");
  });
});

const pathsScript: string = action.runs.steps.find((s: { name?: string }) => s.name === "Find the cache and site paths").run;

// Runs the paths step in `cwd` with `archidocs` stubbed; returns the exit code and output.
function paths(cwd: string): { status: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), "action-"));
  writeFileSync(join(dir, "archidocs"), `#!/bin/sh\necho '{"schemaVersion":1}'\n`);
  chmodSync(join(dir, "archidocs"), 0o755);
  const run = spawnSync("bash", ["-c", pathsScript], {
    cwd,
    encoding: "utf8",
    env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: join(dir, "output"), OUT: "_site" },
  });
  return { status: run.status ?? -1, out: run.stdout };
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "protocol.file.allow=always", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });
}

// A Workspace repository with one submodule, cloned with the given depth for the submodule.
function checkout(submoduleDepth: number | null): string {
  const base = mkdtempSync(join(tmpdir(), "action-repos-"));
  const sub = join(base, "sub");
  const ws = join(base, "ws");
  for (const repo of [sub, ws]) {
    mkdirSync(repo);
    git(repo, "init", "-q", "-b", "main");
    writeFileSync(join(repo, "a"), "1");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "one");
    writeFileSync(join(repo, "a"), "2");
    git(repo, "commit", "-qam", "two");
  }
  git(ws, "submodule", "add", "-q", pathToFileURL(sub).href, "repos/sub");
  git(ws, "commit", "-qm", "add submodule");
  const clone = join(base, "clone");
  git(base, "clone", "-q", ws, clone);
  const depth = submoduleDepth === null ? [] : [`--depth=${submoduleDepth}`];
  git(clone, "submodule", "update", "--init", ...depth);
  return clone;
}

describe("the Action's shallow-checkout check", () => {
  it("passes when the Workspace and its submodules are full", () => {
    expect(paths(checkout(null)).status).toBe(0);
  });

  it("warns, and goes on, on a shallow submodule, which may be no Project repository", () => {
    const run = paths(checkout(1));
    expect(run.status).toBe(0);
    expect(run.out).toContain("::warning::Submodule repos/sub is shallow; if it is a Project repository, check out with submodules: recursive and fetch-depth: 0.");
  });
});
