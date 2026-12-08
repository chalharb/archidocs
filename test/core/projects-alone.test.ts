import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { load, nodeFileSystem, type Files } from "../../src/core/index.ts";

/** A Project repository: Project folders, no `workspace.yaml`. Everything that points outside `shop` is written here. */
const projectRepo: Files = {
  "shop/project.yaml": "id: shop\nname: Shop\nowner: storefront\n",
  "shop/model.yaml": `services:
  web:
    name: Web
    techology: Next.js
    relationships:
      - to: payments:api
      - to: cart
  cart:
    name: Cart
    owner: payments-team
    components:
      line:
        name: Line
    relationships:
      - to: shop:nothing
      - to: lost
targets:
  eks:
    name: EKS
    kind: cluster
deployments:
  - { service: web, environment: prod, target: eks }
  - { service: web, environment: prod, target: eks-typo }
  - { service: payments:api, environment: prod, target: eks }
  - { service: cart, environment: prod, target: payments:cluster }
views:
  dynamic:
    buy:
      title: Buy
      steps:
        - { from: web, to: payments:api }
        - { from: web, to: cart }
`,
  "shop/adr/0001-use-kafka.md": "---\nstatus: accepted\ndate: 2026-03-01\nelements: [payments:api, web, wbe]\n---\n# Use Kafka\n",
};

async function loadAlone(files: Files) {
  const root = await mkdtemp(join(tmpdir(), "archidocs-alone-"));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return load({ fs: nodeFileSystem(), root, repoRoot: root, projectsAlone: true });
}

describe("Load in Projects-alone mode", () => {
  it("reports errors local to the Projects and skips checks whose target is outside them", async () => {
    const { issues, skipped } = await loadAlone(projectRepo);

    expect(issues.map((i) => `${i.file}:${i.line} ${i.rule}`)).toEqual([
      "shop/adr/0001-use-kafka.md:4 unknown-adr-link",
      "shop/model.yaml:4 unknown-field",
      "shop/model.yaml:15 unknown-element",
      "shop/model.yaml:16 unknown-element",
      "shop/model.yaml:23 unknown-target",
    ]);
    expect(skipped?.map((s) => s.rule)).toEqual([
      "unknown-team",
      "unknown-environment",
      "unknown-project",
      "unknown-element",
      "wrong-kind",
      "unknown-target",
      "unknown-adr-link",
      "missing-step",
      "ambiguous-step",
      "return-without-relationship",
      "return-on-async",
    ]);
  });
});
