# Review decisions

Calls already made in review, and known open items. Reviewers skip what is listed here.

## Feature #414 (arrows)

- On 2026-12-09, a `via` on a Bidirectional Relationship was accepted as reported under the existing `via-on-sync` rule (its own message and fix hint), not a new rule; the spec says "reported the way `via-on-sync` is".
- On 2026-12-09, one combined golden for call, event and bidirectional was waived; `events-dotted.svg` and `bidirectional.svg` cover them.
- On 2026-12-09, the repo had no Prettier; formatting findings must name the exact line.
- Open, awaiting the maintainer (2026-12-09): whether an async Relationship with no `via` (a webhook) is drawn as a call or as an event. As of `chalharb/archidocs@132d97d` it is drawn as a call.

## Networking and Infrastructure views (#396)

Decided on 2026-12-09 in review of PR #409, as of `chalharb/archidocs@56d8c87`; the PR body and its review comments hold the reasoning.

- A Network Connection is undirected. The Networking View draws one per pair of networks, with the kinds and descriptions of every declaration merged. Each declaration contributes its short text (its `summary`, else the first paragraph of its `description`, as in ADR 0018), so the label is the merged short texts, not the long write-ups (#541).
- A Deployment on a Hosting Target inside a Network Target counts as attached to that network.
- Each Environment's view draws the Targets its Deployments use, plus the Targets no Deployment uses.
- The view switch replaced the location bar's per-Environment links.
- `check` keeps a dedicated hint for the retired `level: deployment` and suppresses that View's other errors (the `level !== "deployment"` condition in `src/core/load.ts`).
- #396 shipped as a minor release (1.7.0), the maintainer's decision, though it breaks Workspaces that use `level: deployment`.

## Presentation mode (#478)

- On 2026-12-16, Focus (#485) was left off while a Compare is shown, though the spec names only a Lens: Compare already draws unchanged boxes in the dimmed look, so a connected unchanged box could not be told from a dimmed one.
- On 2026-12-16, with #487: Escape turns off a Ring or Draw that its button turned on before anything else, and the wheel still moves the canvas while drawing.

## The Assistant (#512)

- On 2026-12-16, the guide "Add the Assistant" kept its table of options, though a guide holds no field lists: reference pages are generated, so the table had no other home.
- On 2026-12-16, `archidocs dev` refusing a foreign `Origin`, and turning the Assistant off with `--host` beyond loopback, were accepted though the spec does not name them: each answer costs the user money.
- On 2026-12-17, `maxOutputTokens` went from the spec's 1,000 to 8,000: reasoning counts toward it, so a reasoning model could use it all before it answered. An AI gateway's budget bounds spend over time, not one answer, so the cap stays.

## Component card colour (#530)

- On 2026-12-17, a broker Component's stripes were left below 3:1 on its foot band (2.3:1 in dark): the technology text sits over them, so darker stripes would hide it, and the kind word and icon already name the broker.

## Summary (#535)

- On 2026-12-18, a resolved Step's `description` stayed the arrow's label (the Step's short text, else its Relationship's), not renamed: `get_view` already returns it under that name, so renaming it would break MCP callers. `fullDescription` holds the Step's own Markdown `description`.
- On 2026-12-18, a Network Connection edge in `get_view` carries only the merged short text in `connection.description`, not each side's `summary` and `description`: one edge can merge several declarations.
- On 2026-12-18, a Structural View shows no text under its title, so #542's "text under a View's title" applies to Dynamic Views only.
