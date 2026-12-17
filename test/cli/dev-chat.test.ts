import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { loadChat } from "../../src/cli/chat-model.ts";
import { archidocs } from "../support/cli.ts";
import { landscapeWorkspace } from "../support/fixtures.ts";
import { writeWorkspace } from "../support/workspace.ts";

// `dev` runs until the process ends, so an in-process run closes its server when the test does.
vi.mock("../../src/cli/dev.ts", async (original) => {
  const real = await original<typeof import("../../src/cli/dev.ts")>();
  return {
    ...real,
    serveDev: async (options: Parameters<typeof real.serveDev>[0]) => {
      const server = await real.serveDev(options);
      onTestFinished(() => server.close());
      return server;
    },
  };
});

const ADDRESS = /on (http:\/\/\S+\/) /;

/** Runs `archidocs dev` in-process in `cwd` with `model` as `ARCHIDOCS_CHAT_MODEL`. */
async function dev(cwd: string, model: string, ...args: string[]) {
  const { stderr } = await archidocs(cwd, { ARCHIDOCS_CHAT_MODEL: model }, "dev", "--port", "0", ...args);
  return { url: ADDRESS.exec(stderr)![1]!, stderr };
}

const cli = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));

/**
 * Runs the real `archidocs dev` in `cwd` until it prints its address. Only for a provider package that the resolve hook must
 * find in the user's project: Vitest loads modules itself, so the hook never runs in-process.
 */
async function devBinary(cwd: string, model: string) {
  const child = spawn(process.execPath, [cli, "dev", "--port", "0"], { cwd, env: { ...process.env, ARCHIDOCS_CHAT_MODEL: model }, stdio: ["ignore", "pipe", "pipe"] });
  onTestFinished(() => void child.kill());
  let stderr = "";
  const url = await new Promise<string>((resolve, reject) => {
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      const match = ADDRESS.exec(stderr);
      if (match) resolve(match[1]!);
    });
    child.on("exit", (code) => reject(new Error(`exited ${code}: ${stderr}`)));
  });
  return { url, stderr };
}

/** A project whose node_modules holds `@ai-sdk/<name>`, the way a user's own install does; the CLI runs from elsewhere. */
async function project(name: string, source: string) {
  const { repoRoot } = await writeWorkspace(landscapeWorkspace);
  const dir = join(repoRoot, "node_modules/@ai-sdk", name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: `@ai-sdk/${name}`, type: "module", exports: "./index.js" }));
  await writeFile(join(dir, "index.js"), source);
  return repoRoot;
}

const testProvider = `export const ${"test"} = { languageModel: (id) => ({ specificationVersion: "v4", provider: "test.chat", modelId: id }) };`;

describe("archidocs dev with ARCHIDOCS_CHAT_MODEL", () => {
  it("serves no endpoint when the variable is unset", async () => {
    const { repoRoot } = await writeWorkspace(landscapeWorkspace);
    const { url, stderr } = await dev(repoRoot, "");
    expect((await fetch(new URL("chat", url))).status).toBe(404);
    expect(stderr).not.toContain("ARCHIDOCS_CHAT_MODEL");
  });

  it("answers the probe with the provider package found in the project, whatever the model id holds", async () => {
    const root = await project("test", testProvider);
    const { url } = await devBinary(root, "test:org/model:v1");
    expect(await (await fetch(new URL("chat", url))).json()).toEqual({ endpoint: "archidocs/chat", provider: "test.chat", model: "org/model:v1" });
  });

  it("names the install command for a missing provider package and keeps serving", async () => {
    const { repoRoot } = await writeWorkspace(landscapeWorkspace);
    const { url, stderr } = await dev(repoRoot, "nosuch:m");
    expect(stderr).toContain("npm install @ai-sdk/nosuch");
    expect((await fetch(new URL("chat", url))).status).toBe(404);
    expect((await fetch(url)).status).toBe(200);
  });

  it("reports a malformed value, or a provider name that is no package name, and keeps serving", async () => {
    const { repoRoot } = await writeWorkspace(landscapeWorkspace);
    for (const value of ["anthropic", ":m", "anthropic:", "../../x:m", "a/b:m", "A:m"]) {
      const { url, stderr } = await dev(repoRoot, value);
      expect(stderr).toContain("ARCHIDOCS_CHAT_MODEL");
      expect(stderr).not.toContain("npm install");
      expect((await fetch(url)).status).toBe(200);
    }
  });

  it("shows an error inside an installed provider package, not the install hint", async () => {
    const root = await project("broken", 'throw new Error("boom inside the package");');
    const { url, stderr } = await devBinary(root, "broken:m");
    expect(stderr).toContain("boom inside the package");
    expect(stderr).not.toContain("npm install");
    expect((await fetch(url)).status).toBe(200);
  });

  it("serves no endpoint with --host beyond loopback, because anyone on the network could spend the user's money", async () => {
    const { repoRoot } = await writeWorkspace(landscapeWorkspace);
    const { url, stderr } = await dev(repoRoot, "test:m", "--host", "0.0.0.0");
    expect(stderr).toContain("--host 0.0.0.0");
    expect((await fetch(new URL("chat", url))).status).toBe(404);
  });
});

describe("loadChat", () => {
  it("names every missing package in one install command", async () => {
    const loaded = await loadChat("anthropic:claude-x", process.cwd(), () => false);
    expect(loaded).toEqual({ problem: expect.stringContaining("npm install ai @modelcontextprotocol/client @ai-sdk/anthropic") });
  });
});
