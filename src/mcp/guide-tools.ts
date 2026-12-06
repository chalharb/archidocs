import { z } from "zod";
import { authoringGuide, guide as skillGuide, skills, topics, type GuideResult, type Skill } from "../guide/index.ts";
import { fail, ok, type ToolOutcome } from "./result.ts";
import { defineTool, type ToolHost } from "./tools.ts";

const catalog: readonly Skill[] = skills;
const topicArg = (of: string) => z.string().min(1).optional().describe(`One topic's reference file${of}`);
const GuideOutput = z.object({ topic: z.string().nullable(), topics: z.array(z.object({ id: z.string(), summary: z.string() })), text: z.string() });

/** A guide as a tool result: the ids of what was served, the skill's topics and the text. */
function guideOutcome(served: GuideResult, extra: (g: Extract<GuideResult, { ok: true }>) => Record<string, unknown>): ToolOutcome {
  if (!served.ok) return fail("not_found", served.message, served.suggestion ? [served.suggestion] : undefined);
  const skillTopics = catalog.find((s) => s.id === served.skill)?.topics?.map(({ id, summary }) => ({ id, summary })) ?? [];
  return ok({ ...extra(served), topic: served.topic, topics: skillTopics, text: served.text }, served.text);
}

/** The agent skills' guides, served from this version of Archidocs. */
export function registerGuideTools(host: ToolHost): void {
  defineTool(
    host,
    "get_guide",
    "static",
    {
      title: "Skill guide",
      description:
        "Load an Archidocs agent skill's full guide, from this version. With no topic: the skill's SKILL.md, and for `authoring` (the Model, the edit loop) its list of topics. With a topic: that flow's reference file; authoring's `rules` is the catalog of every check rule. Load `authoring` before writing.",
      input: z.object({
        skill: z.string().min(1).describe(`The skill: ${skills.map((s) => s.id).join(", ")}`),
        topic: topicArg(`, for a skill that has topics; authoring's are ${topics.map((t) => t.id).join(", ")}`),
      }),
      output: GuideOutput.extend({ skill: z.string() }),
    },
    async ({ skill, topic }) => guideOutcome(await skillGuide(skill, topic), (g) => ({ skill: g.skill })),
  );

  defineTool(
    host,
    "get_authoring_guide",
    "static",
    {
      title: "Authoring guide (deprecated)",
      description:
        "Deprecated in favour of `get_guide`, which serves every skill: this returns the same as `get_guide(\"authoring\", topic)`. With no topic: the archidocs-authoring skill (the Model, the edit loop) and its list of topics. With a topic: that flow's reference file; `rules` is the catalog of every check rule.",
      input: z.object({ topic: topicArg(`: ${topics.map((t) => t.id).join(", ")}`) }),
      output: GuideOutput,
    },
    async ({ topic }) => guideOutcome(await authoringGuide(topic), () => ({})),
  );
}
