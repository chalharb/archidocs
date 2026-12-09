# new-required-field-fixtures

**Applies to:** `src/schema/`, `src/core/rules/*.ts`, `test/`, `examples/`, `website/samples/`
**What happened:** A new required Target field broke every inline YAML string in tests, the failing/passing example Workspaces each rule in `src/core/rules/` carries, and `website/samples/`, not just `*.yaml` files. A new Bundle field also breaks every test asserting a whole target or deployment object. Grep `kind:` and a known Bundle field (`address: null`, `instances: 1`) across all of them.
**Evidence:** chalharb/archidocs#409
**Proposed home:** A pointer in `docs/agents/` on changing the schema.
