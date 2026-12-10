# Implementer traps

Traps an implementer hits again unless the brief names them. Each is the thing to do. Briefs point here for the areas a ticket touches.

## Running checks

- Run `pnpm test` and `pnpm docs:test` one after the other; together they produce spurious failures in `pnpm test`.

## Changing the schema

- A new required Target field breaks inline YAML in tests, the failing and passing example Workspaces each rule in `src/core/rules/` carries, and `website/samples/`, not only `*.yaml`. A new Bundle field breaks every test asserting a whole target or deployment object. Grep `kind:` and a known Bundle field (`address: null`, `instances: 1`) across `test/`, `examples/`, `website/samples/` and `src/core/rules/`.
- Adding a line to a fixture, example or sample shifts the hard-coded `line:` numbers in test expectations and docs pages (`test/`, `examples/`, `website/samples/`, `website/src/content/docs/`). Search for them before reading a failure as a regression.
- A new `.regex()` in `src/schema/` needs its pattern named in `PATTERNS` (`website/src/reference/model.ts`), or validate with `.refine()`; the reference renders an unnamed pattern as "Must match pattern" and `website/test/model-reference.test.ts` fails.

## Views

- View node id formats (`<service>@<target>@<network>`) are hard-coded in `e2e/`, `test/mcp/` and the description in `src/mcp/view-tools.ts`. Grep all three when an id format changes.

## Guide

- Regenerate `src/guide/text.ts` with `pnpm guide` after editing a topic in `guide/`; `test/mcp/guide.test.ts` fails on a stale copy.
