# Back edges turn their ports

The layout cuts every edge that leaves an open box at a port on its border, and lays each box's inside out on its own (`SEPARATE_CHILDREN`), so an edit inside one System doesn't move another System's inside. Ports used to sit on fixed sides: out on the flow's far side, in on its near side. An edge that ran against the flow, such as one half of a call-and-event pair between two Systems, then wrapped round the whole drawing. Now siblings are put in a greedy feedback-arc-set order (`siblingRanks` in `src/render/layout.ts`), ELK breaks cycles by that order, and an edge running back against it gets its ports on the facing sides. On the Big Bank C2 Landscape that cut total edge length by about a third.

So the stability promise is narrower: editing inside one System leaves every other System's inside where it was, unless the edit changes which top-level boxes talk to which. A new link between two Systems can reorder their neighbours and turn a port, which re-lays that neighbour's inside.

## Considered Options

- **`INCLUDE_CHILDREN`** (one layout across every level, as LikeC4's Graphviz clusters are): no ports, but it gives up the stability promise entirely, and on the examples it barely shortened edges, because the two-way pair between Systems still forced one edge backward.
- **Fixed port sides with other ELK options** (cycle breaking, node placement, model order): each moved the numbers by a few percent and left the wrap-around.
