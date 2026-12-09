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
