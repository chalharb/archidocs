import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { diff } from "../../src/core/index.ts";
import { bundleAt, buildHistory, history, readIndex } from "../../src/history/index.ts";
import { serializeBundle } from "../../src/revisions/index.ts";
import { validWorkspace } from "../support/fixtures.ts";
import { scriptedRepo, type RepoChanges } from "../support/git-history.ts";

// Simulates a crash mid-write: any cache write lands half its text, then throws.
const crash = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    writeFile: (async (path, data, ...rest) => {
      if (crash.on) {
        await fs.writeFile(path, String(data).slice(0, 10));
        throw new Error("crash");
      }
      return fs.writeFile(path, data, ...rest);
    }) as typeof fs.writeFile,
  };
});

const under = (folder: string, files: Record<string, string>): RepoChanges => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]));
const service = (id: string) => ({ "shop/extra.yaml": `services:\n  ${id}:\n    name: ${id}\n` });

/** Two Workspaces in one repo, `a/archidocs` and `b/archidocs`; each commit gives each a Service the other lacks. */
async function twoWorkspaces() {
  const repo = await scriptedRepo();
  const first = await repo.commit("Both", "2026-01-10T12:00:00Z", { ...under("a/archidocs", { ...validWorkspace, ...service("only-in-a") }), ...under("b/archidocs", { ...validWorkspace, ...service("only-in-b") }) });
  const second = await repo.commit("Both again", "2026-02-10T12:00:00Z", { ...under("a/archidocs", service("still-only-in-a")), ...under("b/archidocs", service("still-only-in-b")) });
  const a = history(repo.repoRoot, join(repo.repoRoot, "a", "archidocs"));
  const b = history(repo.repoRoot, join(repo.repoRoot, "b", "archidocs"));
  return { repo, first, second, a, b };
}

const ids = (bundle: { elements: { id: string }[] }) => bundle.elements.map((e) => e.id);

describe("the history cache", () => {
  it("keeps each Workspace's past Bundles and Revision index apart", async () => {
    const { first, second, a, b } = await twoWorkspaces();

    await buildHistory(a);
    await buildHistory(b);

    expect(ids((await bundleAt(a, first)).bundle)).toContain("shop:only-in-a");
    expect(ids((await bundleAt(b, first)).bundle)).toContain("shop:only-in-b");
    expect(ids((await bundleAt(b, first)).bundle)).not.toContain("shop:only-in-a");
    expect(diff((await bundleAt(b, first)).bundle, (await bundleAt(b, second)).bundle).map((c) => c.id).sort()).toEqual(["shop:only-in-b", "shop:still-only-in-b"]);
    expect((await readIndex(a)).revisions.flatMap((r) => r.changedIds)).not.toContain("shop:only-in-b");
    expect((await readIndex(b)).revisions.flatMap((r) => r.changedIds)).toEqual(expect.arrayContaining(["shop:only-in-b", "shop:still-only-in-b"]));
    expect((await readIndex(b)).revisions.flatMap((r) => r.changedIds)).not.toContain("shop:only-in-a");
  });

  it("never serves a Bundle or index cached under the old commit-only key", async () => {
    const { repo, first, a, b } = await twoWorkspaces();
    const old = join(repo.repoRoot, ".archidocs", "cache", "bundles");
    await mkdir(old, { recursive: true });
    await writeFile(join(old, `${first}.json`), serializeBundle((await bundleAt(a, first)).bundle));
    await writeFile(join(old, "index.json"), JSON.stringify({ schemaVersion: (await readIndex(b)).schemaVersion, revisions: [{ sha: first, changedIds: ["shop:only-in-a"] }] }));

    expect(await bundleAt(b, first)).toMatchObject({ built: true });
    expect(ids((await bundleAt(b, first)).bundle)).not.toContain("shop:only-in-a");
    expect((await readIndex(b)).revisions).toEqual([]);
    // A Workspace at the repo root must not inherit the old layout's folder either.
    const root = history(repo.repoRoot, repo.repoRoot);
    expect(ids((await bundleAt(root, first)).bundle)).toEqual([]);
    expect((await readIndex(root)).revisions).toEqual([]);
  });

  it("leaves no half-written cache file when a write dies midway", async () => {
    const { first, a } = await twoWorkspaces();
    crash.on = true;
    try {
      await expect(bundleAt(a, first)).rejects.toThrow("crash");
    } finally {
      crash.on = false;
    }
    const files = await readdir(join(a.repoRoot, ".archidocs", "cache"), { recursive: true });
    expect(files.filter((f) => f.endsWith(".json"))).toEqual([]);
  });
});
