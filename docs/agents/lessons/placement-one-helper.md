# placement-one-helper

**Applies to:** `src/core/views/`, `src/core/rules/`
**What happened:** A rule (`target-outside-environment`) re-derived where a Deployment sits from its declarations and drifted from the Networking View, which uses `attachedNetworks`. A rule that judges placement must call the same helper as the view.
**Evidence:** chalharb/archidocs#409
**Proposed home:** A rule in `CODING_STANDARDS.md`.
