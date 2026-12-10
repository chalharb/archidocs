# drawn-attrs-read-by-support

**Applies to:** `e2e/support.ts`, `viewer/src/Canvas.tsx`
**What happened:** `renderedGeometry` in `e2e/support.ts` reads `data-drawn-from`/`data-drawn-to`, so grepping only `e2e/*.spec.ts` makes them look unused and a reviewer asked to delete them. Grep all of `e2e/`.
**Evidence:** chalharb/archidocs#414, commit 46c8ee1
**Proposed home:** discard after this branch; a one-off.
