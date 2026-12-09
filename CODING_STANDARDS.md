# Coding standards

Judgement calls that `/code-review` and the review-gate reviewers enforce. A rule a linter, type check or test can enforce belongs there instead, so it is not written here.

Rules land here through `docs/agents/lessons/README.md`.

## Placement

- One shared helper per fact: a rule and a view (or any two places) that decide the same fact call the same helper. A rule that re-derives where a Deployment sits drifts from the view that uses `attachedNetworks`.
- Modules built by parallel tickets are checked for duplicated logic and for the same switch on a kind repeated in several files; a shared helper or table replaces them.
