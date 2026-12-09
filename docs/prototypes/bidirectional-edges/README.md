# Prototype: two-way Relationships as one line (#392)

Throwaway. The question: when two boxes on a Structural View have Relationships both ways (A → B and B → A), does one combined line read better than two, and how should that line look?

## How to run it

Build any site (`pnpm demo:big-bank`, or `archidocs build --out site` in `examples/big-bank`), serve it, and add query parameters **before** the `#`:

```
index.html?combine=1&marker=ends&label=none#/view/c1
```

| Parameter | Values                           | What it does                                                                                                         |
| --------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `combine` | `1`, else off                    | Combines each two-way pair of edges into one. Any value (even `0`) also shows the purple variant bar at the bottom.   |
| `marker`  | `ends` (default), `mid`          | `ends`: an arrowhead at each end. `mid`: no end arrows, one double-headed mark at the line's midpoint.                |
| `label`   | `none` (default), `count`, `words`, `stack` | A count badge, "2 relationships", or the first description each way stacked with direction arrows. |
| `flow`    | `dash` (default, also `1`), `dots`, `pulse`, `0` | Animates a hovered or keyboard-focused edge in the direction it flows, in this style. Needs `combine` in the URL. |
| `dots`    | `1`–`5` (default `3`)            | With `flow=dots`: dots leaving the start, or the midpoint, each second.                                                |
| `speed`   | `slow`, `normal` (default), `fast` | With `flow=dots`: 60, 120 or 240px/s. With `flow=pulse`: three times that, 180, 360 or 720px/s.                       |
| `psize`   | `m` (default), `s`, `l`          | With `flow=pulse`: the stroke's length and width: 24×3, 56×5 or 110×8px. The length is capped at half the line.        |
| `pcolor`  | `yellow` (default), `ink`, `accent`, `white` | With `flow=pulse`: `--here`, `--ink`, `--path` (the purple of picks and path Lenses) or `--on-plate`. |
| `pglow`   | `soft` (default), `none`, `strong` | With `flow=pulse`: a glow in the pulse's colour.                                                                    |
| `relay`   | `1` (default), `0`               | With `flow=pulse` or `dots` and boxes picked: the route plays as a relay, one edge after another. `0` runs every route edge at once. |
| `ease`    | `linear` (default), `ease-in`, `ease-out`, `ease-in-out` | With `flow=dots` or `pulse`: the easing of each dot's trip, or of the sweep. `dash` ignores it.          |

With no `combine` parameter the viewer is unchanged.

To give the prototype a pair to show, Big Bank gains one Relationship: Auth Service → Web Application ("Returns signed-in customers to"). Internet Banking System and Identity Platform now have Relationships both ways at C1.

## How it works

`viewer/src/combine.prototype.tsx` rewrites the resolved View's edges before layout: each pair `A>B` + `B>A` becomes one edge from the lower id, carrying both directions' Relationships (kept in a `WeakMap` for the canvas and the panel). It runs after derivation, so splitting needs no code. Open a box and its edges are derived again between the nested Elements, and combine only the pairs that still run both ways. Close it and the pair combines again. The layout sees one edge, so ELK routes one line. Export, YAML, MCP and `src/` are untouched. Export draws from the uncombined View.

## Screenshots

| | Light | Dark |
| --- | --- | --- |
| C1, flag off (two lines, Identity pulled left by the cycle) | `before-c1-light.png` | `before-c1-dark.png` |
| C1, combined, `marker=ends` | `after-c1-light.png` | `after-c1-dark.png` |
| C2 Landscape, flag off | `before-c2-light.png` | |
| C2, everything open: split into API → Auth Service and Auth Service → Web Application | `after-c2-split-light.png` | `after-c2-split-dark.png` |
| C2 with both boxes closed: combined again | `after-c2-collapsed-light.png` | |
| C2 with only Identity closed: split (API → Identity, Identity → Web Application) | `after-c2-one-end-open-light.png` | |
| Combined line selected, Relationship panel | `panel-light.png` | `panel-dark.png` |
| Combined line hovered | `hover-light.png` | |
| Variants, cropped | `variant-ends-none.png`, `variant-mid-none.png`, `variant-ends-count.png`, `variant-mid-words.png`, `variant-ends-stack.png` | `variant-ends-stack-dark.png` |
| The variant bar | `variant-bar.png` | |

Closing only Internet Banking on C2 keeps the line combined (Internet Banking ⇄ Auth Service). Both of its Relationships still end at Auth Service, so that is correct.

## Flow on hover and focus

With `combine` in the URL, hovering an edge or focusing it with Tab draws it at 3px, twice the 1.5px default. Gaps then march along it: from source to target on a one-way edge, and outward from the midpoint to both ends on a combined edge.

- **How it's drawn.** The flow is a dashed overlay in the canvas colour over the line (`FlowDash` in `combine.prototype.tsx`). A one-way edge gets one overlay path. A two-way edge is cut at its midpoint into two half-paths that each start there, and both get the same forward dash animation, so they mirror each other without any offset maths. The overlay is hidden until the edge is hovered or `:focus-visible`.
- **Focus.** React Flow already makes every edge a `tabindex="0"` group, so Tab reaches edges. Focus uses the same selector as hover. Focus does not light the end boxes or fade the other edges, as hover does; that lighting is driven by `mouseover` in `Canvas.tsx`.
- **Selected.** A clicked edge, the one shown in the Relationship panel, keeps its selected ink colour and 3px. It also flows for as long as it stays selected, after the pointer leaves, and so does any edge with mouse focus (`:focus`, not only `:focus-visible`). Closing the panel or clicking the canvas stops it. Esc doesn't close the Relationship panel in this viewer, so it doesn't stop the flow either. Hovering another edge while one is selected animates both. Recording: `flow-selected-twoway-light.gif`, taken with the pointer moved off the edge.
- **Picked route.** When boxes are picked (Shift-click, the purple corner checks), every edge between two picked boxes flows continuously, with no hover needed, and draws at 3px. Each flows its own way: source to target, or out from the midpoint on a two-way edge. They use the current `flow`, `dots`, `speed` and `ease` settings. Edges off the route flow only on hover or focus, as before, and clearing the picks stops the route. Recordings: `flow-route-light.gif` and `flow-route-dark.gif`, with Personal Banking Customer, Internet Banking System, Identity Platform and E-mail System picked, at `flow=dots`. An open question: a route here means "both ends picked", not a path search, so two picks with nothing between them show nothing.
- **Relay on the picked route.** With `flow=pulse` (or `dots`, as a single dot) the route plays as a relay, so you can follow one pulse through it.
  - **Order.** One pulse leaves each source, a picked box no route edge enters (a two-way edge enters both its ends). When it reaches a box, the next edges leave that box.
  - **Branches and merges.** At a branch both edges start together. Where branches merge, the next edge waits for the latest arrival.
  - **Two-way edges and cycles.** A two-way edge runs away from the box the relay reaches first; walked from its far end, its points are reversed. With no source (a two-way chain or a cycle), the relay starts at the first-picked box. Each edge runs once per loop.
  - **Timing.** Each edge takes its length / `speed`. The loop rests 600ms after the last arrival, then repeats.
  - **Easing.** `ease` applies per edge, not to the whole journey, so each hop speeds up and settles at its box.
  - **Drawing.** Each edge holds still, then moves, on one shared SMIL clock, so the legs stay in step.
  - **Recordings.** `flow-relay-light.gif` and `flow-relay-dark.gif` show your case: Personal Banking Customer → Internet Banking System → Payments → Card Network. `flow-relay-branch-light.gif` adds Identity Platform and E-mail System: Internet Banking branches three ways, crosses the two-way Internet Banking ⇄ Identity edge from the Internet Banking end, and merges at E-mail System.
  - **How it reads.** It works: one pulse reads as one request moving through the system. Dots relay too, but at dot speed (120px/s) a long route takes about 10s a loop.
  - **Open question.** On a long branch, the short branches finish early and sit idle while the long one runs. Should each branch loop on its own?
- **Every highlighted set flows.** One rule in `flowPlan`: an edge in a highlighted set flows continuously, and with `relay=1` the set plays as a relay. Where the set has an anchor, the relay starts from it.
  - **Picked route:** relays from its sources, as above.
  - **Impact Lens, downstream:** relays out of the origin along the lit edges. `flow-downstream-light.gif`, `flow-downstream-dark.gif`.
  - **Impact Lens, upstream:** flows toward the origin, in each Relationship's own direction. It is the relay run backwards from the origin, then timed so every branch arrives together. `flow-upstream-light.gif`.
  - **Impact Lens, both ways:** the upstream side converges on the origin first, then the downstream side leaves it, as one loop.
  - **Connect to… (path) Lens:** relays from its sources along the lit path, in Relationship direction, without anchoring on its `from` box.
  - **Selected edge, hover and focus:** flow on their own, as before.
  - **Off: Team Lens.** Its lit edges only mean "both ends are this Team's"; they carry no direction, so flow would be noise.
  - **Off: Compare.** Added and changed marks are about the Revision, not the traffic, so flow is noise there too.
  - **Not highlighting edges:** Find and the Element panel's Relationship list highlight no edges on the canvas, so there is nothing to flow.
- **Reduced motion.** With `prefers-reduced-motion: reduce`, the overlay is hidden and only the thicker line remains. `flow=0` looks the same.
- **Arrowheads.** React Flow's markers use `markerUnits="strokeWidth"`, so they grow with the line and still meet it cleanly, as the picked edge's do. They keep the edge grey while a hovered line in light mode is ink, as before this change.

Recordings (cropped, 1×, a 600 ms loop):

| Case | File |
| --- | --- |
| One-way edge, hover, light | `flow-oneway-hover-light.gif` |
| One-way edge, keyboard focus, dark | `flow-oneway-focus-dark.gif` |
| Two-way edge, hover, light | `flow-twoway-hover-light.gif` |
| Two-way edge, keyboard focus, dark | `flow-twoway-focus-dark.gif` |
| Two-way edge, hover, reduced motion: thick line, no flow | `flow-twoway-hover-reduced-motion.png` |

### Flow styles

`?flow=` picks the style; the variant bar has a select for it. Every style follows the same direction rules and draws on the same overlay paths (the whole line, or the two half-paths of a two-way edge). Reduced motion hides all of them.

| Style | What moves | Recordings (light) |
| --- | --- | --- |
| `dash` | Canvas-coloured gaps march along the line, 16px apart. | `flow-oneway-hover-light.gif`, `flow-twoway-hover-light.gif` |
| `dots` | Ink dots, 7px across, each an SVG circle moved along the line (or along each half-path) by `<animateMotion>`. `?dots=`, `?speed=` and `?ease=` shape them. | `flow-dots-oneway-light.gif`, `flow-dots-twoway-light.gif`; dark: `flow-dots-oneway-dark.gif`, `flow-dots-twoway-dark.gif` |
| `pulse` | One bright stroke with a soft glow sweeps from start to end at a fixed speed, then starts again. On a two-way edge two strokes leave the middle together. `?speed=`, `?psize=`, `?pcolor=`, `?pglow=` and `?ease=` shape it. | `flow-pulse-oneway-light.gif`, `flow-pulse-twoway-light.gif` |

**Dot rate and speed.** One dot leaves every 1/N s, so `dots=N` emits exactly N dots a second at any line length and any speed. Spacing is speed / N: 40px at the defaults (3/s, 120px/s). The earlier `dots` look was 36px apart at 40px/s, which `dots=3` keeps close to in spacing, at three times the speed.

To keep the rate exact, each trip is rounded to a whole number of 1/N s intervals. The speed is therefore within half a gap per trip of the chosen px/s; on a very short edge at `dots=1` it can be slower. The `dots/s` and `speed` selects appear in the variant bar only when `flow=dots`.

| Rate | Recordings (light) |
| --- | --- |
| 1/s | `flow-dots-1ps-twoway-light.gif`, `flow-dots-1ps-oneway-light.gif` |
| 3/s | `flow-dots-3ps-twoway-light.gif` |
| 5/s | `flow-dots-5ps-twoway-light.gif` |

`dots=3` reads best. At 1/s a long route carries only a few dots, far apart, so the eye loses them. On a short one-way edge one dot crosses at a time, which reads as a message being sent but feels slow to start. At 5/s the dots are 24px apart and the line reads as a beaded, dotted line before it reads as motion.

**Speed.** `flow-dots-speed-slow-vs-fast.gif` shows slow (60px/s, 20px apart) next to fast (240px/s, 80px apart), both at 3/s. Slow reads as a dotted line that creeps. Fast reads as quick but sparse, and on long routes the dots are far apart. **Normal speed at 3/s reads best**: dots 40px apart, moving fast enough to read as motion at a glance.

**Easing.** `ease` shapes each dot's whole trip, start to end, with SMIL `keySplines` (the CSS curves for those keywords). It doesn't change the rate: one dot still leaves every 1/N s. On `pulse` it eases the sweep. `dash` stays linear: easing a looping 16px dash pattern only makes the line stutter. `flow-dots-ease-linear-vs-ease-in-out.gif` compares linear and ease-in-out at 2 dots/s on the two-way edge. **Linear reads best.** With ease-in-out, dots bunch where they slow down (the midpoint and the ends), so the line looks dense at the middle and sparse in each half, and the steady "N per second" stops reading. `ease-out` (not recorded) may be worth a look: dots would leave the midpoint fast and slow into the box.

**Pulse options.** The pulse now moves at a fixed px/s, so long and short lines sweep at the same speed (this settles open question 11). `normal`, 360px/s, keeps the earlier 1.1s sweep of the Internet Banking ⇄ Identity half-edge (about 330px). The catch: a 72px edge now sweeps in 0.3s, a quick flick rather than a sweep. Its stroke is capped at half the line, so it stays visible. The size, colour and glow selects appear in the variant bar when `flow=pulse`, and `speed` appears for both `dots` and `pulse`. They apply on hover, focus, a selected edge and the picked route.

Recordings, all on the two-way edge:

| Comparison | File |
| --- | --- |
| Size: s vs l | `flow-pulse-size-s-vs-l.gif` |
| Speed: slow vs fast | `flow-pulse-speed-slow-vs-fast.gif` |
| Colours, light | `flow-pulse-colours-light.gif` |
| Colours, dark | `flow-pulse-colours-dark.gif` |
| Glow: none vs strong (accent) | `flow-pulse-glow-none-vs-strong.gif` |

How the colours read:
- `ink` vanishes into a hovered or selected line, which is ink too, in both themes; only the extra width shows.
- `white` vanishes on the light ground and reads like `ink` in dark.
- `yellow` has the strongest contrast in both themes.
- `accent` (`--path` purple) is clear in both.

**Pulse pick: `accent`, `m`, `normal` speed, `soft` glow.** Purple ties the moving stroke to the purple of picks and the path Lens, and the picked route is where the pulse runs longest. Yellow already means "you are here". In light, strong glow blurs the stroke and no glow is crisp but thin (dark not recorded). Size `s` is easy to miss on a long edge; `l` is heavy next to a 1.5px line. Even so, `dots` stays my overall flow pick.

I also tried `ripple`: wide, translucent bands of the edge colour. At 35% opacity it read as a faint dashed underlay, not as motion, and stronger it looked like `dash`. I dropped it.

**Pick: `dots`.**
- It reads at every length, because the dots keep a fixed spacing.
- It stays in the line's own colour, in light and dark alike.
- It reads as travel, not as a broken line. `dash` shows the same motion, but gaps look like a dashed line at a glance, and a dashed line already means something in a diagram.
- `pulse` is the most striking on a long two-way edge, since the two strokes leaving the middle say "both ways" outright. But on a short edge the stroke is a few pixels long, the gap between sweeps reads as a pause, and `--here` yellow already means "where you are" in this viewer.

**How it reads.** One-way flow reads at once and needs no legend. Two-way flow from the middle reads as "both ways" better than either static marker variant, because the motion says what the two arrowheads only imply. It helps most on long orthogonal routes, where the ends are far apart and off screen at higher zoom. The thicker line makes the hovered edge easy to follow through bends and crossings, and it gives keyboard focus a visible indicator, which edges had none of before.

## What reads best

**`marker=ends`, `label=none`: arrowheads at both ends, no label.**

- It is the smallest change to the diagram's grammar. Every edge is still "a line, arrowheads where things are called". A reader needs no new symbol.
- Combining also helps the layout. The A → B → A cycle no longer drags Identity Platform to the left of Internet Banking (compare `before-c1-light.png` with `after-c1-light.png`). The C1 drawing reads left to right again with one less crossing.
- The side panel does the explaining. With the title `Internet Banking System ⇄ Identity Platform`, "Two-way relationship · 2 declared", and one section per direction, each with its own ends and facts, the "which way is which" question gets answered on demand, not on the canvas.
- `marker=mid` is easy to miss at fit zoom. The two small heads read as noise on a long orthogonal route, and the ends lose their arrowheads, so the line no longer shows that anything arrives at either box.
- The `count` badge is legible, but no other edge has a label, so it draws the eye to the one edge that is least special. `words` costs too much width.
- `stack` labels collide. ELK reserves no room for labels, so the text lands on boxes and other edges cross it (see `variant-ends-stack.png`). They would need real ELK edge labels, which change the shared layout and export.

## Open questions

1. **Same line for a one-way edge that carries many Relationships?** A collapsed edge already stands for several Relationships one way. Is "two-way" special enough to deserve its own panel heading, or should the panel always group by direction?
2. **Arrowhead at the start end** sits where the line leaves the box's out-side (east in LR), so it points into the box's right edge. It reads fine, but in TB layouts it lands on the bottom edge. Should a combined edge be routed with in/out ports on both sides?
3. **Lens and Compare.** The prototype lights the combined line if the Lens lights either direction, and marks it `changed` when the two directions changed differently. Upstream and downstream Impact are directional, so is one lit line misleading there? Maybe a Lens should split pairs.
4. **URL `rel=`** accepts either order for a combined edge. A real version needs one canonical order (lower id first, as here) and to say so in the URL reference.
5. **Export.** Should SVG/PNG export combine too? The prototype leaves export alone, so a downloaded picture differs from the screen.
6. **Labels in the layout.** If edge labels are ever wanted (for any edge, not just two-way ones), they belong in ELK's edge labels so the layout makes room. That is a separate decision.
7. **Flow outward from the middle** says "both ways", but it doesn't say which Relationship goes which way. Is that enough, or should the two halves flow toward each end in turn?
8. **Should focus light the end boxes and fade the rest**, as hover does? It needs the focused edge in React state, not only in CSS.
9. **Should a hovered edge's arrowheads take the line's colour?** React Flow shares one marker per style, so that needs a marker per state.
10. **Flow without the flag.** One-way flow on hover is independent of combining and could ship on its own.
11. **Pulse speed.** Settled: the pulse now moves at a fixed px/s (see Pulse options).
