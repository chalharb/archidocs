# Feature #474: diagram redesign

The 2026-12-15 "creative freedom" session: guide-sign cards (#475), Relationship labels and a tidier layout (#476).

- On 2026-12-15, the chief of staff chose card variant A ("guide sign": kind-coloured panel, white inset rule, Team swatch in the code tile) from a three-variant prototype (A guide sign, B paper card with kind band, C tinted card).
- The workers ran in parallel worktrees, `feat/475-guide-sign-cards` (sonnet) and `feat/476-edge-labels-layout` (opus). They were merged on `claude/gracious-dirac-ibh4c3` at `chalharb/archidocs@c1150a2`. The merge had conflicts in `layout.ts`, `svg.ts` and `canvas.css`, and in all goldens; the goldens were regenerated.
- On 2026-12-15, the ponytail-review on opus found that `NETWORK_SIMPLEX` node placement with label dummies took 20–100x longer on a 60–150-box View and overflowed the stack. The examples hid this. The fix round went back to `BRANDES_KOEPF` with `LEFTUP` alignment and added a 100-box timing guard (`chalharb/archidocs@f06fc53`).
- ADR 0015 narrows the layout stability promise: an edit inside one System can re-lay another only when top-level links change. Open, awaiting the maintainer (2026-12-15).
- Friction: `EnterWorktree` refused in all three workers, because the session's working directory is not a worktree, so they worked by absolute path. Playwright in this sandbox needs a symlinked `PLAYWRIGHT_BROWSERS_PATH`, because the browser build does not match. The Project board is not reachable from a cloud session, so issues are added to it by hand.
