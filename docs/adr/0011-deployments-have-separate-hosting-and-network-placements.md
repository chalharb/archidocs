# Deployments have separate hosting and network placements

The single Deployment View is replaced by a Networking View and an Infrastructure View, and the two need different trees. Where a Service runs and which networks it reaches are often not one chain of nesting. An App Service runs on a hosting plan that sits in no subnet, reaches subnet A through VNet integration, and is reached through a private endpoint in subnet B. A Kubernetes node pool, by contrast, does sit inside a subnet.

**Every Deployment Target has a `category`: `location`, `network` or `hosting`.** Locations (regions and zones) are the top of both trees. A Deployment's `target` must be a Hosting Target, and its `networks` list names the Network Targets it is attached to, so it has one hosting placement and any number of network placements. The Infrastructure View draws the hosting tree and the Networking View draws the network tree. Each draws the Deployment wherever it is placed in that tree.

**A Network Connection joins two Network Targets.** Peering, hub attachments and private links connect networks, not Services, and a Relationship can only join Elements. So the Networking View draws Network Connections and never Relationships. A Network Connection is declared on one of its Targets and owned with it, the same way a Relationship belongs to its consumer. Services you can call that sit in the network path (gateways, load balancers, firewall appliances) stay Services, as ADR 0005 says.

**Considered and rejected:**

- **One tree, filtered by category or tag.** This is what Structurizr and LikeC4 do. It is the smallest change, but the App Service on a plan cannot be in its hosting plan and in two subnets at once, so one of the views would be wrong.
- **Making networks and plans Elements.** That would give them Relationships for free, but it would undo "Deployment Targets are not Elements" and put infrastructure into Logical Views, impact and paths.
- **Containment only, with no Network Connections.** This needs no schema change, but a Networking View with no connections cannot show peering or a hub, which are the main reasons to draw one.
