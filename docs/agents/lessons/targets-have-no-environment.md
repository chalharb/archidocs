# targets-have-no-environment

**Applies to:** `src/core/views/`
**What happened:** Deployment Targets belong to no Environment, so a per-Environment view that draws "every Target" leaks other Environments' plans and subnets. Scope Targets by the Deployments that use them (`usedIn` in `environment.ts`).
**Evidence:** chalharb/archidocs#409
**Proposed home:** A note in `GLOSSARY.md` under Deployment Target.
