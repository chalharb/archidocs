import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (name: string) => parse(readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8"));
const ci = read("ci.yml");
const alpha = read("alpha.yml");
const guard: string = alpha.jobs.build.steps.find((s: { name?: string }) => s.name === "Check the version is an alpha").run;

describe("CI's manual run", () => {
  it("takes the ref and the version", () => {
    expect(Object.keys(ci.on.workflow_dispatch.inputs)).toEqual(["ref", "version"]);
  });

  it("skips every regular job, and the release only runs on a push", () => {
    for (const [name, job] of Object.entries<{ if?: string }>(ci.jobs)) {
      if (name === "alpha" || name === "release") continue;
      expect(job.if, name).toBe("github.event_name != 'workflow_dispatch'");
    }
    expect(ci.jobs.release.if).toBe("github.event_name == 'push' && (github.ref_name == 'main' || github.ref_name == 'beta')");
  });

  it("calls the alpha workflow only from beta", () => {
    expect(ci.jobs.alpha.if).toBe("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/beta'");
    expect(ci.jobs.alpha.uses).toBe("./.github/workflows/alpha.yml");
    expect(ci.jobs.alpha.permissions["id-token"]).toBe("write");
  });
});

describe("the Alpha workflow", () => {
  it("publishes in the npm environment with only an OIDC token", () => {
    expect(alpha.jobs.publish.environment).toBe("npm");
    expect(alpha.jobs.publish.permissions).toEqual({ "id-token": "write" });
  });

  it("publishes the built tarball and runs nothing else", () => {
    const steps = alpha.jobs.publish.steps;
    expect(steps.map((s: { uses?: string; run?: string }) => s.uses ?? s.run)).toEqual([
      "actions/setup-node@v7",
      "actions/download-artifact@v8",
      'npm publish "archidocs-$VERSION.tgz" --tag alpha --provenance',
    ]);
  });

  it("caches nothing, so `ref`'s code can't poison a cache `beta`'s release restores", () => {
    for (const [name, job] of Object.entries<{ steps: { with?: Record<string, unknown> }[] }>(alpha.jobs)) {
      for (const step of job.steps) expect(step.with?.cache, name).toBeUndefined();
    }
  });

  it("runs no repo code in the job that holds the OIDC token", () => {
    for (const job of Object.values<{ permissions?: Record<string, string>; steps: { uses?: string; run?: string }[] }>(alpha.jobs)) {
      if (job.permissions?.["id-token"] !== "write") continue;
      for (const step of job.steps) {
        expect(step.uses ?? "").not.toMatch(/checkout|pnpm/);
        expect(step.run ?? "").not.toMatch(/\bpnpm\b/);
      }
    }
  });

  it("builds without an OIDC token or an environment", () => {
    expect(alpha.jobs.build.permissions).toEqual({ contents: "read" });
    expect(alpha.jobs.build.environment).toBeUndefined();
    expect(alpha.jobs.publish.needs).toBe("build");
  });

  it("never interpolates an input into a script", () => {
    for (const job of Object.values<{ steps: { run?: string }[] }>(alpha.jobs)) {
      for (const step of job.steps) expect(step.run ?? "").not.toContain("${{");
    }
  });

  const check = (version: string) => spawnSync("bash", ["-c", guard], { encoding: "utf8", env: { ...process.env, VERSION: version } });

  it.each(["1.8.0-alpha.1", "2.0.0-alpha.proto-376.3"])("accepts %s", (version) => {
    expect(check(version).status).toBe(0);
  });

  it.each(["1.8.0", "1.8", "alpha", "1.8.0-", "1.8.0-alpha.", "1.8.0-beta.1", "1.8.0-rc.0", "1.8.0-alpha.1; rm -rf /"])("refuses %j", (version) => {
    const run = check(version);
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain("not an alpha");
  });
});
