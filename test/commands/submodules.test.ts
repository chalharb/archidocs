import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build, buildHistory, check, diff } from "../../src/commands/index.ts";
import { buildBundleAt, history, revisions } from "../../src/history/index.ts";
import { INDEX_PATH, pastBundlePath, type RevisionIndex } from "../../src/revisions/index.ts";
import type { Bundle } from "../../src/schema/bundle.ts";
import { checkoutAt } from "../../src/workspace/index.ts";
import { inWorkspace, scriptedRepo } from "../support/git-history.ts";
import { VIEWER_DIR } from "./support.ts";

const PAYMENTS_URL = "https://github.com/acme/payments";
const workspace = (path: string) => ({
  "workspace.yaml": `teams:\n  core:\n    name: Core\nrepositories:\n  - path: ${path}\n    url: ${PAYMENTS_URL}\n`,
  "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
  "shop/services.yaml": "services:\n  web:\n    name: Web\n",
});
const paymentsProject = { "archidocs/payments/project.yaml": "id: payments\nname: Payments\nowner: core\n" };
const services = (...ids: string[]) => ({ "archidocs/payments/services.yaml": `services:\n${ids.map((id) => `  ${id}:\n    name: ${id}\n`).join("")}` });

const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
const scripted = async () => {
  const repo = await scriptedRepo();
  temps.push(repo.repoRoot);
  return repo;
};
const siteOf = async (checkout: ReturnType<typeof checkoutAt>) => {
  const out = await mkdtemp(join(tmpdir(), "archidocs-out-"));
  temps.push(out);
  expect(await build(checkout, { out, viewerDir: VIEWER_DIR, keep: "all", bundleOnly: false })).toEqual({ kind: "site", out });
  return async (path: string) => JSON.parse(await readFile(join(out, path), "utf8")) as Bundle;
};
const ids = (bundle: Bundle) => bundle.elements.map((e) => e.id);

describe("Project repositories checked out as submodules", () => {
  it("rebuilds each past Bundle from the Project repository's pinned commit, and records every repository's commit", async () => {
    const payments = await scripted();
    const first = await payments.commit("Payments API", "2026-01-01T12:00:00Z", { ...paymentsProject, ...services("api") });
    const second = await payments.commit("Ledger", "2026-01-02T12:00:00Z", services("api", "ledger"));
    payments.git("checkout", "--quiet", first);

    const ws = await scripted();
    ws.addSubmodule("repos/payments", payments.repoRoot);
    const older = await ws.commit("Model", "2026-01-10T12:00:00Z", inWorkspace(workspace("../repos/payments")));
    ws.pin("repos/payments", second);
    const newer = await ws.commit("Bump payments", "2026-01-11T12:00:00Z", { "archidocs/shop/services.yaml": "services:\n  web:\n    name: Web shop\n" });

    const read = await siteOf(checkoutAt(join(ws.repoRoot, "archidocs")));

    expect(ids(await read(pastBundlePath(older)))).toEqual(["payments:api", "shop:web"]);
    expect(ids(await read(pastBundlePath(newer)))).toEqual(["payments:api", "payments:ledger", "shop:web"]);
    expect((await read(pastBundlePath(older))).repositories).toEqual([{ path: "../repos/payments", url: PAYMENTS_URL, commit: first }]);
    expect((await read("workspace.bundle.json")).repositories).toEqual([{ path: "../repos/payments", url: PAYMENTS_URL, commit: second }]);
  });

  it("makes a pin bump a Revision when it changes the Model, and not when it only moved app code", async () => {
    const payments = await scripted();
    await payments.commit("Payments API", "2026-01-01T12:00:00Z", { ...paymentsProject, ...services("api") });
    const ws = await scripted();
    ws.addSubmodule("repos/payments", payments.repoRoot);
    const model = await ws.commit("Model", "2026-01-10T12:00:00Z", inWorkspace(workspace("../repos/payments")));
    const ledger = await payments.commit("Ledger", "2026-01-11T12:00:00Z", services("api", "ledger"));
    const appCode = await payments.commit("App code", "2026-01-12T12:00:00Z", { "src/app.ts": "export {};\n" });
    ws.pin("repos/payments", ledger);
    const bump = await ws.commit("Bump payments to Ledger", "2026-01-13T12:00:00Z", {});
    ws.pin("repos/payments", appCode);
    await ws.commit("Bump payments to App code", "2026-01-14T12:00:00Z", {});

    const read = await siteOf(checkoutAt(join(ws.repoRoot, "archidocs")));
    const index = (await read(INDEX_PATH)) as unknown as RevisionIndex;

    expect(index.revisions.map((r) => [r.sha, r.changedIds])).toEqual([
      [bump, ["payments:ledger"]],
      [model, expect.arrayContaining(["payments", "payments:api", "shop", "shop:web"])],
    ]);
  });

  it("shows a Project moved into a Project repository, and back, as one Change on the Project", async () => {
    const ws = await scripted();
    const inside = await ws.commit("Model", "2026-01-10T12:00:00Z", inWorkspace({ ...workspace("../repos/payments"), "payments/project.yaml": paymentsProject["archidocs/payments/project.yaml"], "payments/services.yaml": services("api")["archidocs/payments/services.yaml"] }));
    const payments = await scripted();
    await payments.commit("Payments, moved", "2026-01-11T12:00:00Z", { ...paymentsProject, ...services("api") });
    ws.addSubmodule("repos/payments", payments.repoRoot);
    const moved = await ws.commit("Move payments out", "2026-01-12T12:00:00Z", { "archidocs/payments/project.yaml": null, "archidocs/payments/services.yaml": null });
    ws.git("rm", "--quiet", "repos/payments");
    const back = await ws.commit("Move payments back", "2026-01-13T12:00:00Z", inWorkspace({ "payments/project.yaml": paymentsProject["archidocs/payments/project.yaml"], "payments/services.yaml": services("api")["archidocs/payments/services.yaml"] }));
    const checkout = checkoutAt(join(ws.repoRoot, "archidocs"));

    for (const [from, to] of [[inside, moved], [moved, back]] as const) {
      const result = await diff(checkout, { from, to });
      expect(result.kind === "ok" && result.changes.map((c) => [c.type, c.kind, c.id, c.fields])).toEqual([["changed", "project", "payments", ["folder", "repository"]]]);
    }
  });

  it("fails building history with repository-not-submodule for a sibling checkout, which still loads for check and records its HEAD", async () => {
    const sibling = await scripted();
    const head = await sibling.commit("Payments API", "2026-01-01T12:00:00Z", { ...paymentsProject, ...services("api") });
    const ws = await scripted();
    await ws.commit("Model", "2026-01-10T12:00:00Z", inWorkspace(workspace(`../../${basename(sibling.repoRoot)}`)));
    const checkout = checkoutAt(join(ws.repoRoot, "archidocs"));

    expect(await check(checkout)).toEqual({ kind: "checked", issues: [] });
    expect((await checkout.load()).bundle.repositories).toEqual([{ path: `../../${basename(sibling.repoRoot)}`, url: PAYMENTS_URL, commit: head }]);
    const history = await buildHistory(checkout);
    expect(history.kind === "errors" && history.issues.map((i) => [i.rule, i.file, i.line])).toEqual([["repository-not-submodule", "archidocs/workspace.yaml", 5]]);
    const out = await mkdtemp(join(tmpdir(), "archidocs-out-"));
    temps.push(out);
    expect((await build(checkout, { out, viewerDir: VIEWER_DIR, keep: "all", bundleOnly: false })).kind).toBe("errors");
    expect((await build(checkout, { out, viewerDir: VIEWER_DIR, keep: "all", bundleOnly: true })).kind).toBe("bundle");
  });

  it("reads a file replaced by a submodule as no pin on that side", async () => {
    const payments = await scripted();
    await payments.commit("Payments API", "2026-01-01T12:00:00Z", { ...paymentsProject, ...services("api") });
    const ws = await scripted();
    await ws.commit("Model", "2026-01-10T12:00:00Z", { ...inWorkspace(workspace("../repos/payments")), "repos/payments": "a placeholder file\n" });
    ws.git("rm", "--quiet", "repos/payments");
    ws.addSubmodule("repos/payments", payments.repoRoot);
    const added = await ws.commit("Add payments", "2026-01-11T12:00:00Z", {});

    const h = history(ws.repoRoot, join(ws.repoRoot, "archidocs"));
    expect((await revisions(h)).map((r) => r.sha)[0]).toBe(added);
  });

  it("reads no pin through a .gitmodules name that climbs out of modules/", async () => {
    const payments = await scripted();
    await payments.commit("Payments API", "2026-01-01T12:00:00Z", { ...paymentsProject, ...services("api") });
    const ws = await scripted();
    ws.addSubmodule("repos/payments", payments.repoRoot);
    const named = await ws.commit("Model", "2026-01-10T12:00:00Z", inWorkspace(workspace("../repos/payments")));
    await writeFile(join(ws.repoRoot, ".gitmodules"), (await readFile(join(ws.repoRoot, ".gitmodules"), "utf8")).replace('"repos/payments"', '"x/../repos/payments"'));
    const climbing = await ws.commit("Rename the submodule", "2026-01-11T12:00:00Z", {});

    const h = history(ws.repoRoot, join(ws.repoRoot, "archidocs"));
    expect(ids(await buildBundleAt(h, named))).toEqual(["payments:api", "shop:web"]);
    expect(ids(await buildBundleAt(h, climbing))).toEqual(["shop:web"]);
  });

  it("decides each pin bump once per process", async () => {
    const payments = await scripted();
    await payments.commit("Payments API", "2026-01-01T12:00:00Z", { ...paymentsProject, ...services("api") });
    const ws = await scripted();
    ws.addSubmodule("repos/payments", payments.repoRoot);
    await ws.commit("Model", "2026-01-10T12:00:00Z", inWorkspace(workspace("../repos/payments")));
    const ledger = await payments.commit("Ledger", "2026-01-11T12:00:00Z", services("api", "ledger"));
    ws.pin("repos/payments", ledger);
    const bump = await ws.commit("Bump payments", "2026-01-12T12:00:00Z", {});
    const h = history(ws.repoRoot, join(ws.repoRoot, "archidocs"));
    expect((await revisions(h))[0]!.sha).toBe(bump);

    // With the submodule's history gone, only a remembered verdict still finds the bump.
    await rename(join(ws.repoRoot, ".git/modules"), join(ws.repoRoot, ".git/modules-gone"));
    expect((await revisions(h))[0]!.sha).toBe(bump);
  });
});
