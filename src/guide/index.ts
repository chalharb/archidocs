import { ruleCatalogue } from "../core/catalogue.ts";
import { suggest } from "../core/suggest.ts";
import { GUIDE_FILES } from "./text.ts";

/** The authoring guide's topics, in the order they are listed. `rules` is generated from the rule registry. */
export const topics = [
  { id: "bootstrap", summary: "Declare an existing codebase's Services, Relationships and Deployments in one pass, from an approved inventory." },
  { id: "add-service", summary: "Add one Service with its Components, Relationships and Deployments." },
  { id: "relationships", summary: "Declare a dependency, including async ones through a broker (`via`, `channel`) and cross-Project ones." },
  { id: "deployments", summary: "Add Deployment Targets and Deployments, with their URLs, per Environment." },
  { id: "dynamic-view", summary: "Draft a scenario as Steps over existing Relationships, adding missing ones." },
  { id: "saved-view", summary: "Save a structural, Infrastructure or Networking View with selectors and a Lens." },
  { id: "propose-adr", summary: "Propose an ADR linked to the Elements and Views it affects." },
  { id: "change", summary: "Rename, move or remove, working through refused removals by their references." },
  { id: "rules", summary: "Every `check` rule id: what it means, a failing example and the fix." },
] as const;

export type TopicId = (typeof topics)[number]["id"];

/**
 * Authoring topics that became skills of their own, by the skill that took
 * each over. Asking authoring for one returns a short note naming the skill,
 * so 1.3.x stubs and agents still find it. Drop these at the next major version.
 */
const movedTopics: ReadonlyMap<string, string> = new Map([["fill-gaps", "fill-gaps"]]);

const movedNote = (topic: string, skill: string) =>
  `# ${topic}\n\nThe \`${topic}\` topic moved to the \`archidocs-${skill}\` skill. Load it with \`get_guide("${skill}")\`, or \`archidocs guide --skill ${skill}\` without MCP, and follow it.\n`;

/** A skill's topic: a reference file under its guide folder's `topics/`, or a generated one. */
export interface Topic {
  readonly id: string;
  readonly summary: string;
}

/** One agent skill: the stub `init` installs, and the guide `get_guide` serves. */
export interface Skill {
  readonly id: string;
  /** The stub's frontmatter `name`: `archidocs-<id>`, since `.agents/skills/` has no namespace. */
  readonly name: string;
  /** The stub's frontmatter `description`, which decides when the skill fires. */
  readonly description: string;
  /** The folder under `guide/` that holds its SKILL.md (and `topics/`), with a trailing slash; `""` for authoring. */
  readonly dir: string;
  readonly topics?: readonly Topic[];
  /** The stub asks agents to load it only on demand, never by itself. */
  readonly onDemand?: true;
}

/** Every skill, authoring first. */
export const skills = [
  {
    id: "authoring",
    name: "archidocs-authoring",
    description:
      "Edit the Archidocs architecture Model. Use when bootstrapping a Project from code, adding or changing Services, Relationships, Deployments or Views, or proposing an ADR.",
    dir: "",
    topics,
  },
  {
    id: "consult",
    name: "archidocs-consult",
    description:
      "Check the Archidocs architecture Model before and after changing code. Use when changing a public API, event or schema, adding or removing a dependency on another Service, datastore or broker, renaming or retiring a Service, changing deployment config, or answering who calls, owns or deploys something.",
    dir: "consult/",
  },
  {
    id: "fill-gaps",
    name: "archidocs-fill-gaps",
    description:
      "Find and fill what the Archidocs Model leaves empty, by interviewing the user with values proposed from evidence in the code. Use when asked what's missing or undocumented in the architecture, to audit or complete the Model, or to prepare a Team's documentation backlog.",
    dir: "fill-gaps/",
  },
  {
    id: "describe",
    name: "archidocs-describe",
    description:
      "Build the Archidocs Model from the user's own explanation of their architecture, iteratively, with no code needed. Use when the user describes how their systems fit together in prose, wants to talk through or sketch an architecture, or is documenting something whose code isn't available.",
    dir: "describe/",
  },
  {
    id: "session",
    name: "archidocs",
    description:
      "Keep this session working on the Archidocs Model, picking the right Archidocs skill for each request. Run it once as /archidocs; Copilot users can pick the Archidocs agent instead.",
    dir: "session/",
    onDemand: true,
  },
] as const satisfies readonly Skill[];

export type SkillId = (typeof skills)[number]["id"];

/** The authoring skill's name, as its stub and the full SKILL.md both declare it. */
export const SKILL_NAME = skills[0].name;

export type GuideResult =
  | { ok: true; skill: string; topic: string | null; text: string }
  | { ok: false; message: string; suggestion?: string };

/**
 * A skill's guide as `get_guide` and `archidocs guide --skill` serve it: with
 * no topic, its SKILL.md, followed by its list of topics if it has any; with
 * one, that topic's reference file. An unknown skill names the closest one.
 */
export async function guide(skill: string, topic?: string): Promise<GuideResult> {
  const found = skills.find((s) => s.id === skill);
  if (!found) {
    const ids = skills.map((s) => s.id);
    const suggestion = suggest(skill, ids);
    return { ok: false, message: `Unknown skill "${skill}"${suggestion ? `; did you mean "${suggestion}"?` : ""} Skills: ${ids.join(", ")}.`, ...(suggestion ? { suggestion } : {}) };
  }
  return skillGuide(found, topic);
}

/** One skill's guide, for `guide` once the skill is found. */
export async function skillGuide(skill: Skill, topic?: string): Promise<GuideResult> {
  const own = skill.topics ?? [];
  if (topic === undefined) {
    const text = GUIDE_FILES[`${skill.dir}SKILL.md`]!.trimEnd();
    const list = own.length ? ["", "", "## Topics", "", ...own.map((t) => `- \`${t.id}\`: ${t.summary}`)].join("\n") : "";
    return { ok: true, skill: skill.id, topic: null, text: `${text}${list}\n` };
  }
  if (!own.length) return { ok: false, message: `The skill "${skill.id}" has no topics; load it with no topic.` };
  const found = own.find((t) => t.id === topic);
  const movedTo = skill.id === "authoring" ? movedTopics.get(topic) : undefined;
  if (!found && movedTo) return { ok: true, skill: skill.id, topic, text: movedNote(topic, movedTo) };
  if (!found) {
    const suggestion = suggest(topic, own.map((t) => t.id));
    return { ok: false, message: `Unknown topic "${topic}"${suggestion ? `; did you mean "${suggestion}"?` : ""} Topics: ${own.map((t) => t.id).join(", ")}.`, ...(suggestion ? { suggestion } : {}) };
  }
  if (skill.id === "authoring" && found.id === "rules") return { ok: true, skill: skill.id, topic: found.id, text: ruleCatalogue() };
  return { ok: true, skill: skill.id, topic: found.id, text: GUIDE_FILES[`${skill.dir}topics/${found.id}.md`]! };
}

/** The authoring guide, as `get_authoring_guide` and `archidocs guide` without `--skill` serve it. */
export const authoringGuide = (topic?: string): Promise<GuideResult> => guide("authoring", topic);

const titleOf = (id: string) => `Archidocs ${id.replaceAll("-", " ")}`;

/** The session skill's instructions, without frontmatter: the one source for its stub and the Copilot agent. */
function modeBody(runner: string): string {
  const body = GUIDE_FILES["session/SKILL.md"]!.replace(/^---\n[\s\S]*?\n---\n\n# .*\n\n/, "").trimEnd();
  return `${body}${runner === "archidocs" ? "" : `\n\nIn this repo, run every \`archidocs\` command as \`${runner}\`.`}\n`;
}

/** Where `init` writes the Copilot custom agent for the session mode. */
export const AGENT_PATH = ".github/agents/archidocs.agent.md";

/**
 * The Copilot custom agent `init` writes: the same instructions as the
 * `archidocs` skill, so picking it in the Agent dropdown keeps the session on
 * the Model. Values are JSON, which is valid YAML.
 */
export function agentFile(runner: string): string {
  const session = skills.find((s) => s.id === "session")!;
  const names = skills.filter((s) => s.id !== "session").map((s) => s.name);
  return `---
name: Archidocs
description: ${JSON.stringify(session.description)}
tools: ${JSON.stringify(["read", "search", "edit", "execute", "todo", "archidocs/*"]).replaceAll('"', "'").replaceAll(",", ", ")}
skills: ${JSON.stringify(names)}
---

${modeBody(runner)}`;
}

/**
 * The thin SKILL.md that `archidocs init` installs in a repo for one skill,
 * naming the command that runs archidocs there (`runner`, such as `npx
 * archidocs`). It only points at the served guide, so it never goes stale, and
 * uses only the portable frontmatter fields.
 */
export function skillStub(id: SkillId, runner: string): string {
  const skill: Skill = skills.find((s) => s.id === id)!;
  const cli = (args: string) => `\`${runner} guide ${args}\``;
  const load =
    skill.id === "session"
      ? modeBody(runner).trimEnd()
      : skill.id === "authoring"
      ? `Before editing the Model, load the full guide: call \`get_guide("authoring")\` on the Archidocs MCP server, or run ${cli("--skill authoring")} when no Archidocs MCP server is connected. It lists the topics; load the one for the task with \`get_guide("authoring", topic)\` or ${cli("<topic> --skill authoring")}, and follow it.`
      : `Before you start, load the full guide: call \`get_guide("${skill.id}")\` on the Archidocs MCP server, or run ${cli(`--skill ${skill.id}`)} when no Archidocs MCP server is connected, and follow it.`;
  return `---
name: ${skill.name}
description: ${skill.description}${"onDemand" in skill ? "\ndisable-model-invocation: true" : ""}
---

# ${titleOf(skill.id)}

${load}${runner === "archidocs" || skill.id === "session" ? "" : ` In this repo, run every \`archidocs\` command as \`${runner}\`.`}
`;
}
