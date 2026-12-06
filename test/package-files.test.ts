import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("the npm tarball", () => {
  it("holds each example's archidocs/ files and nothing else from examples/", () => {
    const [{ files }] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) as [{ files: { path: string }[] }];
    const examples = files.map((f) => f.path).filter((p) => p.startsWith("examples/"));
    expect(examples.filter((p) => !/^examples\/(quick-start|big-bank|kitchen-sink)\/archidocs\//.test(p))).toEqual([]);
    for (const name of ["quick-start", "big-bank", "kitchen-sink"]) expect(examples).toContain(`examples/${name}/archidocs/workspace.yaml`);
    expect(examples.some((p) => p.includes("/history/"))).toBe(false);
  });
});
