# agent-text-tags-kinds

**Applies to:** `src/mcp/format.ts`, `src/mcp/view-tools.ts`
**What happened:** the agent-facing text tags each edge and Step kind by hand, so a new interaction or edge kind read as a plain call to agents until both text formats were updated.
**Evidence:** chalharb/archidocs#414, commit 132d97d
**Proposed home:** a deterministic check: an exhaustive map from kind to tag, typed over `EDGE_KINDS` and `Interaction`.
