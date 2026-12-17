# Coding standards

Judgement calls that `/code-review` and the review-gate reviewers enforce. A rule a linter, type check or test can enforce belongs there instead, so it is not written here.

Rules land here through the Lessons section of `AGENTS.md`.

## Comments and slop

- Comment only what the code can't say: a why, a gotcha, a link. No comments that restate the code, narrate the change, or label sections.
- No defensive slop: no try/catch, null checks, casts or fallbacks for cases that can't happen; no `any` or `as` to quiet the type checker; no helper or wrapper with a single caller.

## Placement

- One shared helper per fact: a rule and a view (or any two places) that decide the same fact call the same helper. A rule that re-derives where a Deployment sits drifts from the view that uses `attachedNetworks`.
- Key a View edge only with `edgeId` (`from>to>kind`), never by hand as `from>to`: a call and an event between the same two Elements are separate edges.
- Modules built by parallel tickets are checked for duplicated logic and for the same switch on a kind repeated in several files; a shared helper or table replaces them.

## Viewer

- A button that can be on screen over a Dynamic View, outside its Step controls, takes `onKeyDown={keepSpace}` (`viewer/src/PresentControls.tsx`). `DynamicScreen` takes Space on the whole window to play, so without it Space plays instead of pressing the button.
- Text from the model is a React `key` only once repeats are removed: two equal keys leave the old line on screen after it should go.
- A button that can become idle while it has the focus (Next at the last Stop, Send once the answer ends) takes `aria-disabled` and does nothing, never `disabled`: disabling a focused button drops the focus to `<body>`.
