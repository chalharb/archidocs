# Archidocs

A git-native architecture-as-code tool: teams declare their architecture as files in one Workspace repo, each Team in its own Project folder, and Archidocs combines them into one queryable landscape for people (via a diagram viewer) and AI agents (via MCP).

## Language

### Scope

**Workspace**:
The combined architecture landscape assembled from every Project, kept in one repository; the org-wide view, and the place Teams and Environments are defined.
_Avoid_: Org, landscape, universe

**Project**:
One Team's slice of the Workspace, kept in its own folder; it namespaces the ids of everything declared in it and gives them a default Owner.
_Avoid_: Repo (when meaning the model slice), module, package

**Qualified id**:
An id written with its Project, as `project:id`, so it names one thing across the whole Workspace; within its own Project the bare id is used.
_Avoid_: Full id, global id, path

**Checkout**:
A Workspace root on disk, possibly inside a git repository; what the CLI, `archidocs dev` and the MCP server read a Workspace from, as opposed to a published Workspace Bundle.
_Avoid_: Working copy, clone, local Workspace

### Elements

**Element**:
A node of the logical Model: a Person, System, Service or Component. Every Element has exactly one Owner.
_Avoid_: Node (that is a diagram term), entity, component (unless meaning a C4 component)

**Person**:
A human or role that uses a System, such as a shopper or a support agent; only ever the consumer in a Relationship.
_Avoid_: Actor, User, Persona

**Service**:
A deployable, addressable unit of software; the thing that has a URL and a deployment.
_Avoid_: App, application, microservice, container (C4 term), API (unless the interface itself)

**Component**:
A part inside a Service that is not deployed on its own.
_Avoid_: Module, class, package

**System**:
A named grouping of Services that together deliver a business capability; Systems do not nest.
_Avoid_: Platform, domain, product (unless meaning the business product)

**External**:
Said of a System or Service run outside the organization, such as a payment provider; its Owner is the Team accountable for the integration.
_Avoid_: Third-party, vendor (as a kind)

**Metadata**:
An Element's free-form facts, as `key: value` pairs, for what a Team wants to record that the Model has no field for, such as a tier or an on-call rota; shown and returned, never reasoned about.
_Avoid_: Properties, attributes, custom fields

**Model**:
The single source of truth: every Element and Relationship in a Workspace.
_Avoid_: Diagram, graph (when meaning the source of truth)

**Relationship**:
A directed edge from a consumer Element to the provider Element it depends on, declared once at the level the author knows; edges between higher-level Elements are derived from the Relationships beneath them, never declared. A call is drawn from consumer to provider; an asynchronous Relationship is drawn the way its events travel, from **Publisher** to **Subscriber**, though it still points the other way.
_Avoid_: Connection, dependency, link, edge (outside diagram contexts)

**Publisher**:
The provider of an asynchronous Relationship that runs through a broker: the Element that sends the events.
_Avoid_: Producer, emitter

**Subscriber**:
The consumer of an asynchronous Relationship that runs through a broker: the Element that receives the publisher's events and declares the subscription.
_Avoid_: Listener, consumer (when the event direction matters)

**Bidirectional Relationship**:
A Relationship over one connection that both ends send on, such as a WebSocket or a gRPC stream; the client that opens the connection declares it and points to the server, and it is drawn with arrowheads at both ends.
_Avoid_: Duplex, two-way

**Upstream / Downstream**:
For a given Element, upstream is everything that depends on it; downstream is everything it depends on.
_Avoid_: Callers/callees, inbound/outbound

### Deployment

**Environment**:
A named stage that Services run in, such as prod or staging; defined once per Workspace so it means the same thing in every Project.
_Avoid_: Stage, tier

**Deployment Target**:
A place within an Environment that a **Deployment** runs on or is attached to; a **Location**, a **Hosting Target** or a **Network Target**. Deployment Targets nest, have their own Owner, and are not Elements. A Target belongs to no Environment: a per-Environment view scopes Targets by the **Deployments** that use them.
_Avoid_: Infrastructure node, host

**Location**:
A **Deployment Target** that is a region or a zone; **Hosting Targets** and **Network Targets** nest inside it, and it appears in both the **Networking View** and the **Infrastructure View**.
_Avoid_: Region (one kind of Location), datacenter, site

**Hosting Target**:
A **Deployment Target** that runs Services, such as a cluster, a node pool or a hosting plan.
_Avoid_: App Service Plan, compute (cloud-specific or vague)

**Size**:
The capacity class of a **Hosting Target**, such as a plan's pricing level or a node pool's machine type.
_Avoid_: Tier (an architecture layer), SKU, instance type

**Network Target**:
A **Deployment Target** that Services are attached to for traffic, such as a virtual network or a subnet.
_Avoid_: VNet, VPC, VPC Network (cloud-specific)

**Network Connection**:
A connection between two **Network Targets**, such as peering, a hub attachment or a private link, declared by and owned with one of them; never between Elements.
_Avoid_: Network Link, Link (a URL), Relationship (Elements only), peering (one kind of connection)

**Deployment**:
One Service running in one Environment on one **Hosting Target**, attached to zero or more **Network Targets**; the thing a URL belongs to.
_Avoid_: Instance, release, rollout

### Ownership

**Team**:
A group defined once per Workspace that can own Elements. Its code is the up-to-3-character tag shown beside its Elements; the author may set it, else it is made from the Team's name.
_Avoid_: Squad, group, org unit

**Owner**:
The one Team accountable for an Element or Deployment Target; defaults to the Team owning the Project. A Relationship belongs to its consumer's Owner and a Deployment to its Service's.
_Avoid_: Maintainer, steward

### Decisions

**ADR**:
An architecture decision record, stored as a markdown file in its Project and linked to the Elements, Deployment Targets and Saved Views it affects; a **Proposed** ADR is one awaiting acceptance via pull request, and a **Superseded** ADR is one replaced by a later accepted ADR.
_Avoid_: Design doc, RFC, decision log

### Distribution

**Workspace Bundle**:
The combined Model of a Workspace at one commit as a single file, built from the repository and consumed by the viewer and MCP server; it can be rebuilt for any past commit.
_Avoid_: Export, snapshot (unless meaning a specific historical bundle)

**Revision**:
A commit on the Workspace's default branch that changed the Model; the points in time that history is told in.
_Avoid_: Version, snapshot, release

**Revision index**:
The list of a Workspace's Revisions, newest first, each with its commit, tags and Change counts, that a **Published Site** and a checkout's cache keep beside the past Workspace Bundles.
_Avoid_: History file, manifest

**Published Site**:
The viewer and a Workspace's **Workspace Bundles** and **Revision index**, built to be served together at one URL; whoever can reach it can read the whole Model.
_Avoid_: Deployment (a Model term), docs site, static export

**Hosted MCP Endpoint**:
The read-only MCP server that answers at `/mcp` beside a **Published Site**, from that site's **Workspace Bundles**; anyone who can reach the site can reach it, and no one else.
_Avoid_: Remote MCP, cloud MCP, MCP server (unqualified)

**Hosted Chat Endpoint**:
The read-only handler that answers the **Assistant** at `/chat` beside a **Published Site**, with the same read tools and the same reach as the **Hosted MCP Endpoint**, through a model the site's host chose.
_Avoid_: AI endpoint, chat server, LLM proxy

**Change**:
One item of the Model added, removed or changed between two Revisions.
_Avoid_: Delta, diff entry

### Presentation

**Summary**:
A one-line, plain-text account of a thing in the **Model**, shown wherever space is short; where a thing has no Summary, its **Description** stands in.
_Avoid_: Short description, tagline, label

**Description**:
The full write-up of a thing in the **Model**, in Markdown, shown wherever there is room for it.
_Avoid_: Long description, details, notes

**View**:
A diagram defined by a query over the Model; never a source of truth.
_Avoid_: Diagram (as the stored thing), page, canvas

**View id**:
The id a View is opened by: a Generated View's scope, such as `c2/<system>`, or a Saved View's Qualified id.
_Avoid_: View name, view path, slug

**Generated View**:
A View derived from the Model for one scope, such as a System's Services or one Environment's Deployments; it exists for every scope without anyone writing it.
_Avoid_: Default view, auto view

**Saved View**:
A View written into a Project's files: a named selection of the Model, or a Dynamic View.
_Avoid_: Custom view, stored diagram

**Structural View**:
A View drawn as boxes and edges, of Elements or of Deployments on their Deployment Targets; every View that is not a Dynamic View.
_Avoid_: Static view, box diagram, element view

**Logical View**:
Any View of Elements and their Relationships (C1 to C3), as opposed to a **Networking View** or **Infrastructure View**; a grouping, not a kind of View of its own.
_Avoid_: Element view, C4 view

**Networking View**:
A View of one Environment's **Network Targets**, the **Deployments** attached to them, and the **Network Connections** between them; it never shows Relationships.
_Avoid_: Deployment View (retired), network diagram, topology

**Infrastructure View**:
A View of one Environment's **Hosting Targets** and the **Deployments** running on them, shown by nesting alone; it never shows Relationships.
_Avoid_: Deployment View (retired), infrastructure diagram

**Dynamic View**:
A View of the ordered interactions in one scenario, shown as a sequence chart.
_Avoid_: Flow, sequence diagram (as the stored thing), runtime view

**Step**:
One interaction in a Dynamic View: a consumer reaching a provider over a Relationship, the provider's reply to it, or an event a publisher sends to one subscriber, drawn the way the event travels even though the subscription points the other way.
_Avoid_: Message, call, hop

**Fragment**:
A UML combined fragment in a Dynamic View: a frame around Steps, with an operator (`alt`, `par`, `loop` …) that says how they run, written as a block inside `steps` and holding one or more Operands. It groups Steps and has no Relationship of its own; Steps are still numbered in document order through every Fragment.
_Avoid_: Block, group, branch

**Operand**:
One branch of a Fragment: an optional guard (`when`, or `else` for the last branch of an `alt`) and its own list of Steps and Fragments. A single-operand operator (`opt`, `loop` …) has one; `alt`, `par`, `strict` and `seq` have a list.
_Avoid_: Branch, section, case

**Lens**:
A highlighting over a View, such as impact around an Element, a Team's ownership or the paths between two Elements, that marks nodes without changing which ones the View contains.
_Avoid_: Filter, overlay, mode

**Key**:
The legend drawn with a **View** that explains each mark and line style it uses.
_Avoid_: Legend

**Place**:
Where the viewer is and what it shows: a **View**, its open boxes, the selection, the **Lens**, the **Revision** and the open **ADR**, as its URL holds them; every viewer link names one.
_Avoid_: Route, deep link, view state

**Tour**:
A guided walk through the viewer that a Project keeps: an ordered list of **Stops** a reader plays with Back and Next; its link names the Tour and the Stop, so each Stop can be shared.
_Avoid_: Walkthrough (a Dynamic View's Panel), presentation, story

**Stop**:
One step of a **Tour**: a **Place** and a short Markdown note on what the reader sees there.
_Avoid_: Slide, Step (a Dynamic View's)

**Presentation mode**:
A state of one browser tab that shows only the diagram, for sharing a screen on a call; it is a way to show a **Place** or a **Tour**, never part of either, so a link never carries it.
_Avoid_: Fullscreen (the browser feature it asks for), slideshow, kiosk mode

**Preferences**:
One reader's choices of how the viewer looks and responds to them, such as theme or single-key shortcuts, kept in their own browser; they never change what a **Place** shows and are never part of a link.
_Avoid_: Viewer settings (the Workspace author's `viewer:` block), settings

**Layout**:
The positions of Elements in a diagram, held apart from the model itself so it never changes what the architecture means.
_Avoid_: Diagram (as a synonym), arrangement

**Assistant**:
The read-only chat in the viewer that answers a reader's questions about the **Model** through a **Hosted Chat Endpoint**; it lives in one browser tab, so a link never carries it.
_Avoid_: Chatbot, copilot, AI, agent
