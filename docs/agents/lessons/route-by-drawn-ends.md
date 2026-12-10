# route-by-drawn-ends

**Applies to:** `src/render/layout.ts`, `test/render/geometry.ts`, `e2e/support.ts`, `test/render/golden/`
**What happened:** an event edge is drawn against its stored direction. Layout and its geometry checks must use `drawnEnds(e)`, not `from`/`to`, or event edges read as detached. Any arrow-direction change re-routes every golden whose fixture has an event (`c1.svg`, `c2-checkout.svg`), not only the ticket's own golden.
**Evidence:** chalharb/archidocs#417, commit 7f595b3
**Proposed home:** a pointer in `docs/agents/implementer-traps.md` under Views.
