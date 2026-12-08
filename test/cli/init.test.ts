import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/cli/init.ts";
import { archidocs } from "../support/cli.ts";

const skillDirs = [".agents/skills", ".claude/skills", ".github/skills"];
const skillIds = ["authoring", "consult", "fill-gaps", "describe"];

async function emptyRepo() {
  const repo = await mkdtemp(join(tmpdir(), "archidocs-init-"));
  execFileSync("git", ["init", "--quiet"], { cwd: repo });
  return repo;
}

const read = (repo: string, path: string) => readFile(join(repo, path), "utf8");

const { version } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
/** As if run from a global bin: no package runner sets a user agent. */
const globalBin = { npm_config_user_agent: "" };
/** As if run through `npx archidocs init`. */
const viaNpx = { npm_config_user_agent: "npm/10.9.2 node/v22.18.0 darwin arm64 workspaces/false" };

describe("archidocs init without a global install", () => {
  it("run through npx, writes a pinned on-demand command everywhere", async () => {
    const repo = await emptyRepo();
    const { code, stdout } = await archidocs(repo, viaNpx, "init");
    expect(code).toBe(0);
    const runner = `npx -y archidocs@${version}`;
    expect(stdout).toContain(`  ${runner} mcp --workspace archidocs`);
    for (const dir of skillDirs) expect(await read(repo, `${dir}/archidocs-authoring/SKILL.md`)).toContain(`\`${runner} guide --skill authoring\``);
    expect(await read(repo, "AGENTS.md")).toContain(`\`${runner} guide --skill authoring\``);
  });

  it("with archidocs in package.json, writes the local npx command even when run through a runner", async () => {
    const repo = await emptyRepo();
    await writeFile(join(repo, "package.json"), JSON.stringify({ devDependencies: { archidocs: "^1.3.0" } }));
    const { stdout } = await archidocs(repo, viaNpx, "init");
    expect(stdout).toContain("  npx archidocs mcp --workspace archidocs");
    expect(await read(repo, ".claude/skills/archidocs-authoring/SKILL.md")).toContain("`npx archidocs guide --skill authoring`");
    expect(await read(repo, "AGENTS.md")).toContain("`npx archidocs guide --skill authoring`");
  });

  it("re-run after the setup changes, replaces its pointer section in place and keeps the rest", async () => {
    const repo = await emptyRepo();
    await writeFile(join(repo, "AGENTS.md"), "# My repo\n\nHouse rules.\n");
    await writeFile(join(repo, "CLAUDE.md"), "# Claude\n");
    await archidocs(repo, globalBin, "init");
    for (const file of ["AGENTS.md", "CLAUDE.md"]) await writeFile(join(repo, file), (await read(repo, file)) + "\n## Later\n\nKept.\n");
    await writeFile(join(repo, "package.json"), JSON.stringify({ dependencies: { archidocs: "^1.3.0" } }));

    await archidocs(repo, globalBin, "init");
    for (const file of ["AGENTS.md", "CLAUDE.md"]) {
      const text = await read(repo, file);
      expect(text.match(/## Architecture model/g)).toHaveLength(1);
      expect(text).toContain("`npx archidocs guide --skill authoring`");
      expect(text).not.toContain("`archidocs guide --skill");
      expect(text).toMatch(/\n## Later\n\nKept\.\n$/);
    }
    expect(await read(repo, "AGENTS.md")).toMatch(/^# My repo\n\nHouse rules\.\n\n## Architecture model\n/);
  });
});

describe("archidocs init from a global bin", () => {
  it("scaffolds a Workspace that checks clean, installs the skill stub and points AGENTS.md at it", async () => {
    const repo = await emptyRepo();
    const { code, stdout } = await archidocs(repo, globalBin, "init");
    expect(code).toBe(0);

    expect(existsSync(join(repo, "archidocs/workspace.yaml"))).toBe(true);
    expect(await read(repo, ".gitignore")).toContain(".archidocs/");
    for (const dir of skillDirs) {
      const stub = await read(repo, `${dir}/archidocs-authoring/SKILL.md`);
      expect(stub).toMatch(/^---\nname: archidocs-authoring\ndescription: .+\n---\n/);
      expect(stub).toContain("get_guide");
      expect(stub).toContain("archidocs guide");
    }
    const agents = await read(repo, "AGENTS.md");
    for (const id of skillIds) expect(agents).toContain(`get_guide("${id}")`);
    expect(agents).toContain("`archidocs/`");
    expect(existsSync(join(repo, "CLAUDE.md"))).toBe(false);
    expect(stdout).toContain("archidocs mcp --workspace archidocs");

    expect((await archidocs(repo, "check")).code).toBe(0);
  });

  it("is safe to re-run: nothing is duplicated and an existing Workspace and AGENTS.md are kept", async () => {
    const repo = await emptyRepo();
    await writeFile(join(repo, "AGENTS.md"), "# My repo\n\nHouse rules.\n");
    await writeFile(join(repo, "CLAUDE.md"), "# Claude\n");
    await writeFile(join(repo, ".gitignore"), "node_modules/\n");
    await archidocs(repo, globalBin, "init");
    await writeFile(join(repo, "archidocs/workspace.yaml"), "teams:\n  core:\n    name: Core\n");
    const first = {
      agents: await read(repo, "AGENTS.md"),
      claude: await read(repo, "CLAUDE.md"),
      gitignore: await read(repo, ".gitignore"),
      stub: await read(repo, ".claude/skills/archidocs-authoring/SKILL.md"),
    };

    const again = await archidocs(repo, globalBin, "init");
    expect(again.code).toBe(0);
    expect(await read(repo, "AGENTS.md")).toBe(first.agents);
    expect(await read(repo, "CLAUDE.md")).toBe(first.claude);
    expect(await read(repo, ".gitignore")).toBe(first.gitignore);
    expect(await read(repo, ".claude/skills/archidocs-authoring/SKILL.md")).toBe(first.stub);
    expect(await read(repo, "archidocs/workspace.yaml")).toBe("teams:\n  core:\n    name: Core\n");

    expect(first.agents).toMatch(/^# My repo\n\nHouse rules\.\n\n/);
    expect(first.agents.match(/## Architecture model/g)).toHaveLength(1);
    expect(first.claude).toContain("archidocs-authoring");
    expect(first.gitignore).toBe("node_modules/\n.archidocs/\n");
  });

  it("uses the Workspace already found from the current folder", async () => {
    const repo = await emptyRepo();
    await mkdir(join(repo, "arch"), { recursive: true });
    await writeFile(join(repo, "arch/workspace.yaml"), "teams: {}\n");
    const { stdout } = await archidocs(join(repo, "arch"), globalBin, "init");
    expect(existsSync(join(repo, "archidocs"))).toBe(false);
    expect(await read(repo, "AGENTS.md")).toContain("`arch/`");
    expect(stdout).toContain("archidocs mcp --workspace arch");
  });

  it("--skill in a code repo installs only the stub and pointer, with no Workspace", async () => {
    const repo = await emptyRepo();
    const { code, stdout } = await archidocs(repo, globalBin, "init", "--skill");
    expect(code).toBe(0);
    expect(existsSync(join(repo, "archidocs"))).toBe(false);
    expect(existsSync(join(repo, ".gitignore"))).toBe(false);
    for (const dir of skillDirs) expect(existsSync(join(repo, `${dir}/archidocs-authoring/SKILL.md`))).toBe(true);
    expect(await read(repo, "AGENTS.md")).toContain("archidocs-authoring");
    expect(stdout).toContain("archidocs mcp --workspace <path-to-workspace-checkout>");
  });

  it("--skill --workspace prints the MCP command for that checkout", async () => {
    const repo = await emptyRepo();
    const { stdout } = await archidocs(repo, globalBin, "init", "--skill", "--workspace", "../architecture/archidocs");
    expect(stdout).toContain("archidocs mcp --workspace ../architecture/archidocs");
  });
});

describe("archidocs init writes the /archidocs session mode", () => {
  const agentPath = ".github/agents/archidocs.agent.md";

  it("writes the on-demand skill into every folder and a Copilot agent with the same instructions, for init and init --skill", async () => {
    for (const args of [["init"], ["init", "--skill"]]) {
      const repo = await emptyRepo();
      expect((await archidocs(repo, globalBin, ...args)).code).toBe(0);
      const agent = await read(repo, agentPath);
      expect(agent).toMatch(/^---\nname: Archidocs\ndescription: ".+"\ntools: \['read', 'search', 'edit', 'execute', 'todo', 'archidocs\/\*'\]\nskills: \["archidocs-authoring".*"archidocs-describe"\]\n---\n/);
      const body = agent.replace(/^---\n[\s\S]*?\n---\n\n/, "");
      for (const dir of skillDirs) {
        const stub = await read(repo, `${dir}/archidocs/SKILL.md`);
        expect(stub).toMatch(/^---\nname: archidocs\ndescription: .+\ndisable-model-invocation: true\n---\n/);
        expect(stub.endsWith(body)).toBe(true);
      }
      expect(await read(repo, "AGENTS.md")).toContain("Run `/archidocs` once");
    }
  });

  it("--no-claude-skills still writes the agent, and a re-run is quiet", async () => {
    const repo = await emptyRepo();
    await archidocs(repo, globalBin, "init", "--no-claude-skills");
    expect(existsSync(join(repo, agentPath))).toBe(true);
    expect(existsSync(join(repo, ".claude"))).toBe(false);
    const before = await read(repo, agentPath);
    const again = await archidocs(repo, globalBin, "init", "--no-claude-skills");
    expect(again.stdout).not.toMatch(/(Wrote|Updated) /);
    expect(await read(repo, agentPath)).toBe(before);
  });

  it("updates a stale agent file and names the runner in it", async () => {
    const repo = await emptyRepo();
    await mkdir(join(repo, ".github/agents"), { recursive: true });
    await writeFile(join(repo, agentPath), "old\n");
    const { stdout } = await archidocs(repo, viaNpx, "init");
    expect(stdout).toContain(`Updated ${agentPath}`);
    expect(await read(repo, agentPath)).toContain(`\`npx -y archidocs@${version}\``);
  });
});

describe("archidocs init writes a stub for every skill", () => {
  const stubPaths = (dirs: string[]) => dirs.flatMap((dir) => skillIds.map((id) => `${dir}/archidocs-${id}/SKILL.md`));

  it("writes four stubs per folder, and one pointer line per skill that names get_guide, for init and init --skill", async () => {
    for (const args of [["init"], ["init", "--skill"]]) {
      const repo = await emptyRepo();
      await writeFile(join(repo, "CLAUDE.md"), "# Claude\n");
      expect((await archidocs(repo, globalBin, ...args)).code).toBe(0);
      for (const id of skillIds) {
        for (const dir of skillDirs) expect(await read(repo, `${dir}/archidocs-${id}/SKILL.md`)).toMatch(new RegExp(`^---\nname: archidocs-${id}\ndescription: .+\n---\n`));
      }
      for (const file of ["AGENTS.md", "CLAUDE.md"]) {
        const lines = (await read(repo, file)).split("\n");
        for (const id of skillIds) {
          const line = lines.filter((l) => l.startsWith(`- \`archidocs-${id}\``));
          expect(line, `${file} ${id}`).toHaveLength(1);
          expect(line[0]).toContain(`get_guide("${id}")`);
          expect(line[0]).toContain(`archidocs guide --skill ${id}`);
        }
      }
    }
  });

  it("writes no mention of get_authoring_guide anywhere on a fresh init", async () => {
    const repo = await emptyRepo();
    await writeFile(join(repo, "CLAUDE.md"), "# Claude\n");
    await archidocs(repo, globalBin, "init");
    const files = [...stubPaths(skillDirs), "AGENTS.md", "CLAUDE.md", ".mcp.json"];
    for (const file of files) expect(await read(repo, file), file).not.toContain("get_authoring_guide");
  });

  it("--no-claude-skills skips .claude/skills but still writes the other folders and .mcp.json", async () => {
    const repo = await emptyRepo();
    const { code } = await archidocs(repo, globalBin, "init", "--no-claude-skills");
    expect(code).toBe(0);
    expect(existsSync(join(repo, ".claude"))).toBe(false);
    for (const path of stubPaths([".agents/skills", ".github/skills"])) expect(existsSync(join(repo, path)), path).toBe(true);
    expect(existsSync(join(repo, ".mcp.json"))).toBe(true);
  });

  it("re-running changes nothing and prints no file", async () => {
    const repo = await emptyRepo();
    await archidocs(repo, globalBin, "init");
    const files = [...stubPaths(skillDirs), "AGENTS.md", ".mcp.json"];
    const before = await Promise.all(files.map((path) => read(repo, path)));
    const again = await archidocs(repo, globalBin, "init");
    expect(again.stdout).not.toMatch(/(Wrote|Updated) /);
    expect(await Promise.all(files.map((path) => read(repo, path)))).toEqual(before);
  });

  it("appends beside a user's own `## Architecture model` section instead of overwriting it, and stays idempotent", async () => {
    const repo = await emptyRepo();
    const own = "# My repo\n\n## Architecture model\n\nOur own notes.\n\n## Later\n\nKept.\n";
    await writeFile(join(repo, "AGENTS.md"), own);
    await archidocs(repo, globalBin, "init");
    const first = await read(repo, "AGENTS.md");
    expect(first.startsWith(own)).toBe(true);
    expect(first).toContain("archidocs-authoring");
    await archidocs(repo, globalBin, "init");
    expect(await read(repo, "AGENTS.md")).toBe(first);
  });

  it("in CLAUDE.md too, appends after a user's own section and keeps its `###` subsection", async () => {
    const repo = await emptyRepo();
    const own = "# My repo\n\n## Architecture model\n\nOur own notes.\n\n### Detail\n\nMore notes.\n";
    for (const file of ["AGENTS.md", "CLAUDE.md"]) await writeFile(join(repo, file), own);
    await archidocs(repo, globalBin, "init");
    for (const file of ["AGENTS.md", "CLAUDE.md"]) {
      const text = await read(repo, file);
      expect(text.startsWith(own), file).toBe(true);
      expect(text.slice(own.length)).toMatch(/^\n## Architecture model\n[\s\S]*archidocs-authoring/);
    }
  });

  it("re-run after the setup changes, updates its own section in place when it follows a user's section of the same name", async () => {
    const repo = await emptyRepo();
    const own = "# My repo\n\n## Architecture model\n\nOur own notes.\n";
    for (const file of ["AGENTS.md", "CLAUDE.md"]) await writeFile(join(repo, file), own);
    await archidocs(repo, globalBin, "init");
    await writeFile(join(repo, "package.json"), JSON.stringify({ dependencies: { archidocs: "^1.3.0" } }));

    await archidocs(repo, globalBin, "init");
    for (const file of ["AGENTS.md", "CLAUDE.md"]) {
      const text = await read(repo, file);
      expect(text.startsWith(own), file).toBe(true);
      expect(text.match(/## Architecture model/g), file).toHaveLength(2);
      expect(text, file).toContain("`npx archidocs guide --skill authoring`");
      expect(text, file).not.toContain("`archidocs guide --skill");
    }
  });

  it("upgrades an old single-skill install in place", async () => {
    const repo = await emptyRepo();
    await writeFile(join(repo, "AGENTS.md"), "# My repo\n\n## Architecture model\n\nThis repo's architecture is declared in the Archidocs Workspace in `archidocs/`.\nTo edit it, use the `archidocs-authoring` skill: call the `get_authoring_guide` MCP tool, or run `archidocs guide` without MCP.\n\n## Later\n\nKept.\n");
    for (const dir of skillDirs) {
      await mkdir(join(repo, dir, "archidocs-authoring"), { recursive: true });
      await writeFile(join(repo, dir, "archidocs-authoring/SKILL.md"), "---\nname: archidocs-authoring\ndescription: old\n---\n\nuse `get_authoring_guide`\n");
    }
    await archidocs(repo, globalBin, "init");
    for (const path of stubPaths(skillDirs)) expect(await read(repo, path), path).not.toContain("get_authoring_guide");
    const agents = await read(repo, "AGENTS.md");
    expect(agents).not.toContain("get_authoring_guide");
    expect(agents.match(/## Architecture model/g)).toHaveLength(1);
    for (const id of skillIds) expect(agents).toContain(`get_guide("${id}")`);
    expect(agents).toMatch(/^# My repo\n\n## Architecture model\n[\s\S]*\n## Later\n\nKept\.\n$/);
  });
});

describe("archidocs init registers the MCP server", () => {
  const entry = (command: string, ...args: string[]) => ({ type: "stdio", command, args: [...args, "mcp", "--workspace", "archidocs"] });
  const json = async (repo: string, path: string) => JSON.parse(await read(repo, path)) as Record<string, Record<string, unknown>>;

  it("writes .mcp.json with the command for this repo, and prints the matching --check line", async () => {
    const repo = await emptyRepo();
    const { stdout } = await archidocs(repo, viaNpx, "init");
    expect(await json(repo, ".mcp.json")).toEqual({ mcpServers: { archidocs: entry("npx", "-y", `archidocs@${version}`) } });
    expect(stdout).toContain("Wrote .mcp.json\n");
    expect(stdout).toContain(`  npx -y archidocs@${version} mcp --workspace archidocs --check\n`);
    expect(stdout).not.toContain("Register the Archidocs MCP server");
    expect(existsSync(join(repo, ".cursor"))).toBe(false);
    expect(existsSync(join(repo, ".vscode"))).toBe(false);
  });

  it("replaces only its own entry, keeps other servers, and updates Cursor's and VS Code's files only when they exist", async () => {
    const repo = await emptyRepo();
    await writeFile(join(repo, "package.json"), JSON.stringify({ dependencies: { archidocs: "^1.3.0" } }));
    const other = { command: "other-server", args: [] };
    await writeFile(join(repo, ".mcp.json"), JSON.stringify({ mcpServers: { other, archidocs: { command: "archidocs", args: ["mcp", "--workspace", "archidocs"] } } }));
    await mkdir(join(repo, ".cursor"));
    await writeFile(join(repo, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { other } }));
    await mkdir(join(repo, ".vscode"));
    await writeFile(join(repo, ".vscode/mcp.json"), JSON.stringify({ servers: { other }, inputs: [] }));

    const { stdout } = await archidocs(repo, globalBin, "init");
    expect(await json(repo, ".mcp.json")).toEqual({ mcpServers: { other, archidocs: entry("npx", "archidocs") } });
    expect(await json(repo, ".cursor/mcp.json")).toEqual({ mcpServers: { other, archidocs: entry("npx", "archidocs") } });
    expect(await json(repo, ".vscode/mcp.json")).toEqual({ servers: { other, archidocs: entry("npx", "archidocs") }, inputs: [] });
    for (const file of [".mcp.json", ".cursor/mcp.json", ".vscode/mcp.json"]) expect(stdout).toContain(`Updated ${file}\n`);
    expect(await read(repo, ".mcp.json")).toMatch(/^{\n {2}"mcpServers": {\n/);

    const again = await archidocs(repo, globalBin, "init");
    expect(again.stdout).not.toMatch(/(Wrote|Updated) .*mcp\.json/);
  });

  it("leaves a config it can't parse as JSON alone and prints the entry to add by hand", async () => {
    const repo = await emptyRepo();
    await mkdir(join(repo, ".vscode"));
    const jsonc = '{\n  // my servers\n  "servers": {}\n}\n';
    await writeFile(join(repo, ".vscode/mcp.json"), jsonc);
    const { stdout } = await archidocs(repo, globalBin, "init");
    expect(await read(repo, ".vscode/mcp.json")).toBe(jsonc);
    expect(stdout).toContain("Could not read .vscode/mcp.json as JSON; add this to its \"servers\" by hand:");
    expect(stdout).toContain('"archidocs": {');
    expect(await json(repo, ".mcp.json")).toEqual({ mcpServers: { archidocs: entry("archidocs") } });
  });

  it("--skill writes the config only when --workspace names the checkout", async () => {
    const without = await emptyRepo();
    const { stdout } = await archidocs(without, globalBin, "init", "--skill");
    expect(existsSync(join(without, ".mcp.json"))).toBe(false);
    expect(stdout).toContain("archidocs mcp --workspace <path-to-workspace-checkout>");

    const withPath = await emptyRepo();
    const named = await archidocs(withPath, globalBin, "init", "--skill", "--workspace", "../architecture/archidocs");
    expect(await json(withPath, ".mcp.json")).toEqual({ mcpServers: { archidocs: { type: "stdio", command: "archidocs", args: ["mcp", "--workspace", "../architecture/archidocs"] } } });
    expect(named.stdout).toContain("  archidocs mcp --workspace ../architecture/archidocs --check\n");
  });
});

describe("archidocs init --example", () => {
  it.each(EXAMPLES)("scaffolds %s into an empty repo and checks clean", async (name) => {
    const repo = await emptyRepo();
    const init = await archidocs(repo, globalBin, "init", "--example", name);
    expect(init.code).toBe(0);
    expect(existsSync(join(repo, "archidocs/workspace.yaml"))).toBe(true);
    expect(existsSync(join(repo, ".claude/skills/archidocs-authoring/SKILL.md"))).toBe(true);
    expect(existsSync(join(repo, "archidocs/history"))).toBe(false);
    const check = await archidocs(repo, "check");
    expect(check.code).toBe(0);
    expect(check.stdout).toContain("0 errors");
  });

  it("fails on an unknown name, listing the valid ones, and writes nothing", async () => {
    const repo = await emptyRepo();
    const { code, stderr } = await archidocs(repo, "init", "--example", "nope");
    expect(code).not.toBe(0);
    expect(stderr).toContain(EXAMPLES.join(", "));
    expect(existsSync(join(repo, "archidocs"))).toBe(false);
    expect(existsSync(join(repo, ".claude"))).toBe(false);
  });

  it("refuses a repo that already has a Workspace and leaves it untouched", async () => {
    const repo = await emptyRepo();
    await mkdir(join(repo, "archidocs"));
    await writeFile(join(repo, "archidocs/workspace.yaml"), "teams: {}\n");
    const { code, stderr } = await archidocs(repo, "init", "--example", "quick-start");
    expect(code).not.toBe(0);
    expect(stderr).toContain("already holds a Workspace");
    expect(await read(repo, "archidocs/workspace.yaml")).toBe("teams: {}\n");
    expect(existsSync(join(repo, "archidocs/shop"))).toBe(false);
    expect(existsSync(join(repo, ".claude"))).toBe(false);
  });

  it("refuses a folder that holds a Project but no workspace.yaml", async () => {
    const repo = await emptyRepo();
    await mkdir(join(repo, "archidocs/mine"), { recursive: true });
    await writeFile(join(repo, "archidocs/mine/project.yaml"), "team: x\n");
    const { code } = await archidocs(repo, "init", "--example", "quick-start");
    expect(code).not.toBe(0);
    expect(existsSync(join(repo, "archidocs/workspace.yaml"))).toBe(false);
  });

  it("refuses a non-empty archidocs/ with no Workspace or Project and writes nothing", async () => {
    const repo = await emptyRepo();
    await mkdir(join(repo, "archidocs/shop"), { recursive: true });
    await writeFile(join(repo, "archidocs/shop/model.yaml"), "elements: {}\n");
    const { code } = await archidocs(repo, "init", "--example", "quick-start");
    expect(code).not.toBe(0);
    expect(await read(repo, "archidocs/shop/model.yaml")).toBe("elements: {}\n");
    expect(existsSync(join(repo, "archidocs/workspace.yaml"))).toBe(false);
    expect(existsSync(join(repo, ".claude"))).toBe(false);
  });

  it("is a usage error with --skill", async () => {
    const repo = await emptyRepo();
    const { code, stderr } = await archidocs(repo, "init", "--skill", "--example", "quick-start");
    expect(code).not.toBe(0);
    expect(stderr).toContain("--example");
  });
});

describe("archidocs init --project", () => {
  it("writes the Project file instead of a workspace.yaml, registers the MCP server and the skill, and checks clean", async () => {
    const repo = await emptyRepo();
    const { code, stdout } = await archidocs(repo, globalBin, "init", "--project", "payments");
    expect(code).toBe(0);

    expect(existsSync(join(repo, "archidocs/workspace.yaml"))).toBe(false);
    expect(await read(repo, "archidocs/payments/project.yaml")).toContain("id: payments\nname: payments\nowner: payments-team\n");
    expect(stdout).toContain("Wrote archidocs/payments/project.yaml");
    expect(JSON.parse(await read(repo, ".mcp.json")).mcpServers.archidocs.args).toEqual(["mcp", "--workspace", "archidocs"]);
    for (const dir of skillDirs) expect(existsSync(join(repo, `${dir}/archidocs-authoring/SKILL.md`))).toBe(true);
    expect(await read(repo, "AGENTS.md")).toContain("`archidocs/`");

    const check = await archidocs(repo, "check");
    expect(check.code).toBe(0);
    expect(check.stdout).toContain("Skipped, because they need the rest of the Workspace");
  });

  it("is safe to re-run and leaves an edited Project file alone", async () => {
    const repo = await emptyRepo();
    await archidocs(repo, globalBin, "init", "--project", "payments");
    await writeFile(join(repo, "archidocs/payments/project.yaml"), "id: payments\nname: Payments\nowner: core\n");
    expect((await archidocs(repo, globalBin, "init", "--project", "payments")).code).toBe(0);
    expect(await read(repo, "archidocs/payments/project.yaml")).toBe("id: payments\nname: Payments\nowner: core\n");
  });

  it("refuses an id that is not a slug, and --skill or --example with it", async () => {
    const repo = await emptyRepo();
    expect((await archidocs(repo, globalBin, "init", "--project", "Not A Slug")).code).toBe(2);
    expect((await archidocs(repo, globalBin, "init", "--project", "a", "--skill")).code).toBe(2);
    expect((await archidocs(repo, globalBin, "init", "--project", "a", "--example", "quick-start")).code).toBe(2);
  });
});
