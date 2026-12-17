import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { landscapeWorkspace } from "../support/fixtures.ts";
import { writeWorkspace } from "../support/workspace.ts";

const cli = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));

/** Runs `archidocs dev` in `cwd` with `env` added, until it prints its address; stderr is read as it grows. */
async function dev(cwd: string, env: Record<string, string>) {
  const child = spawn(process.execPath, [cli, "dev", "--port", "0"], { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  onTestFinished(() => void child.kill());
  let stderr = "";
  const url = await new Promise<string>((resolve, reject) => {
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      const match = /on (http:\/\/\S+\/) /.exec(stderr);
      if (match) resolve(match[1]!);
    });
    child.on("exit", (code) => reject(new Error(`exited ${code}: ${stderr}`)));
  });
  return { url, stderr: () => stderr };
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
    const root = await project("test", testProvider);
    const { url, stderr } = await dev(root, { ARCHIDOCS_CHAT_MODEL: "" });
    expect((await fetch(new URL("chat", url))).status).toBe(404);
    expect(stderr()).not.toContain("ARCHIDOCS_CHAT_MODEL");
  });

  it("answers the probe with the provider package found in the project, whatever the model id holds", async () => {
    const root = await project("test", testProvider);
    const { url } = await dev(root, { ARCHIDOCS_CHAT_MODEL: "test:org/model:v1" });
    expect(await (await fetch(new URL("chat", url))).json()).toEqual({ endpoint: "archidocs/chat", provider: "test.chat", model: "org/model:v1" });
  });

  it("names the install command for a missing provider package and keeps serving", async () => {
    const { repoRoot } = await writeWorkspace(landscapeWorkspace);
    const { url, stderr } = await dev(repoRoot, { ARCHIDOCS_CHAT_MODEL: "nosuch:m" });
    expect(stderr()).toContain("npm install @ai-sdk/nosuch");
    expect((await fetch(new URL("chat", url))).status).toBe(404);
    expect((await fetch(url)).status).toBe(200);
  });

  it("reports a malformed value, or a provider name that is no package name, and keeps serving", async () => {
    const { repoRoot } = await writeWorkspace(landscapeWorkspace);
    for (const value of ["anthropic", ":m", "anthropic:", "../../x:m", "a/b:m", "A:m"]) {
      const { url, stderr } = await dev(repoRoot, { ARCHIDOCS_CHAT_MODEL: value });
      expect(stderr()).toContain("ARCHIDOCS_CHAT_MODEL");
      expect(stderr()).not.toContain("npm install");
      expect((await fetch(url)).status).toBe(200);
    }
  });

  it("shows an error inside an installed provider package, not the install hint", async () => {
    const root = await project("broken", 'throw new Error("boom inside the package");');
    const { url, stderr } = await dev(root, { ARCHIDOCS_CHAT_MODEL: "broken:m" });
    expect(stderr()).toContain("boom inside the package");
    expect(stderr()).not.toContain("npm install");
    expect((await fetch(url)).status).toBe(200);
  });

  it("refuses a question from another origin, which would spend the user's money", async () => {
    const root = await project("test", testProvider);
    const { url } = await dev(root, { ARCHIDOCS_CHAT_MODEL: "test:m" });
    const post = (origin?: string) => fetch(new URL("chat", url), { method: "POST", headers: { "content-type": "text/plain", ...(origin ? { origin } : {}) }, body: "{}" });
    expect((await post("https://evil.example")).status).toBe(403);
    expect((await post("http://localhost:1")).status).toBe(403);
    expect((await post(new URL(url).origin)).status).toBe(400);
  });
});

describe("loadChat", () => {
  it("names every missing package in one install command", async () => {
    const { loadChat } = await import("../../src/cli/chat-model.ts");
    const loaded = await loadChat("anthropic:claude-x", process.cwd(), () => false);
    expect(loaded).toEqual({ problem: expect.stringContaining("npm install ai @modelcontextprotocol/client @ai-sdk/anthropic") });
  });
});

describe("archidocs dev --host beyond loopback", () => {
  it("serves no endpoint, because anyone on the network could spend the user's money", async () => {
    const root = await project("test", testProvider);
    const child = spawn(process.execPath, [cli, "dev", "--port", "0", "--host", "0.0.0.0"], { cwd: root, env: { ...process.env, ARCHIDOCS_CHAT_MODEL: "test:m" }, stdio: ["ignore", "pipe", "pipe"] });
    onTestFinished(() => void child.kill());
    let stderr = "";
    const url = await new Promise<string>((resolve) =>
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
        const match = /on (http:\/\/\S+\/) /.exec(stderr);
        if (match) resolve(match[1]!);
      }),
    );
    expect(stderr).toContain("--host 0.0.0.0");
    expect((await fetch(new URL("chat", url))).status).toBe(404);
  });
});
