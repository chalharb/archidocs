# playwright-dasharray-px

**Applies to:** `e2e/`
**What happened:** computed `strokeDasharray` reads `"2px, 4px"` in Playwright, not the `"2 4"` written in CSS or SVG. Assert the computed form.
**Evidence:** chalharb/archidocs#416, commit e3d36af
**Proposed home:** a pointer in `docs/agents/implementer-traps.md`.
