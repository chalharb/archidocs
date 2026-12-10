# guide-text-merge-conflict

**Applies to:** `src/guide/text.ts`, `guide/`
**What happened:** two branches that both edit guide topics conflict in the generated `src/guide/text.ts`. Resolve the topic files, take either side of `text.ts`, then run `pnpm guide`.
**Evidence:** chalharb/archidocs#418, commit 8f0bcc0
**Proposed home:** a `.gitattributes` merge driver, or a pointer next to `guide-text-generated` in `docs/agents/implementer-traps.md`.
