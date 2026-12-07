# init writes a Copilot agent for the session mode

Coding agents load a skill per request, so in GitHub Copilot a user had to name the Archidocs skill again on every prompt. Copilot keeps a custom agent selected until the user switches, which makes it the one way to stay on the Model.

**init writes `.github/agents/archidocs.agent.md`.** This narrows ADR 0001's "init writes Workspace files only" a second time, as ADR 0002 did for the MCP config. The file is a Copilot custom agent named `Archidocs`: it can read, search, edit, run commands and use every tool of the MCP server registered as `archidocs` (ADR 0002), and it lists the Archidocs skills. Its body is the instructions of the new `archidocs` skill, which stays on the Model and routes each request to `describe`, `consult`, `authoring` or `fill-gaps`. Both come from one source, `guide/session/SKILL.md`, so they cannot drift.

**It is always written, with `init --skill` too,** because `consult` runs from code repos. `--no-claude-skills` leaves it alone, since it is not a Claude Code file, and there is no flag to skip it: the file is one small, repo-local file that other agents ignore. Like the skill stubs, a re-run rewrites it only when it changed, and it is rewritten as is, so keep local edits out of it.

**The `archidocs` skill is on demand.** Its stub sets `disable-model-invocation: true`, so the agent never loads it by itself and it appears only as the `/archidocs` slash command. Unlike the other stubs it carries its instructions rather than pointing at the served guide, so it works with no server connected. It is the one skill not named `archidocs-<id>`.
