import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (name: string) => parse(readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8"));
const ci = read("ci.yml");
const alpha = read("alpha.yml");
const guard: string = alpha.jobs.publish.steps.find((s: { name?: string }) => s.name === "Check the version is a prerelease").run;

describe("CI's manual run", () => {
  it("takes the ref and the version", () => {
    expect(Object.keys(ci.on.workflow_dispatch.inputs)).toEqual(["ref", "version"]);
  });

  it("skips every regular job, and the release only runs on a push", () => {
    for (const [name, job] of Object.entries<{ if?: string }>(ci.jobs)) {
      if (name === "alpha") continue;
      expect(job.if, name).toMatch(/workflow_dispatch|github\.event_name == 'push'/);
    }
  });

  it("calls the alpha workflow only from beta", () => {
    expect(ci.jobs.alpha.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(ci.jobs.alpha.if).toContain("github.ref == 'refs/heads/beta'");
    expect(ci.jobs.alpha.uses).toBe("./.github/workflows/alpha.yml");
    expect(ci.jobs.alpha.permissions["id-token"]).toBe("write");
  });
});

describe("the Alpha workflow", () => {
  it("publishes in the npm environment with an OIDC token, and commits nothing", () => {
    expect(alpha.jobs.publish.environment).toBe("npm");
    expect(alpha.jobs.publish.permissions["id-token"]).toBe("write");
    expect(alpha.jobs.publish.permissions.contents).toBe("read");
  });

  it("never interpolates an input into a script", () => {
    for (const job of Object.values<{ steps: { run?: string }[] }>(alpha.jobs)) {
      for (const step of job.steps) expect(step.run ?? "").not.toContain("${{");
    }
  });

  const check = (version: string) => spawnSync("bash", ["-c", guard], { encoding: "utf8", env: { ...process.env, VERSION: version } });

  it.each(["1.8.0-alpha.1", "2.0.0-proto-376.3"])("accepts %s", (version) => {
    expect(check(version).status).toBe(0);
  });

  it.each(["1.8.0", "1.8", "alpha", "1.8.0-", "1.8.0-a; rm -rf /"])("refuses %j", (version) => {
    const run = check(version);
    expect(run.status).not.toBe(0);
    expect(run.stdout).toContain("not a prerelease");
  });
});
