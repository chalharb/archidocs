# node-id-format-hardcoded

**Applies to:** `src/core/views/`, `e2e/`, `test/mcp/`, `src/mcp/view-tools.ts`
**What happened:** View node id formats (`<service>@<target>@<network>`) are hard-coded in e2e specs, MCP tests and the MCP tool description. Grep all of them when an id format changes.
**Evidence:** chalharb/archidocs#409
**Proposed home:** A pointer in `docs/agents/`.
