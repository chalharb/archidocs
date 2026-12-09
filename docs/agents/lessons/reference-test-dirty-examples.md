# reference-test-dirty-examples

**Applies to:** `website/test/reference.test.ts`, `examples/`
**What happened:** The test asserts `examples/` has no uncommitted changes, so it fails while example edits are unstaged. Commit, then rerun it.
**Evidence:** chalharb/archidocs#409
**Proposed home:** Discard, or a clearer failure message in the test.
