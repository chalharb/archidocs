# Feature #512: the Assistant

The `/implement-spec 512` run. Spec: chalharb/archidocs#512; design in ADR 0017 and `GLOSSARY.md` (landed in #514).

## 2026-12-16

- Integration branch `feat/512-assistant-integration` cut from `beta` at `chalharb/archidocs@fb5ab3a`.
- Task graph: #515 (chat endpoint) had no blockers. #516 (guardrails), #517 (drawer) and #520 (`archidocs dev`) wait on #515. #518 (Place links) and #519 (`chat: false`) wait on #517. #521 (docs, and the manual check against a real provider) waits on #516, #519 and #520.
- #515 started first, on opus (its `Model` field).
