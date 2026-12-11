# One Panel, whose stack is the Place

The viewer has one Panel on the right. It replaces the separate Element panel, Relationship panel, ADR reader and Dynamic View Step detail. The Panel shows the deepest thing the **Place** names. The levels, from shallowest to deepest, are:

1. The base content: the walkthrough in a Dynamic View, or the Changes list in Compare. On other Views there is none.
2. The Step.
3. The Element or edge.
4. The ADR.

"Back" and Esc clear the deepest field that is set. There is no history held in memory, so a shared link, browser Back and the Panel always agree.

Whether the base content is hidden is a Preference, not part of the Place. A link never carries the sender's choice, and hiding the Panel changes the chrome around the diagram but not the diagram itself, so it stays inside ADR 0013 (Preferences never change what a Place shows).

A Dynamic View is a mode of the canvas, not a screen of its own. It keeps the Location plate, the Rail, the Panel, the Key and the zoom controls. Its Step controls sit in the state strip.

These surfaces had been built separately and had drifted apart. There were four right-hand panels with different widths, headings and close buttons. The Dynamic View had its own header, with no Back/Forward and no breadcrumb. The ADR reader shrank to 50px on a phone when it opened beside the Element panel. See `.impeccable/critique/2026-12-11T01-20-07Z__viewer-src-app-tsx.md`.

## Considered Options

- **Separate panels sharing one header, close button and resize handle.** Rejected: an ADR beside the Element still needs the width maths that collapses on phones.
- **A Panel history held in memory.** Rejected: it disagrees with links and browser Back, and it is lost on reload.
- **The Dynamic View as its own screen built from the shared parts.** Rejected: every plate tool, the Key and the zoom controls have to be wired in again, and that rewiring is how the drift happened.
