# schema-bundled-in-viewer

**Applies to:** `src/schema/`
**What happened:** The viewer bundles `src/schema/workspace.ts` (through `src/core/views/saved.ts`), so it cannot import `node:*` modules. The CIDR check had to be written as plain code.
**Evidence:** chalharb/archidocs#409
**Proposed home:** A lint rule banning `node:` imports under `src/schema/`.
