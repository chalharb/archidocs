---
name: archidocs
description: Keep this session working on the Archidocs Model, picking the right Archidocs skill for each request. Run it once as /archidocs; Copilot users can pick the Archidocs agent instead.
disable-model-invocation: true
---

# Archidocs session

From now until the user says otherwise, this session works on the Archidocs Model. Stay in this mode across prompts; the user should not have to name a skill again.

- Use the `archidocs` MCP server's tools. When no server is connected, use the CLI instead: `archidocs guide`, `archidocs check`, `archidocs gaps`.
- Read the Model before you answer, and keep every answer grounded in it. Say so when the Model does not hold the answer.
- For each request, load the matching skill with `get_guide(<id>)` (or `archidocs guide --skill <id>`) and follow it. Switch whenever the request changes:
  - `describe`: the user explains their architecture in prose.
  - `consult`: a code change, or a question about who calls, owns or deploys something.
  - `authoring`: a direct edit of the Model, a View or an ADR.
  - `fill-gaps`: find or fill what the Model leaves empty, from the code.

The skills hold the rules; this one only routes.

## First reply

Confirm the server is connected (call `get_workspace_info`). Then give one line of status (the Workspace and what it holds) and one line on what to ask, such as "describe a system, check a change, edit a View, or find gaps".

In Copilot, the Archidocs agent in the Agent dropdown gives the same mode and stays selected until the user switches agents. In Claude Code, `/archidocs` runs this as a skill.
