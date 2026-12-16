# Back edges turn their ports

The layout cuts every edge that leaves an open box at a port on its border, and lays each box's inside out on its own (`SEPARATE_CHILDREN`), so an edit inside one System doesn't move another System's inside. Ports used to sit on fixed sides: out on the flow's far side, in on its near side. An edge that ran against the flow, such as one half of a call-and-event pair between two Systems, then wrapped round the whole drawing. Now siblings are put in a greedy feedback-arc-set order (`siblingRanks` in `src/render/layout.ts`), ELK breaks cycles by that order on every level, and an edge running back against it gets its ports on the facing sides. On the Big Bank C2 Landscape, with edge labels, that cuts total edge length by about a quarter (20,453 to 14,924px). `test/render/layout.test.ts` pins it: a call one way and an event back between two open Systems stay within the two boxes' width.

So the stability promise is narrower: editing inside one System leaves every other System's inside where it was, unless the edit changes which top-level boxes talk to which. A new link between two Systems can reorder their neighbours and turn a port, which re-lays that neighbour's inside. The layout stability test ("moves no node inside an untouched System when one Service is added") holds the first half: its added Service talks only within its own System.

Nodes are placed by `BRANDES_KOEPF`, aligned up and left (`fixedAlignment: LEFTUP`). `NETWORK_SIMPLEX` drew the C2 Landscape about as well (14,714px of edges against 14,924px, but 46 bends against 40), and with a label dummy per edge it took 40s for a View of 100 boxes and 200 edges and overflowed the stack at 150 and 400. Plain `BRANDES_KOEPF` lengthened the C2 Landscape's edges to 17,121px and left its top left, where the viewer opens, empty. A guard test lays out the 100-box View in seconds.

## Considered Options

- **`INCLUDE_CHILDREN`** (one layout across every level, as LikeC4's Graphviz clusters are): no ports, but it gives up the stability promise entirely, and on the examples it barely shortened edges, because the two-way pair between Systems still forced one edge backward.
- **Fixed port sides with other ELK options** (cycle breaking, node placement, model order): each moved the numbers by a few percent and left the wrap-around.
