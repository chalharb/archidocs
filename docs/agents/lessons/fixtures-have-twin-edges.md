# fixtures-have-twin-edges

**Applies to:** `test/support/`, `test/core/`, `test/mcp/`, `test/render/golden/`, `e2e/`
**What happened:** `relationshipWorkspace` and the landscape and checkout fixtures hold a call and an event on one pair, so edge counts and goldens over them changed when edges split by kind. The landscape e2e site's c1 View draws an event; use `infrastructure/prod` for a View with none.
**Evidence:** chalharb/archidocs#415, commit a482401
**Proposed home:** a pointer in `docs/agents/implementer-traps.md` under Views.
