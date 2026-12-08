# Coding standards

What reviewers check beyond lint and typecheck. Each rule says why in one line. A rule that names a helper or a file names one that exists; if it moves, fix the rule. Contested calls get an [ADR](docs/adr/); the site's prose has its own [style rules](website/README.md#style-rules).

## Naming and language

- **Use the [GLOSSARY.md](GLOSSARY.md) term, not one it lists under _Avoid_.** This holds for identifiers, comments, test names, CLI text and error messages. One word per concept keeps the code, the docs and the MCP tools searchable together.
- **Say "Element", "Service" or "Workspace" only for what the glossary defines.** A diagram node is a node, a C4 container is not a Service. Mixed senses make a message read as a claim about the Model.
- **A term the glossary lacks is a gap, not licence.** Add it with `/domain-modeling` in the same change, or use a listed term.
- **Capitalise a glossary term in prose and in user-visible text** (Workspace, Project, Model). That is how readers tell the domain word from the ordinary one.

## Structure

- **Reuse the helper that exists before writing one.** Search `src/` first. `nodeFileSystem().writeFile` already writes a file atomically and creates folders, so don't write a temp-and-rename again. Duplicated lookups drift apart.
- **Keep the layers: `src/core` reads and derives, `src/writer` edits YAML, `src/cli` and `src/mcp` are thin front ends over them.** A rule or a lookup written in a front end is missing from the other one.
- **`src/revisions/` imports nothing from `node:`; the viewer bundles it.** Node-only code goes in `src/history/`. Lint catches the import, review catches the file put in the wrong place.
- **Every path in code is joined with `node:path`; every path shown to a user or stored in a Bundle is repo-relative with `/`.** Output must read the same on every OS, and the viewer has no `node:path`. See `toRepoPath` in `src/core/load.ts`.
- **A new function goes where its callers look first, not in a new file.** Add a file only for a new concept. A change to one rule shouldn't touch five modules.
- **A known limit gets a `shortcut: <the limit>, <when to upgrade>` comment** (see `src/writer/index.ts`). Without it the limit is a surprise in six months.
- **Change the schema in `src/schema/` and run `pnpm schemas`, or change `guide/` and run `pnpm guide`, in the same commit.** The generated files are committed, and a stale one ships a wrong schema or guide.

## Errors and boundaries

- **Parse anything read from a user file, git or the network through the zod schemas in `src/schema/`.** Don't poke at `unknown` by hand with `typeof` and `as`. One schema is the only definition of "valid".
- **A bad file is an issue with `file:line`, not a throw, when Load can keep going.** Users fix a Workspace from a list, not one crash at a time. Throw only for things the user can't fix by editing a file.
- **Treat git output as untrusted text.** Pass refs and paths as separate `git()` arguments from `src/git.ts` (never a joined shell string), and handle "not a repository" and "no commits" as ordinary states (`history_unavailable`).
- **Check a ref, id or path from a caller (CLI argument, MCP input) before using it.** Resolve it against the Model, and on a miss return `not_found` with `suggestions`.
- **A write checks first and changes nothing when it fails.** Return `validation_failed` and leave the files as they were. A half-applied edit corrupts a Workspace people review in git.
- **MCP failures carry one of the `ERROR_CODES` in `src/mcp/errors.ts`.** Add a code there, with its meaning and action, before returning a new kind of failure. The docs page for the codes is generated from that table.
- **`catch` handles one named failure, or rethrows with `{ cause }`.** An empty or catch-all handler hides the next bug. `gitHead` shows the narrow form: "no git" is a value, everything else still throws.

## Tests

- **Drive public behaviour: the CLI through `archidocs()` in `test/support/cli.ts`, MCP through `test/support/mcp.ts`, the Model through `load`.** A test of an internal function breaks on a refactor and passes on a regression. Spawn the binary only in `binary.test.ts` and `mcp.test.ts`.
- **A bug fix starts with a test that fails on the old code.** Otherwise the PR doesn't show the bug was real, or that it's gone.
- **Build Workspaces with the helpers in `test/support/`; assert on `bundle` and `issues`, not on how Load got there.** Fixtures written inline drift apart.
- **Don't `vi.mock` our own modules.** Pass a `FileSystem` or a temp folder; `vi.mock` stays for `node:` built-ins and third-party packages. A mock of our own code tests the mock.
- **A test must not depend on the clock, the time zone or the machine's folder layout.** `pnpm test` runs in `Pacific/Auckland` to expose this.
- **Name a test for the behaviour in the Model's words**, such as "is byte-identical when the same Workspace is built twice", not for the function.

## Docs and user-visible output

- **A comment sits on the thing it describes and says why, not what.** Cut one that restates the code, narrates the change ("now uses…") or points at an issue. `/** … */` goes on exported things and states the contract in a sentence.
- **A change to user-visible output (filenames, CLI text, error text, MCP fields) updates `e2e/`, `website/` and `guide/` in the same PR.** Grep for the old text. A stale doc is a bug the build doesn't see.
- **Error messages say what happened, which file or id, and what to do next.** "`x.yaml:12` has no owner; add `owner:` to the Project" beats "Invalid element".
- **Write prose (docs, messages, PR text) plainly: short sentences, no filler, no "simply" or "seamlessly".** Run `/unslop` on it. The site's tests enforce part of this; the rest is review.
- **A decision that a reader would reopen is an ADR in `docs/adr/`, not a comment.** A change that contradicts an ADR says so, or the ADR is updated in the same PR.
