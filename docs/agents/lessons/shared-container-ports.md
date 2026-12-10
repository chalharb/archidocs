# shared-container-ports

**Applies to:** `src/render/layout.ts`
**What happened:** layout route pieces need the edge kind in their id, or two edges on one pair share one route; even with it, ports are shared per container, direction and destination branch, so twin edges still meet at the port (about 36px of overlap).
**Evidence:** chalharb/archidocs#414, commit 46c8ee1
**Proposed home:** a pointer in `docs/agents/implementer-traps.md` under Views.
