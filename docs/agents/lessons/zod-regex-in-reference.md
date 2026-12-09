# zod-regex-in-reference

**Applies to:** `src/schema/workspace.ts`, `website/test/model-reference.test.ts`
**What happened:** A zod `.regex()` shows up as "Must match pattern" in the generated reference pages and fails the model-reference test. Validate with `.refine()` instead.
**Evidence:** chalharb/archidocs#409
**Proposed home:** A rule in `CODING_STANDARDS.md`.
