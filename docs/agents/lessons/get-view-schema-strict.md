# get-view-schema-strict

**Applies to:** `src/mcp/view-tools.ts`, `test/mcp/views.test.ts`
**What happened:** the `get_view` output schema is strict, so a new field on a built-view edge must be added there too, or the tool response fails validation.
**Evidence:** chalharb/archidocs#417, commit 7f595b3
**Proposed home:** a deterministic check: derive the output schema from the `ViewEdge` type.
