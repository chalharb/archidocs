import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { diff } from "../../src/core/index.ts";
import { bundleAt, buildHistory, history, publishHistory, readIndex, writeSite } from "../../src/history/index.ts";
import { serializeBundle } from "../../src/revisions/index.ts";
import { validWorkspace } from "../support/fixtures.ts";
import { scriptedRepo, type RepoChanges } from "../support/git-history.ts";

// Simulates a crash mid-write (any write lands half its text, then throws) and a rename Windows refuses.
const crash = vi.hoisted(() => ({ on: false, rename: false }));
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
    rename: (async (from, to) => {
      if (crash.rename && String(to).includes(".archidocs")) throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
      return fs.rename(from, to);
    }) as typeof fs.rename,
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

  it("leaves no half-written cache file when a write dies midway, and still returns the built Bundle", async () => {
    const { first, a } = await twoWorkspaces();
    crash.on = true;
    try {
      expect(ids((await bundleAt(a, first)).bundle)).toContain("shop:only-in-a");
    } finally {
      crash.on = false;
    }
    const files = await readdir(join(a.repoRoot, ".archidocs", "cache"), { recursive: true });
    expect(files.filter((f) => f.endsWith(".json"))).toEqual([]);
  });

  it("keeps the previous cache file readable when a rewrite dies midway", async () => {
    const { first, a } = await twoWorkspaces();
    await bundleAt(a, first);
    const file = join(a.repoRoot, ".archidocs", "cache", "workspaces", "a", "archidocs", "bundles", `${first}.json`);
    const previous = (await readFile(file, "utf8")).replace(/"schemaVersion": *\d+/, '"schemaVersion": 0');
    await writeFile(file, previous);
    crash.on = true;
    try {
      expect(await bundleAt(a, first)).toMatchObject({ built: true });
    } finally {
      crash.on = false;
    }
    expect(await readFile(file, "utf8")).toBe(previous);
  });

  it("builds the same Bundle twice at once on an empty cache and leaves a valid file", async () => {
    const { first, a } = await twoWorkspaces();
    const both = await Promise.all([bundleAt(a, first), bundleAt(a, first)]);
    expect(both.map((r) => ids(r.bundle))).toEqual([ids(both[0].bundle), ids(both[0].bundle)]);
    expect(await bundleAt(a, first)).toMatchObject({ built: false });
  });

  it("still builds history when the cache can't be written, as when Windows refuses a rename", async () => {
    const { first, a } = await twoWorkspaces();
    crash.rename = true;
    try {
      expect(await buildHistory(a)).toMatchObject({ revisions: 2, built: 2 });
      expect(ids((await bundleAt(a, first)).bundle)).toContain("shop:only-in-a");
    } finally {
      crash.rename = false;
    }
  });

  it("still publishes every Revision and past Bundle when the cache can't be written", async () => {
    const { first, second, a } = await twoWorkspaces();
    const out = await mkdtemp(join(tmpdir(), "archidocs-site-"));
    onTestFinished(() => rm(out, { recursive: true, force: true }));
    crash.rename = true;
    try {
      expect(await publishHistory(a, out, { bundle: (await bundleAt(a, second)).bundle })).toEqual({ revisions: 2, kept: 2 });
    } finally {
      crash.rename = false;
    }
    const index = JSON.parse(await readFile(join(out, "bundles", "index.json"), "utf8"));
    expect(index.revisions.map((r: { sha: string }) => r.sha)).toEqual([second, first]);
    expect(ids(JSON.parse(await readFile(join(out, "bundles", `${first}.json`), "utf8")))).toContain("shop:only-in-a");
  });

  it("publishes a current Bundle, not a stale cache file the cache could not rewrite", async () => {
    const { first, second, a } = await twoWorkspaces();
    const current = (await bundleAt(a, first)).bundle;
    const file = join(a.repoRoot, ".archidocs", "cache", "workspaces", "a", "archidocs", "bundles", `${first}.json`);
    await writeFile(file, (await readFile(file, "utf8")).replace(/"schemaVersion": *\d+/, '"schemaVersion": 0'));
    const out = await mkdtemp(join(tmpdir(), "archidocs-site-"));
    onTestFinished(() => rm(out, { recursive: true, force: true }));
    crash.rename = true;
    try {
      await publishHistory(a, out, { bundle: (await bundleAt(a, second)).bundle });
    } finally {
      crash.rename = false;
    }
    expect(JSON.parse(await readFile(join(out, "bundles", `${first}.json`), "utf8"))).toEqual(JSON.parse(serializeBundle(current)));
  });

  it("keeps a published site's index, past Bundles and Workspace Bundle whole when a rewrite dies midway", async () => {
    const { first, second, a } = await twoWorkspaces();
    const out = await mkdtemp(join(tmpdir(), "archidocs-site-"));
    onTestFinished(() => rm(out, { recursive: true, force: true }));
    await publishHistory(a, out, { bundle: (await bundleAt(a, second)).bundle });
    const files = ["workspace.bundle.json", join("bundles", "index.json"), join("bundles", `${first}.json`)];
    const before = await Promise.all(files.map((f) => readFile(join(out, f), "utf8")));
    const index = JSON.parse(before[1]!);
    crash.on = true;
    try {
      await expect(writeSite(out, { bundle: (await bundleAt(a, first)).bundle, index, past: [{ sha: first, bundle: (await bundleAt(a, second)).bundle }] })).rejects.toThrow("crash");
    } finally {
      crash.on = false;
    }
    expect(await Promise.all(files.map((f) => readFile(join(out, f), "utf8")))).toEqual(before);
  });
});
