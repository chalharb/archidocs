# agents-md-dead-paths

**Applies to:** `AGENTS.md`, `docs/agents/`
**What happened:** `AGENTS.md` pointed at `CODING_STANDARDS.md`, `docs/wiki/index.md` and `docs/wiki/review-decisions.md` before any of them existed, so every reviewer brief named files that weren't there and nothing flagged it.
**Evidence:** chalharb/archidocs#403
**Proposed home:** a check that every repo path named in backticks in `AGENTS.md` and `docs/agents/*.md` exists.
