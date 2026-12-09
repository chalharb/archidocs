# spec-docs-on-design-branch

**Applies to:** `GLOSSARY.md`, `docs/adr/`
**What happened:** Spec #396's glossary terms and ADR 0011 sat in an unpushed commit on a design branch, not on `beta`, so the integration branch had none of them until #402 cherry-picked it. Check `git log <integration> -- GLOSSARY.md docs/adr` before linking terms, and land a spec's docs before splitting tickets.
**Evidence:** chalharb/archidocs#409
**Proposed home:** A step in `/to-spec` or `docs/agents/issue-tracker.md`.
