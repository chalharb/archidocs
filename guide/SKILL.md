---
name: archidocs-authoring
description: Edit the Archidocs architecture Model. Use when bootstrapping a Project from code, adding or changing Services, Relationships, Deployments or Views, or proposing an ADR.
---

# Archidocs authoring

The Model is YAML in a Workspace: `workspace.yaml` defines Teams and Environments, and each Project folder (marked by `project.yaml`) declares its Elements, Relationships, Deployment Targets, Deployments and Saved Views. You need two things: code you can read, and a writable Workspace checkout served by `archidocs mcp --workspace <path>`.

Load the topic for the task before you write: `get_guide("authoring", topic)`, or `archidocs guide <topic>` without MCP.

The CLI commands in this guide, such as `archidocs check`, assume a global install. When there is none, run them the way the repo's AGENTS.md says, such as `npx archidocs check`.

## The Model

- **Elements**: Person, System, Service, Component. Nesting is strict: System › Service › Component; a Service may sit outside any System; Persons are top-level. Every Element has `name`, and optionally `description` (GitHub-flavored Markdown: tables, task lists; no raw HTML or images), `owner`, `tags`, `links`, `metadata` (a free-form `key: value` map for facts the Model has no field for, such as `tier: 1`).
  - Service adds `type` (`app` by default, `web` for a browser-facing app, `mobile` for an iOS or Android app, `datastore`, `cache`, `storage`, `search`, `broker`), `technology`, `external`, `repository`. System adds `external`, `repository`. Component adds `technology`, `repository`. `repository` is the source code URL; use it rather than a `Repository` link.
  - An External System or Service runs outside the organization and has no declared Components.
- **`summary` and `description`**: every kind that has a `description` (Element, Relationship, Team, Environment, Network Connection, Deployment Target, View, Step, Tour) also takes a `summary`. The `summary` is one line of plain text, with no line break, for places that are short on room: a box's text, an edge label, a tooltip, a Step's arrow. The `description` is the full write-up, in Markdown, for the side panel. Without a `summary`, the first paragraph of the `description` stands in, with its Markdown removed. A Step's arrow takes the Step's `summary`, then its `description`, then the event `channel`, then the Relationship's short text. Write the `summary` when the first paragraph is not a good one-liner; an existing short `description` such as "Reads prices from" needs none.
- **Relationships** sit under their consumer and point `to` the provider it depends on. Edges between higher-level Elements are derived, never declared.
- **Ownership**: one Owner Team per Element, defaulting to the Project's `owner`. Set `owner` only when it differs.
- **Deployment Targets** nest to any depth, have a `category` (`location`, `network` or `hosting`) and a `kind`, and are not Elements. A **Deployment** is one Service in one Environment on one Target, and carries the `url` and `endpoints`. URLs live only on Deployments.
- **Ids** are lowercase slugs, unique per Project across Elements and Targets. Within a Project write bare ids; name another Project's Element as `project:id`. Teams and Environments are always bare.

## Edit loop

Every flow runs this loop:

1. **Read** with the read tools: `search_elements` to resolve names, URLs and hosts to `project:id`; `get_element`, `list_teams`, `list_environments`, `list_views`.
2. **Write** through the MCP write tools only: `create_project`, `upsert_element`, `upsert_relationship`, `upsert_target`, `upsert_deployment`, `upsert_team`, `upsert_environment`, `upsert_view`, `propose_adr`, and the `remove_*` tools. Each keeps comments and formatting and returns a unified diff. `dry_run: true` returns the diff and writes nothing.
3. **Refusal**: a write that would add a check error returns `validation_failed` with `issues` (file:line, rule, message); a removal still referenced returns its `references`. Fix the input or ask the user, then write again. The rule ids are explained in the `rules` topic. Resolve a refusal through the tools, so the Model stays valid at every step.
4. **Show** the user the returned diff after each single-change write.
5. **Finish** with `check`, then suggest a branch name, a PR title and a PR body. Leave committing to the user.

Without an MCP server, edit the YAML with your file tools and run `archidocs check` after each edit; the same rules apply.

## Asking the user

Code tells you what runs and what it calls. Ask the user for what code can't tell: the System grouping, External flags, business descriptions, and Owners other than the Project's.
