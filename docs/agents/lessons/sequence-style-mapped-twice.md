# sequence-style-mapped-twice

**Applies to:** `src/render/sequence.ts`, `viewer/src/DynamicScreen.tsx`, `test/render/sequence.test.ts`, `test/render/golden/sequence-*.svg`
**What happened:** a Step's line style is mapped twice, in `sequenceMessages` and in the viewer's `STYLE_OF`; a new style must be added to both. `test/render/sequence.test.ts` asserts styles by Step key (37 and 42 are events, 46 a plain async call), and the sequence goldens need `pnpm vitest run test/render/sequence-svg.test.ts -u` after any Key or arrow change.
**Evidence:** chalharb/archidocs#416, commit e3d36af
**Proposed home:** a deterministic check: derive the viewer mapping from `src/render/sequence.ts` so there is one table.
