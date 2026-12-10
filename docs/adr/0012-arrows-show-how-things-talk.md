# Arrows show how things talk; analysis follows dependencies

Every Relationship is stored one way: from the consumer to the provider it depends on, so an event subscription points from the Subscriber to the Publisher. Impact, paths and the Lens keep reading that stored direction. Diagrams instead draw how the two sides talk:

- A call is a solid line from caller to callee.
- An event is a dotted line from Publisher to Subscriber, the way the data travels. Its broker and channel are a label on the edge.
- A **Bidirectional Relationship** (WebSocket, gRPC stream) is a solid line with arrowheads at both ends. The client that opens the connection declares it, and it takes no `via`.

A call and an event between the same two Elements are drawn as separate edges. The Key explains each line style a view uses. Dynamic Views follow the same styles: events become dotted, and replies stay dashed.

Drawing the dependency for events showed a consumer reaching past the broker to the producer, the least readable of the options. Flipping the stored direction would have broken every Workspace and the rule that a Relationship belongs to its consumer. So the picture and the analysis now differ on purpose, and only for events. See `docs/research/relationship-arrow-direction.md` and Jared Hatfield's "Pointing with Purpose" (2025).

## Considered Options

- **Keep the dependency arrow and only dot events** (research option A): it leaves the arrow bypassing the broker.
- **Route each event through the broker node** when the broker is in view (option C): it reshapes layouts into hub-and-spoke around busy brokers. Deferred until someone asks for it.
- **Make each topic or queue its own element**: a schema change with no current need behind it. `channel` stays an attribute.
