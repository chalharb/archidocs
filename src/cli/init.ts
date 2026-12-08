import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Id } from "../schema/workspace.ts";
import { findWorkspaceRoot, nodeFileSystem, type FileSystem } from "../core/index.ts";
import { AGENT_PATH, agentFile, SKILL_NAME, skills, skillStub } from "../guide/index.ts";

/** Where coding agents look for skills; the stub goes into each. */
export const SKILL_DIRS = [".agents/skills", ".claude/skills", ".github/skills"] as const;

const starterProject = (id: string) => `# The owner is a Team defined in the Workspace repository's workspace.yaml.
id: ${id}
name: ${id}
owner: ${id}-team
`;

const STARTER_WORKSPACE = `# The Archidocs Workspace root: Teams and Environments are defined here only.
# Each Project is a folder below this one holding a project.yaml.
teams: {}
environments: {}
`;

/** The local history cache, kept out of git. */
const CACHE_IGNORE = ".archidocs/";

/** The examples that ship in the package, by folder name under `examples/`. */
export const EXAMPLES = ["quick-start", "big-bank", "kitchen-sink"] as const;

const EXAMPLES_DIR = fileURLToPath(new URL("../../examples/", import.meta.url));

/** Every file under `dir`, as paths relative to it. */
async function filesUnder(fs: FileSystem, dir: string, prefix = ""): Promise<string[]> {
  const entries = await fs.readDir(join(dir, prefix));
  const nested = await Promise.all(entries.map(async (e) => (e.isDirectory ? filesUnder(fs, dir, join(prefix, e.name)) : [join(prefix, e.name)])));
  return nested.flat();
}

export interface InitOptions {
  /** `--project`: set up a Project repository: write this Project's `project.yaml` instead of a `workspace.yaml`. */
  project?: string;
  /** `--example`: scaffold this shipped example into the new Workspace. */
  example?: string;
  /** The repo being set up: its git top level, or the current folder outside git. */
  repoRoot: string;
  cwd: string;
  /** `init --skill`: a code repo, so install only the stub and pointer. */
  skillOnly: boolean;
  /** `--no-claude-skills`: leave `.claude/skills/` alone, for teams that use the Claude Code plugin. */
  noClaudeSkills?: boolean;
  /** For `--skill`: the Workspace checkout to print in the MCP command. */
  workspace?: string;
  /** The environment init ran in, to tell a package runner from a global bin. */
  env: Record<string, string | undefined>;
  /** The archidocs version running init, pinned in the on-demand command. */
  version: string;
}

/**
 * The command that runs archidocs in this repo, as ADR 0001 decides it: the
 * local copy when `package.json` lists archidocs, a pinned on-demand npx when
 * init itself ran through a package runner, else the global bin.
 */
export async function archidocsCommand(repoRoot: string, env: Record<string, string | undefined>, version: string): Promise<string> {
  if (await listsArchidocs(join(repoRoot, "package.json"))) return "npx archidocs";
  if (env.npm_config_user_agent) return `npx -y archidocs@${version}`;
  return "archidocs";
}

async function listsArchidocs(path: string): Promise<boolean> {
  if (!existsSync(path)) return false;
  try {
    const manifest = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    return ["dependencies", "devDependencies", "optionalDependencies"].some((field) => {
      const deps = manifest[field];
      return typeof deps === "object" && deps !== null && "archidocs" in deps;
    });
  } catch {
    return false;
  }
}

/**
 * `archidocs init` and `init --skill`. Safe to re-run: an existing Workspace
 * and existing pointers are left alone, and the stub is rewritten as is.
 * Returns the lines to print.
 */
export async function init({ project, example, repoRoot, cwd, skillOnly, noClaudeSkills, workspace, env, version }: InitOptions): Promise<string[]> {
  const out: string[] = [];
  const runner = await archidocsCommand(repoRoot, env, version);
  const wrote = (path: string, what: string) => out.push(`${what} ${posix(relative(repoRoot, path))}`);
  const fs = nodeFileSystem();

  const found = (await findWorkspaceRoot(fs, cwd)) ?? undefined;
  const exampleTarget = join(repoRoot, "archidocs");
  if (example !== undefined) {
    if (!(EXAMPLES as readonly string[]).includes(example)) throw new Error(`Unknown example "${example}"; use ${EXAMPLES.join(", ")}.`);
    const blocker = found ?? ((await fs.exists(exampleTarget)) && (await fs.readDir(exampleTarget)).length > 0 ? exampleTarget : undefined);
    if (blocker !== undefined) throw new Error(`${posix(relative(repoRoot, blocker)) || "."} already holds a Workspace or other files; --example never overwrites them. Run it in an empty repo.`);
  }

  if (project !== undefined && !Id.safeParse(project).success) throw new Error(`--project "${project}" must be a lowercase slug (a-z, 0-9 and -).`);

  let workspaceDir: string | undefined;
  if (!skillOnly) {
    workspaceDir = found;
    if (project !== undefined) {
      workspaceDir ??= exampleTarget;
      const file = join(workspaceDir, project, "project.yaml");
      if (!existsSync(file)) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, starterProject(project));
        wrote(file, "Wrote");
      }
    } else if (!workspaceDir) {
      workspaceDir = exampleTarget;
      if (example === undefined) {
        await mkdir(workspaceDir, { recursive: true });
        await writeFile(join(workspaceDir, "workspace.yaml"), STARTER_WORKSPACE);
        wrote(join(workspaceDir, "workspace.yaml"), "Wrote");
      } else {
        const source = join(EXAMPLES_DIR, example, "archidocs");
        try {
          for (const file of await filesUnder(fs, source)) await fs.writeFile(join(workspaceDir, file), await fs.readFile(join(source, file)));
        } catch (error) {
          throw new Error(`Copying the ${example} example failed partway (${(error as Error).message}); remove ${posix(relative(repoRoot, workspaceDir))}/ and re-run.`, { cause: error });
        }
        out.push(`Copied the ${example} example into ${posix(relative(repoRoot, workspaceDir))}`);
      }
    }
    if (await appendOnce(join(repoRoot, ".gitignore"), CACHE_IGNORE, (text) => text.split(/\r?\n/).includes(CACHE_IGNORE), { create: true })) {
      wrote(join(repoRoot, ".gitignore"), "Updated");
    }
  }

  for (const dir of SKILL_DIRS) {
    if (noClaudeSkills && dir === ".claude/skills") continue;
    for (const skill of skills) {
      const stub = skillStub(skill.id, runner);
      const path = join(repoRoot, dir, skill.name, "SKILL.md");
      const before = existsSync(path) ? await readFile(path, "utf8") : undefined;
      if (before === stub) continue;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, stub);
      wrote(path, before === undefined ? "Wrote" : "Updated");
    }
  }

  const agentPath = join(repoRoot, AGENT_PATH);
  const agent = agentFile(runner);
  const agentBefore = existsSync(agentPath) ? await readFile(agentPath, "utf8") : undefined;
  if (agentBefore !== agent) {
    await mkdir(dirname(agentPath), { recursive: true });
    await writeFile(agentPath, agent);
    wrote(agentPath, agentBefore === undefined ? "Wrote" : "Updated");
  }

  const where = workspaceDir === undefined ? undefined : posix(relative(repoRoot, workspaceDir)) || ".";
  const pointer = [
    POINTER_HEADING,
    "",
    where === undefined
      ? "This code's architecture is declared in an Archidocs Workspace kept in another repo."
      : `This repo's architecture is declared in the Archidocs Workspace in \`${where}/\`.`,
    "Run `/archidocs` once to keep a session on this Model: it picks the right skill for each request. In Copilot, choose the Archidocs agent in the Agent dropdown.",
    "",
    ...skills.map((skill) => `- \`${skill.name}\`: ${skill.description.split(". ")[0]}. Call \`get_guide("${skill.id}")\`, or run \`${runner} guide --skill ${skill.id}\` without MCP.`),
    "",
  ].join("\n");
  if (await writePointer(join(repoRoot, "AGENTS.md"), pointer, { create: true })) wrote(join(repoRoot, "AGENTS.md"), "Updated");
  if (await writePointer(join(repoRoot, "CLAUDE.md"), pointer, { create: false })) wrote(join(repoRoot, "CLAUDE.md"), "Updated");

  const checkoutNote = workspaceDir === undefined ? ["Point --workspace at a local checkout of the Workspace repo, relative to where the coding agent starts the server."] : [];
  const mcpPath = workspace ?? where;
  if (mcpPath === undefined) {
    out.push("", "Register the Archidocs MCP server with your coding agent, started from the repo root:", "", `  ${runner} mcp --workspace <path-to-workspace-checkout>`, "", ...checkoutNote);
    return out;
  }

  const [command, ...runnerArgs] = runner.split(" ");
  const entry: McpEntry = { type: "stdio", command: command!, args: [...runnerArgs, "mcp", "--workspace", mcpPath] };
  const manual: string[] = [];
  for (const config of MCP_CONFIGS) {
    const path = join(repoRoot, config.path);
    const result = await registerServer(path, config.key, entry, { create: config.create });
    if (result === "wrote" || result === "updated") wrote(path, result === "wrote" ? "Wrote" : "Updated");
    if (result === "unreadable") {
      const snippet = JSON.stringify({ [SERVER_NAME]: entry }, null, 2).split("\n").slice(1, -1);
      manual.push("", `Could not read ${config.path} as JSON; add this to its "${config.key}" by hand:`, "", ...snippet);
    }
  }
  out.push(...manual, "", "Check the server your coding agent will start:", "", `  ${runner} mcp --workspace ${mcpPath} --check`, "", ...checkoutNote);
  return out;
}

/** The name the server is registered under in every config. */
const SERVER_NAME = "archidocs";

interface McpEntry {
  type: "stdio";
  command: string;
  args: string[];
}

/**
 * The project MCP configs init writes the server into, as ADR 0002 decides:
 * the repo-root `.mcp.json` (Claude Code, VS Code, Copilot) always, and
 * Cursor's and VS Code's own files only when the repo already has them.
 */
const MCP_CONFIGS = [
  { path: ".mcp.json", key: "mcpServers", create: true },
  { path: ".cursor/mcp.json", key: "mcpServers", create: false },
  { path: ".vscode/mcp.json", key: "servers", create: false },
] as const;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Adds or replaces the archidocs entry under `key` in an MCP config, keeping
 * every other server and field, and rewrites the file as 2-space JSON. A file
 * that isn't plain JSON (comments, say) is left alone.
 */
async function registerServer(path: string, key: string, entry: McpEntry, { create }: { create: boolean }): Promise<"wrote" | "updated" | "unchanged" | "skipped" | "unreadable"> {
  if (!existsSync(path)) {
    if (!create) return "skipped";
    await writeFile(path, `${JSON.stringify({ [key]: { [SERVER_NAME]: entry } }, null, 2)}\n`);
    return "wrote";
  }
  let config: unknown;
  try {
    config = JSON.parse(await readFile(path, "utf8"));
  } catch {
    return "unreadable";
  }
  if (!isObject(config)) return "unreadable";
  const servers = config[key] ?? {};
  if (!isObject(servers)) return "unreadable";
  if (JSON.stringify(servers[SERVER_NAME]) === JSON.stringify(entry)) return "unchanged";
  config[key] = { ...servers, [SERVER_NAME]: entry };
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
  return "updated";
}

const POINTER_HEADING = "## Architecture model";

/**
 * Writes the pointer into AGENTS.md or CLAUDE.md: replaces init's own
 * section (a `## Architecture model` heading whose section names the skill,
 * up to the next `## ` heading) in place, so a re-run follows a change of
 * setup. Otherwise appends it, after any user section of the same name,
 * unless the file names the skill elsewhere. Returns whether the file changed.
 */
async function writePointer(path: string, pointer: string, { create }: { create: boolean }): Promise<boolean> {
  const text = existsSync(path) ? await readFile(path, "utf8") : undefined;
  const lines = text?.split("\n") ?? [];
  const sectionEnd = (start: number) => {
    const next = lines.findIndex((line, i) => i > start && line.startsWith("## "));
    return next === -1 ? lines.length : next;
  };
  const start = lines.findIndex((line, i) => line === POINTER_HEADING && lines.slice(i, sectionEnd(i)).join("\n").includes(SKILL_NAME));
  if (text === undefined || start === -1) return appendOnce(path, pointer, (t) => t.includes(SKILL_NAME), { create });
  const next = sectionEnd(start);
  const before = lines.slice(0, start).join("\n");
  const after = next === lines.length ? "" : "\n" + lines.slice(next).join("\n");
  const updated = (start === 0 ? "" : before + "\n") + pointer + after;
  if (updated === text) return false;
  await writeFile(path, updated);
  return true;
}

/**
 * Appends `block` to the file unless `present` already finds it there,
 * separating it from what is there by a blank line (one newline for a line
 * list such as `.gitignore`). Returns whether the file changed.
 */
async function appendOnce(path: string, block: string, present: (text: string) => boolean, { create }: { create: boolean }): Promise<boolean> {
  const exists = existsSync(path);
  if (!exists && !create) return false;
  const text = exists ? await readFile(path, "utf8") : "";
  if (present(text)) return false;
  const lineList = !block.includes("\n");
  const body = lineList ? `${block}\n` : block;
  const separator = text === "" ? "" : text.endsWith("\n") ? (lineList ? "" : "\n") : lineList ? "\n" : "\n\n";
  await writeFile(path, text + separator + body);
  return true;
}

const posix = (path: string) => path.split(sep).join("/");
