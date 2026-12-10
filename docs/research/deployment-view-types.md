# Splitting the Deployment View into Logical, Networking and Infrastructure views

Research note. No code changed. Date: 2026-12-09.

## Summary

1. Today there is one Deployment View per Environment. It draws Deployments on nested Deployment Targets and takes every edge from the logical Relationships, lifted to Service level (`src/core/views/deployment.ts:37-118`).
2. A Target is a free-form `kind` string plus a name, owner and tags. It has no networking or compute attributes, and a Deployment has only `instances` (`src/schema/workspace.ts:165-245`). Nothing in the model says "this Target is a subnet" or "this edge is a peering".
3. No tool surveyed has separate networking and infrastructure views over one deployment model. C4, Structurizr and LikeC4 each give one nested deployment tree with free-form node kinds and tags; Structurizr and LikeC4 filter it with view predicates.
4. Structurizr and LikeC4 both let deployment-level relationships exist beside the inherited logical ones; neither type-splits them. LikeC4 can filter by relationship kind and tag (`where kind is ...`, `where tag is ...`).
5. ArchiMate and TOSCA do have the vocabulary, but split differently. ArchiMate has Communication Network and Path (networking) apart from Node, Device and System Software (compute). TOSCA has `network.Network`/`Port`/`LinksTo` apart from `Compute` with `Scalable` and `OperatingSystem`. TOSCA has no subnet, region or peering type.
6. Clouds agree on the shape (network, subnet, region, zone, firewall, LB, DNS zone) and disagree on scope: a GCP VPC is global and its subnets regional, an AWS subnet sits in one zone, an Azure VNet and its subnets span all zones in a region.
7. Networking edges (peering, route, private link) join Targets, not Services. Relationships only join Elements today, so a networking view needs a new relationship-like construct; this is the main design fork (Q3, options A to C).
8. Infrastructure fits the current model better: `instances` already exists, and tier, SKU, OS and autoscale rules could be Target or Deployment attributes without a new kind.
9. Limitation: the ArchiMate spec is behind a login (`identity.opengroup.org`), so its definitions below come from background knowledge, not a fetched primary source. Marked `[unverified]`.

## Q1. Cloud-neutral vocabulary

### ArchiMate Technology Layer `[unverified: spec pages 302 to a login at identity.opengroup.org]`

Spec to read: https://pubs.opengroup.org/architecture/archimate3-doc/ch-Technology_Layer.html (login required for me; the Open Group's site redirected every path I tried).

From background knowledge of ArchiMate 3.x, not re-checked here:

| ArchiMate element | Meaning | Use for |
|---|---|---|
| Node | A computational or physical resource that hosts, manipulates or interacts with other resources | Infrastructure: cluster, VM, App Service Plan |
| Device | A physical IT resource with software on it (a Node specialisation) | Infrastructure (rare in cloud) |
| System Software | Software that provides or contributes to an environment for storing, executing and using software or data | Infrastructure: runtime, OS, container runtime |
| Technology Collaboration | An aggregate of Nodes that work together | Infrastructure: a pool or group |
| Technology Interface | A point of access where Technology Services are made available | Networking: endpoint, private endpoint |
| Communication Network | A set of structures that connects Nodes | Networking: virtual network, subnet |
| Path | A link between Nodes through which they exchange data | Networking: peering, route, link |
| Technology Service | Externally visible technology behaviour | Either: "DNS", "load balancing" |

ArchiMate has no region, zone, subnet, peering or SKU element. Those would be a Node or Communication Network with a `kind`/property, which is what archidocs's free-form Target `kind` already does. The takeaway is the split: networking is Communication Network plus Path, hosting is Node plus System Software. That matches the three view types.

### TOSCA Simple Profile YAML 1.3 (normative types)

Source: https://docs.oasis-open.org/tosca/TOSCA-Simple-Profile-YAML/v1.3/os/TOSCA-Simple-Profile-YAML-v1.3-os.html (section numbers below are that document's).

| TOSCA type | Section | What it offers |
|---|---|---|
| `tosca.nodes.Compute` | 5.9.3 | "real or virtual processors ... a (real or virtual) server". Capabilities: `host` (num_cpus, mem_size, disk_size), `os`, `scalable`, `binding`, `endpoint`. |
| `tosca.capabilities.OperatingSystem` | 5.5.12 | `architecture`, `type`, `distribution`, `version`. |
| `tosca.capabilities.Scalable` | 5.5.13 | `min_instances` and `max_instances` (default 1), `default_instances`. It notes a scaling policy is "a planned future feature". |
| `tosca.policies.Scaling`, `Placement`, `Update` | 5.11.2-5.11.4 | Root policy types with no properties; they only name what they govern. |
| `tosca.nodes.Container.Runtime`, `Container.Application`, `LoadBalancer`, `WebServer`, `DBMS` | 5.9.x | Hosting software stack. `LoadBalancer` has an experimental `algorithm`. |
| `tosca.nodes.network.Network` | 8.5.1 | "a simple, logical network service": `ip_version`, `cidr`, `start_ip`, `end_ip`, `gateway_ip`, `network_name`, `network_id`, `segmentation_id`, `network_type`, `physical_network`. |
| `tosca.nodes.network.Port` | 8.5.2 | A virtual NIC joining a Compute to a Network. |
| `tosca.relationships.network.LinksTo` / `BindsTo` | 8.5.4 / 8.5.5 | Port to Network, and Port to Compute. |

TOSCA has no subnet, peering, region, zone, security group or DNS zone type. A subnet would be a nested `Network` with its own `cidr`. TOSCA splits networking (`Network`, `Port`, `LinksTo`) from hosting (`Compute`, `Scalable`, `OperatingSystem`), the same split as ArchiMate. Its scaling model is the same `min`/`max`/`default` that archidocs's `Instances` already has (`src/schema/workspace.ts:217-233`).

### Mapping: networking

| Neutral term | AWS | Azure | GCP | Where they disagree |
|---|---|---|---|---|
| `network` | VPC: "logically isolated virtual network" ([VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)) | Virtual network (VNet): "the fundamental building block for your private network" ([VNet](https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview)) | VPC network: global resource ([VPC](https://docs.cloud.google.com/vpc/docs/vpc)) | Scope: AWS and Azure are regional, GCP is global. |
| `subnet` | Subnet: IP range in one AZ ([VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)) | Subnet: spans all zones in the region ([VNet](https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview)) | Subnet: regional ([VPC](https://docs.cloud.google.com/vpc/docs/vpc)) | Parent scope: zone (AWS), region (Azure, GCP). |
| `peering` | VPC peering connection ([VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)) | VNet peering, same or different region ([VNet](https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview)) | VPC Network Peering, across projects or orgs ([VPC](https://docs.cloud.google.com/vpc/docs/vpc)) | All three are pairwise links between two networks; none is transitive by itself. |
| `hub` | Transit Gateway: "network transit hub" with attachments and route tables ([TGW](https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html)) | Virtual WAN with a virtual hub in a region ([vWAN](https://learn.microsoft.com/en-us/azure/virtual-wan/virtual-wan-about)) | Network Connectivity Center: global hub, spokes ([NCC](https://docs.cloud.google.com/network-connectivity/docs/network-connectivity-center/concepts/overview)) | AWS: regional gateway. Azure: one hub per region inside a WAN. GCP: one global hub. |
| `region` | AWS Region | Azure region ([regions](https://learn.microsoft.com/en-us/azure/reliability/regions-overview)) | Region ([regions](https://docs.cloud.google.com/compute/docs/regions-zones)) | Same idea. Azure adds paired regions and geographies; not every Azure region has zones. |
| `zone` | Availability Zone: "one or more discrete data centers" in a Region ([AZ](https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/availability-zones.html)) | Availability zone, at least three per supporting region ([regions](https://learn.microsoft.com/en-us/azure/reliability/regions-overview)) | Zone in a region, `us-central1-a` ([regions](https://docs.cloud.google.com/compute/docs/regions-zones)) | AZ names are per-account in AWS; Azure and GCP name them differently. Only AWS ties a subnet to one. |
| `firewall` (traffic rules) | Security group: stateful, attached to resources ([SG](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)) | Network security group: priority-ordered allow and deny rules, stateful ([NSG](https://learn.microsoft.com/en-us/azure/virtual-network/network-security-groups-overview)) | Firewall rules, "enforced on the VMs themselves", global with the VPC ([VPC](https://docs.cloud.google.com/vpc/docs/vpc)) | AWS SG is allow-only (network ACLs are separate); Azure NSG has priorities and deny; GCP rules ride on the global network. |
| `load-balancer` | Elastic Load Balancing: Application, Network, Gateway ([ELB](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html)) | Load Balancer is layer 4; Application Gateway and Front Door are separate services ([LB](https://learn.microsoft.com/en-us/azure/load-balancer/load-balancer-overview)) | Application (L7) and Network (L4) LB, external or internal, global or regional ([LB](https://docs.cloud.google.com/load-balancing/docs/load-balancing-overview)) | Azure splits L4 and L7 into different products; AWS and GCP split by type within one. GCP can be global. |
| `private-link` | PrivateLink / VPC endpoint ([PL](https://docs.aws.amazon.com/vpc/latest/privatelink/what-is-privatelink.html)) | Private endpoint: a NIC with a private IP in your subnet ([PE](https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-overview)) | Private Service Connect: endpoint plus published service ([PSC](https://docs.cloud.google.com/vpc/docs/private-service-connect)) | Azure and AWS put an endpoint in a subnet; GCP's endpoint is an internal IP. All are one-directional consumer to provider. |
| `dns-zone` | Route 53 hosted zone, public or private to a VPC ([R53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-working-with.html)) | Azure DNS zone ([DNS](https://learn.microsoft.com/en-us/azure/dns/dns-zones-records)); private zones linked to VNets | Cloud DNS managed zone, public or private to selected VPCs ([DNS](https://docs.cloud.google.com/dns/docs/zones)) | Same idea; each splits public from private. |

### Mapping: infrastructure

| Neutral term | AWS | Azure | GCP | Where they disagree |
|---|---|---|---|---|
| `compute-pool` (hosting plan) | ECS cluster, with capacity as Fargate, EC2 or Managed Instances ([ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)) | App Service plan: "a set of compute resources for a web app", defines OS, region, instance count, instance size, tier ([plan](https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans)) | GKE node pool: nodes sharing one configuration ([pools](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/node-pools)); Cloud Run has no pool, a service is the unit | Azure's plan is shared by many apps and scales as one. ECS Fargate has no pool to name; Cloud Run has none either. |
| `tier` / `sku` | Instance type or Fargate CPU and memory, set per task | Pricing tier (Free, Shared, Basic, Standard, Premium, IsolatedV2); the tier also gates features such as autoscale ([plan](https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans)) | Machine type per node pool ([pools](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/node-pools)) | Azure's tier is a feature bundle plus size; AWS and GCP name a machine size. |
| `scaling` (min/max) | ECS service auto scaling; min and max capacity, scale to 0 with min 0 ([scaling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)) | Autoscale setting: profiles, each with default, min, max instances and up to 10 rules ([autoscale](https://learn.microsoft.com/en-us/azure/azure-monitor/autoscale/autoscale-overview)) | GKE cluster autoscaler: min and max per node pool, per zone or total ([autoscaler](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/cluster-autoscaler)); Cloud Run min and max instances ([min](https://docs.cloud.google.com/run/docs/configuring/min-instances)) | What scales differs: tasks (ECS), VMs (Azure plan), nodes (GKE), container instances (Cloud Run). Rules: metric, schedule, queue, predictive. |
| `instances` | Service desired count | Number of VM instances in the plan | Node count; Cloud Run instances are autoscaled | Fixed count versus range: archidocs `instances` takes both. |
| `runtime` / `os` | Task definition OS family and CPU architecture | Plan OS (Windows or Linux) | Node image | Azure sets OS per plan; AWS per task; GCP per pool. TOSCA's `OperatingSystem` (`type`, `distribution`, `version`, `architecture`) is the neutral shape. |

I read the Azure plan, Azure autoscale, GKE pool and autoscaler, Cloud Run, and ECS service-scaling pages directly. I did not fetch an ECS task-definition page or a GCP Cloud Run runtime page, so the ECS "OS family" and the Cloud Run "no pool" claims in the table are from background knowledge.

### Proposed neutral terms (suggestion only)

`network`, `subnet`, `peering`, `hub`, `region`, `zone`, `firewall`, `load-balancer`, `private-link`, `dns-zone` for networking. `compute-pool`, `tier`, `scaling`, `instances`, `runtime` for infrastructure. Do not use `vnet`/`vpc` as the neutral word: the schema docs already name `vnet`, `snet`, `aks`, `asp` as example Target kinds (`src/schema/workspace.ts:173`), which are the Azure-shaped terms to avoid.

## Q2. Prior art

### C4 model

- A deployment diagram shows how instances of software systems and containers run on infrastructure within one environment; nodes nest ([deployment diagram](https://c4model.com/diagrams/deployment)).
- Infrastructure nodes are named as "DNS services, load balancers, firewalls, etc." The page does not mention VPC or subnet, and does not describe a networking-only view.
- Notation lives on a separate page; cloud icons are allowed if the key explains them.

### Structurizr DSL ([language reference](https://docs.structurizr.com/dsl/language))

- `deploymentEnvironment`, nested `deploymentNode` (with `instances "4"` or a range like `"1..N"`, `technology`, `tags`), `infrastructureNode` (load balancers, firewalls), and `softwareSystemInstance`/`containerInstance`/`instanceOf`.
- `deploymentGroup` limits how relationships replicate across instances.
- Default tags `Deployment Node` and `Infrastructure Node` are the only built-in type split between networking-ish and hosting things.
- Relationship pairings are fixed. Infrastructure Node may point to Deployment Node, Infrastructure Node, or an instance. An instance may point only to an Infrastructure Node. Deployment Node may point only to a Deployment Node.
- A deployment view is `deployment <* | system> <environment>`. `include *` adds everything in scope; scope `*` includes all nodes and container instances, a system scope keeps only that system's instances. Including elements includes the relationships between them. `exclude "<src> -> <dest>"` removes relationships.
- There is no relationship-type filter in the DSL docs I read. Hiding a logical relationship is `exclude` by element or by `->` expression, or tag-based styling.

### LikeC4 ([deployment model](https://raw.githubusercontent.com/likec4/likec4/main/apps/docs/src/content/docs/dsl/Deployment/model.mdx), [deployment views](https://raw.githubusercontent.com/likec4/likec4/main/apps/docs/src/content/docs/dsl/Deployment/views.mdx))

The `likec4.dev/dsl/deployment` URLs I tried returned 404, so I read the docs source in the `likec4/likec4` repo.

- The deployment model is "another layer, physical model", which "references the logical model and inherits its relationships".
- Node kinds are author-defined in `specification { deploymentNode zone ... }`, so `vnet`, `subnet`, `zone` are just names you choose. Each kind may carry style, `notation`, `technology`.
- `instanceOf` deploys a logical element; two instances of one element are allowed.
- Deployment-only relationships are allowed (`vm2.db -> vm1.db 'replicates'`), may be "kinded" (`-[streaming]->`) with tags, and may be bidirectional (`<->`).
- Deployment views use the same predicates as model views. Filtering takes deployment node kind, instance kind, tags and metadata into account, e.g. `include * where tag is #next` and `include * -> * where source.tag is #next`.
- So LikeC4 can show a "networking-only" slice if the author tags or kinds networking nodes and relationships and writes a view with `where` predicates. That is a convention, not a built-in view type.

### Answers

- Separate networking and infrastructure views over one deployment model: no tool has them built in. All three keep one deployment tree and rely on node kinds, tags and view predicates (Structurizr `include`/`exclude`, LikeC4 `where`) to select a slice.
- Hiding logical relationships in a deployment view: Structurizr and LikeC4 draw edges between the deployed instances, inherited from the logical model. In Structurizr, `exclude "a -> b"` removes them. In LikeC4, `where` predicates on relationship kind or endpoint tag filter them, and a deployment view can include `* -> *` filtered to deployment-level (kinded) relationships.

## Q3. Where this lands in archidocs

### How deployments are modelled today

- **Environment** is defined once in `workspace.yaml` (`src/schema/workspace.ts:36-57`).
- **Deployment Target** (`src/schema/workspace.ts:181-196`): `name`, free-form `kind` (examples: `region`, `az`, `vnet`, `snet`, `vm`, `aks`, `ns`, `asp`), `description`, `owner`, `tags`, `links`, and nested `targets`. Not an Element. GLOSSARY: "Deployment Target ... Avoid: Infrastructure node, host".
- **Deployment** (`src/schema/workspace.ts:236-245`): `service`, `environment`, `target`, `url`, `endpoints`, `instances` (fixed count or `{min,max}`, `src/schema/workspace.ts:217-233`). Identified by the triple; no id.
- **Relationship** (`src/schema/workspace.ts:79-100`): between Elements only; carries `technology`, `interaction`, `via`, `channel`, `tags`. No networking meaning.
- ADR 0005 (`docs/adr/0005-gateways-are-services.md`): a gateway or reverse proxy is a Service in the path, not a new Element kind; a Deployment Target was considered and rejected because Targets exist only at deployment level and Relationships and impact live at the logical level. Its "lighter option" puts the gateway name in a Relationship's `technology`. This is the existing precedent for keeping network hops as Services.
- **View kinds**: `ViewKind = "c1" | "c2" | "c3" | "deployment"` (`src/core/views/types.ts:7`), and the same enum in the schema (`src/schema/workspace.ts:327`) and bundle (`src/schema/bundle.ts:114`).
- **Resolution**: `resolveDeployment` (`src/core/views/deployment.ts:37`) draws Targets as containers (nested by `ancestry`), a System box per System inside each Target, one node per Deployment (`<service>@<target>`), with `instances` as a chip when above 1. Edges are every Relationship lifted to Service level, connecting a consumer Deployment to the provider's Deployments under the deepest shared Target (`:73-108`); Persons are not drawn. `DeploymentScope` (`:8-13`) already has two hooks: `deployed(d)` and `keep(service)`.
- **Entry points**: Generated View `deployment/<env>` (`src/core/views/generated.ts:19-21,37,45`, ids in `src/core/views/ids.ts:14,28,36`); Saved Deployment View `level: deployment` with `environment` and `targets` (`src/core/views/saved.ts:98-114`).
- **Lens**: `describeLens`/`applyLens` (`src/core/views/lens.ts:14,32`) mark nodes and light edges for an impact, team or path Lens. A Lens never changes which nodes a View holds. It is a highlight, not a filter, so the existing "Lens" is not the same concept as the planned Networking or Infrastructure view type. A view-type switch would be a different axis from `lens`.
- **Rules** (`src/core/rules/deployments.ts`): `duplicate-deployment`, `unknown-environment`, `unknown-target`; and in `src/core/rules/views.ts:159-181`, a rule that a Saved Deployment View's `targets` entry hosts a Deployment in its Environment.
- **Rendering**: SVG renderer `src/render/svg.ts` (Target depth ground, scaled-copy stack, `kindName` at `:305`) and layout `src/render/layout.ts:50-51,67`. Viewer `viewer/src/Canvas.tsx` (`KIND_LABEL` `:150`, Target depth `:114`, chips `:602-637`), `viewer/src/LocationBar.tsx:258-276` (`DeploymentLinks`, one link per Environment labelled "Deployment:"), `viewer/src/ElementPanel.tsx:184-216` (where is it deployed), `viewer/src/Rail.tsx:299`, `viewer/src/place.ts:27`, `viewer/src/navigate.ts:51`.
- **Other consumers**: MCP `get_view` text and node kinds (`src/mcp/view-tools.ts:42,56`), `get_deployments` (`src/core/deployments.ts`), writer (`src/writer/deployments.ts`), diff/compare (`src/core/views/compare.ts`, `src/core/diff.ts`), JSON schemas under `schemas/`.

### What each view needs

| View | Needs | Fits today's model? |
|---|---|---|
| Logical | Nothing | Yes; unchanged. |
| Infrastructure | Targets of compute kind; per-Target or per-Deployment tier, scaling, OS | Mostly. `kind` and `instances` exist. Tier, SKU, scaling rules and OS are new attributes. Edges: logical Relationships between Deployments, as now. |
| Networking | Network Targets (network, subnet, region, zone) and edges between networks (peering, hub attachment, private link) | Containment yes (nested Targets). Edges no: they join Targets, and a Relationship cannot (`to` is an Element, `src/schema/workspace.ts:82`). Firewall rules and load balancers need a home. |

### Options (facts and trade-offs; no recommendation)

**A. Filters over the current model, by convention.** Keep one deployment model. Add a `view` selector (`logical`, `networking`, `infrastructure`) on the Deployment View that filters Targets by `kind` or tag, and hides Relationship edges in Networking. Costs least; matches LikeC4/Structurizr practice. Weak points: `kind` is a free string, so a filter needs a kind-to-category map or tags; Networking has no edges to draw once logical ones are hidden.

**B. Typed Targets, one new link construct.** Add a required or optional `category` (or `role`) to Target, `network` or `compute`, and a list of Target-to-Target `links` (peering, hub attachment, private link) with a `type`. Networking draws network Targets and these links; Infrastructure draws compute Targets and Deployments. Adds schema, rules, bundle, writer, renderer; keeps the logical model untouched.

**C. New Element kinds.** Make networks and compute pools Elements. Contradicts the glossary ("Targets aren't Elements") and ADR 0005's reasoning, and would put them in C1 to C3 views. Listed for completeness.

Common to B and C: networking edges that are not Relationships need their own file shape, identity (the triple trick does not apply), diff and Lens behaviour.

**Hiding logical relationships** for Networking is a one-line change in `resolveDeployment`: skip the Relationship loop (`src/core/views/deployment.ts:86-108`) for that view type. A `DeploymentScope` flag, like `keep`, is the existing seam.

### Files a change would touch (grouped)

Schema and loading: `src/schema/workspace.ts` (levels `:327`, `viewFields` `:332-364`, Target `:181`, Deployment `:236`), `src/schema/bundle.ts` (`:38-60,114,122`), `src/core/load.ts`, `src/core/model.ts`, `src/core/model-index.ts`, `schemas/*.schema.json` (generated).
Views: `src/core/views/types.ts` (`ViewKind`, `ViewNode.kind`), `deployment.ts`, `generated.ts`, `ids.ts` (new id forms such as `networking/<env>`), `saved.ts`, `save-as-view.ts`, `resolve.ts`, `lens.ts`, `compare.ts`.
Rules: `src/core/rules/deployments.ts`, `views.ts`, `examples.ts`, `index.ts`, `types.ts`.
Writer and tools: `src/writer/deployments.ts`, `views.ts`, `src/mcp/view-tools.ts`, `model-tools.ts`, `schemas.ts`, `shape.ts`, `format.ts`, `src/core/deployments.ts`, `src/core/diff.ts`, `src/guide/*`, `src/cli/*`.
Render: `src/render/svg.ts`, `layout.ts`, `tokens.ts`.
Viewer: `viewer/src/LocationBar.tsx`, `Canvas.tsx`, `ElementPanel.tsx`, `Rail.tsx`, `place.ts`, `navigate.ts`, `SaveAsView.tsx`, `Find.tsx`, `History.tsx`, `workspace.ts`, and styles.
Docs and tests: `GLOSSARY.md` (Deployment View, Deployment Target), `docs/adr/` (new ADR), `website/src/content/docs/docs/concepts/{deployments,views}.mdx`, guides `add-deployments`, `see-where-a-service-runs`, `save-a-view`, `website/src/intros/reference/model/{deployments-yaml,views-yaml}.md`, `website/src/reference/{model,mcp,rules}.ts`, `examples/big-bank` and `kitchen-sink`, `e2e/navigation.spec.ts`, `e2e/history.spec.ts`, `website/test/*`, `test/`.

## Open questions for you to decide

1. Is a Deployment View being renamed, or do `Networking` and `Infrastructure` become siblings of it under one "Deployment" family? This sets the view ids (`deployment/<env>` today) and every saved `level: deployment`.
2. Are the three types separate view kinds, or one Deployment View with a `view:` selector or filter? The first adds `ViewKind` values; the second reuses `DeploymentScope`.
3. What are the networking edges? Peering, hub attachment and private link join networks, which are Targets. Do you want a new Target-to-Target link type (option B), or only containment (nesting) with no edges?
4. Does a Target get a typed `category`, or stay a free `kind` string plus tags? Free strings keep today's flexibility but make filtering depend on naming.
5. Where do firewall rules, load balancers and DNS zones go: Targets, Services (as ADR 0005 does for gateways), or attributes on a network Target?
6. Where do infrastructure attributes live: tier, SKU, OS, scaling rules on the Target (a plan is shared by many apps, as in Azure) or on the Deployment (where `instances` is today)? Today `instances` is on the Deployment, while Azure's plan scales all its apps together.
7. Which neutral terms, and do you keep the lowercase free-form `kind` examples (`vnet`, `snet`, `asp`, `aks`) in the schema description, which are Azure-shaped?
8. Should a Lens (`impact`, `team`, `path`) work in Networking and Infrastructure views, and what do they mean when logical edges are hidden?
9. Is Logical unchanged only for C1 to C3, or should it also stop showing Deployments (the Deployment View stays where it is)?
10. Do you want an ADR first (a deployment-model change reverses the "Targets are not Elements" stance if option C), and does the Environment still scope all three views?
