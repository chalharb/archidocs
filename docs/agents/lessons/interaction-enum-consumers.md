# interaction-enum-consumers

**Applies to:** `src/schema/bundle.ts`, `src/core/rules/relationships.ts`, `src/core/views/dynamic.ts`, `src/render/sequence.ts`, `viewer/src/DynamicScreen.tsx`
**What happened:** widening `interaction` breaks typecheck in the Dynamic View code, which maps it to a line style; and `relationships.ts` tests sync as `!== "async"`, so a new value silently counts as sync. Grep `.interaction` across `src/` and `viewer/src/` when adding a value.
**Evidence:** chalharb/archidocs#418, commit 02b75e1
**Proposed home:** a deterministic check: exhaustive `switch` on `interaction` with a `never` default.
