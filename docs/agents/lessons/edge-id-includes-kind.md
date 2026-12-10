# edge-id-includes-kind

**Applies to:** `src/core/views/`, `src/render/`, `viewer/src/Canvas.tsx`, `viewer/src/App.tsx`, `e2e/canvas.spec.ts`
**What happened:** logical-view edges were keyed by hand as `${from}>${to}` in many places, so a call and an event on one pair collided. Key edges with `edgeId` from `src/core/views/`, which returns `from>to>kind`; e2e selectors on `data-edge-hit` need the `>call` or `>event` suffix.
**Evidence:** chalharb/archidocs#415, commit a482401
**Proposed home:** a rule in `CODING_STANDARDS.md`: key view edges only with `edgeId`.
