import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(readFileSync(new URL("../../.github/workflows/proto.yml", import.meta.url), "utf8"));
const steps: { run?: string }[] = workflow.jobs.pack.steps;

describe("the prototype tarball workflow", () => {
  it("runs on proto branches and by hand only", () => {
    expect(workflow.on).toEqual({ push: { branches: ["proto/**"] }, workflow_dispatch: null });
  });

  it("can write releases and nothing else: no OIDC, no npm environment, no pnpm cache", () => {
    const text = readFileSync(new URL("../../.github/workflows/proto.yml", import.meta.url), "utf8");
    expect(workflow.jobs.pack.permissions).toEqual({ contents: "write" });
    expect(workflow.jobs.pack.environment).toBeUndefined();
    expect(text).not.toMatch(/id-token|cache: pnpm|npm publish/);
  });

  it("tags a prerelease that is never latest, without a semantic-release `v` tag", () => {
    const release = steps.map((s) => s.run ?? "").join("\n");
    expect(JSON.stringify(workflow.jobs.pack.steps)).toContain("proto-${{ steps.name.outputs.slug }}");
    expect(release).toMatch(/--prerelease --latest=false/);
    expect(release).toContain("--clobber");
  });
});
