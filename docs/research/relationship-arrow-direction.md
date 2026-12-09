# Arrow direction for Relationships, and for async ones through a broker

Research note. No code changed. Date: 2026-12-09.

## Summary

1. Archidocs stores one direction for every Relationship: consumer to provider, which is the dependency. An async Relationship is stored subscriber to publisher, with `via` naming the broker (`src/schema/workspace.ts:75-94`; `GLOSSARY.md:59-68`). Impact and path analysis lean on that single direction (`src/core/impact.ts:44-55`, `src/core/paths.ts:98-106`).
2. The drawings disagree with each other. Logical views draw the stored direction for every edge, with one solid line and one filled arrowhead, and skip the broker. Dynamic Views draw an event publisher to subscriber, and can route it through the broker lifeline.
3. The article asks for control flow on sync calls (equal to the dependency) and data flow on async ones, with solid vs dotted lines, one element per topic or queue, and double arrows only for truly bidirectional channels. Archidocs already meets this in Dynamic Views. It meets none of it in logical views.
4. Notations agree that a sync call's arrow points from caller to callee. They disagree, or stay silent, on async. C4 says either direction tells a valid story and suggests a different line style. UML separates sync from async by arrowhead, not by direction. LikeC4 and Structurizr give no async default and leave it to styling.
5. No surveyed tool keeps a second, drawn direction separate from the stored one while documenting how analysis stays consistent. IcePanel comes closest: a connection runs producer to consumer and carries a `via` object, which then shows up in its Dependencies view. Structurizr and LikeC4 draw exactly what is stored.
6. Only IcePanel routes an async edge through the broker, and it does so by putting the broker on the connection rather than splitting the edge in two. C4 offers the same choice (queue as a container, or a "via" label) and calls a single bus container the incorrect option.
7. Azure's Well-Architected guidance asks for a legend whenever line style carries meaning, and names solid-sync / dashed-async as the example. C4 says a Key should cover line types. AWS and Google Cloud publish no arrow-direction rule that I could reach.
8. Limitation: the ArchiMate spec and the UML spec text sit behind logins or were not fetched. Their claims below are marked `[unverified]`.

## The article

Jared Hatfield, "Pointing with Purpose: Choosing Arrow Directions in Your Architecture Diagrams", Medium, 2025-07-24: https://medium.com/@jaredhatfield/pointing-with-purpose-choosing-arrow-directions-in-your-architecture-diagrams-a407956346b5. Medium blocks automated fetches, so this reads from the extracted text a person saved. It is one author's opinion, not a standard.

In my words:

- Three things an arrow can mean: dependency, control flow (who opens the connection), data flow (where the data moves).
- For sync calls, dependency and control flow agree, so point the arrow caller to callee, even for reads where the data comes back the other way. Double arrows on a sync link add nothing over no arrow.
- For async through a broker, both producer and consumer connect to the broker, so control flow and dependency split. A dependency arrow from consumer straight to producer bypasses the broker and reads as the least natural. Data flow (producer to broker to consumer) reads best.
- Use solid lines for sync and dotted for async.
- Draw each queue, topic or stream as its own element, even when one broker hosts several.
- Double arrows are right for truly bidirectional channels (WebSockets, MQTT), at the cost of the client/server relationship, which a label must then carry.
- Closing line: a diagram that makes sense beats one that is "correct" but confusing.

## What Archidocs does today

Confirmed, with one correction to the brief as noted.

| Place | Direction an async Relationship is drawn | Line style | Broker |
|---|---|---|---|
| Model (stored) | Subscriber to Publisher, `interaction: async`, `via`, `channel` (`src/schema/workspace.ts:75-94`; `guide/topics/relationships.md:25-40`) | n/a | `via` is a Service of `type: broker` |
| Logical views (C1 to C3), `build` | Stored direction. Each Relationship's ends are lifted to shown ancestors and joined into one edge per from/to pair (`src/core/views/model.ts:17-26`). Nothing reads `via` or `interaction` | None. One marker for every edge: `marker-end="url(#arrow)"` (`src/render/svg.ts:264-266`), and one React Flow `ArrowClosed` (`viewer/src/Canvas.tsx:278`) | Drawn as a striped node only if the Service is in the view, and nothing connects to it |
| Dynamic View, sequence chart | Publisher to Subscriber, "the way the event travels" (`GLOSSARY.md:190`; `guide/topics/dynamic-view.md:19-23`; `src/core/views/dynamic.ts:7-13,203-204`) | Sync solid with a filled head, async solid with an open head, return dashed with an open head (`src/render/sequence-svg.ts:29-32`) | Optional. `brokers: true` splits each event Step into a publish leg (publisher to broker) and a deliver leg (broker to subscriber) (`src/render/sequence.ts:143-160`); off, the broker and channel go in a line under the arrow (`src/render/sequence.ts:173-174`) |
| Impact and paths | Impact: consumer depends on provider, and both sides depend on the broker (`src/core/impact.ts:49-54`). Paths: consumer to broker to provider, the direct edge replaced by two hops (`src/core/paths.ts:101-105`) | n/a | A hop and a dependency of both sides |

Correction and detail:

- The brief says Dynamic Views draw events publisher to subscriber. That holds, and the sequence chart's `async` style is solid with an open head, not dashed; only `return` is dashed. So the article's solid/dotted split is not what Dynamic Views draw either. They follow UML's head-shape convention instead.
- `GLOSSARY.md:190` and `guide/topics/relationships.md:25` agree with the code. `website/src/content/docs/docs/concepts/relationships.mdx:33,73` states the reason for subscriber-declares: "The Subscriber depends on the events", so the edge points at the Publisher.
- Logical-view edges merge by pair (`src/core/views/model.ts:22-25`). A sync and an async Relationship between the same two Elements share one edge, so any line style on async would need a rule for a mixed edge (all-async dashed, mixed solid, or split into two edges).
- The Key lists Team, arrow tile, External (dashed), broker (striped), scaled and Lens swatches (`viewer/src/Canvas.tsx:396-431`; `src/render/svg.ts:269-290`). It has no entry for arrow direction or line style. The sequence chart has its own legend with "Sync call", "Async" and "Return" (`src/render/sequence-svg.ts:144`).
- Dashed already means External for node borders (`src/render/svg.ts:182,243`; `viewer/src/Canvas.tsx:406`). Dashing edges adds a second meaning to the same stroke on a different mark.

## Q1. Where notations agree and disagree

| Source | Sync call | Async event | Verified |
|---|---|---|---|
| C4 model, notation page: https://c4model.com/diagrams/notation | "Every line should represent a unidirectional relationship", labelled to match its direction; no further rule | Not covered | Fetched |
| C4 model, queues and topics: https://c4model.com/abstractions/queues-and-topics | Default is the arrow "Sends messages to", left to right | For pub/sub it says the arrows can be reversed to highlight publishers and subscribers, "another way of telling the same story, not a better one" | Fetched |
| Azure Well-Architected, design diagrams: https://learn.microsoft.com/en-us/azure/well-architected/architect-role/design-diagrams | "single-ended arrows ... from the initiating component (client) to the dependency (server)" | No async-specific direction; the legend example uses dashed for async | Fetched |
| Structurizr: https://docs.structurizr.com/dsl/language | `->` from source to destination; `interactionStyle` exists in the model (https://javadoc.io/static/com.structurizr/structurizr-core/1.4.1/com/structurizr/model/InteractionStyle.html) | Same arrow; style is a tag you restyle yourself | Language page fetched; the Javadoc fetch 404ed, so the `InteractionStyle` claim is from search-result text |
| LikeC4: https://likec4.dev/dsl/relationships/ | `->` from source to target; advises `->` for request-response where one side starts | `async` is only an example kind; no built-in event semantics | Fetched |
| IcePanel: https://developer.icepanel.io/core-concepts/model-connections | Direction `outgoing` is "the Model object that initiates the connection" (from search-result text) | Producer to consumer with a `via` object (https://icepanel.io/academy/how-to-diagram/event-based-architecture) | Partly fetched; the "initiates" wording came from a search summary, not a page I opened |
| UML 2.5 sequence diagrams | Filled arrowhead | Open arrowhead; reply is dashed | `[unverified]` The spec was not opened. A search result quotes 17.4.4 for sync filled and async open, and OMG issue UMLR-317 for reply dashed; the issue page itself redirected to a login |
| ArchiMate 3.x | Serving points from provider to consumer; triggering and flow point source to target; access arrows follow read/write data flow | Flow is the data-transfer relationship; triggering is causal order | `[unverified]` Background knowledge; the Open Group site redirected every path to a login |

Reading across:

- Agreement: for a synchronous call the arrow leaves the caller. C4, Azure, Structurizr, LikeC4 and IcePanel all do this.
- Disagreement on async: nobody prescribes one answer. C4 explicitly allows either direction for pub/sub. The UML sequence diagram avoids the question by always drawing the message from sender to receiver, and tells sync from async by arrowhead.
- ArchiMate is the odd one out on dependency. Its Serving arrow points from the service provider to the thing it serves, the reverse of a dependency arrow `[unverified]`. So "arrow equals dependency" is itself not universal.
- Azure's guidance is dependency-flavoured ("initiating component to the dependency") and does not carve out async, so it would draw the consumer-to-broker leg, not broker-to-consumer.

## Q2. Tools that store one direction and draw another

I found no surveyed tool that documents a separate "drawn" direction with a promise that analysis stays correct.

- Structurizr: a dynamic view shows "instances of relationships that are defined in the static model" (https://docs.structurizr.com/dsl/language). Steps reuse a stored relationship and may override description and technology. The doc does not say a step may reverse a stored relationship.
- LikeC4: a dynamic view step can be written `web <- api`, "api sends something to web" (https://likec4.dev/dsl/views/dynamic/). That is a drawn reversal over a stored relationship, but the page says nothing about impact or path analysis.
- IcePanel: flows say "Connection direction doesn't matter for flow steps"; to show a response you flip the direction for that one step (https://docs.icepanel.io/visual-storytelling/flows.md). The stored connection direction stays what it is; the flow step carries the drawn direction.
- Archidocs's Dynamic View already does this (`src/core/views/dynamic.ts:7-13,203-204`): the Step is drawn publisher to subscriber and resolves to the stored subscriber to publisher Relationship. This is the same pattern as LikeC4 and IcePanel, and the closest any of them comes to a stated rule.

Takeaway: the working pattern in the field is "view step references a stored relationship, direction is a property of the view". Nobody documents analysing on the drawn direction.

## Q3. Routing an async edge through the broker

- IcePanel is the one tool that does. A connection takes a Via object (Kafka topic, RabbitMQ queue), and "the object will appear directly on the connection" (https://docs.icepanel.io/core-features/diagramming). The connection stays one edge from producer to consumer; the broker sits on it. The object also appears in the Dependencies view and has a filter (same page, plus https://developer.icepanel.io/core-concepts/model-connections for `filter[viaId]`).
- IcePanel's rationale: making the topic a separate app produces a hub-and-spoke layout and loses the direct producer-to-consumer edge, so the Via property is the alternative (https://icepanel.io/academy/how-to-diagram/event-based-architecture). Its docs do not say how arrow direction or line style change.
- C4 describes the other way: queues and topics as containers, giving explicit producer to queue to consumer. It calls "Model the message bus as a C4 container" incorrect because it hides coupling (https://c4model.com/abstractions/queues-and-topics).
- Structurizr and LikeC4 have no `via`. The broker is an element and you draw the two legs yourself.
- Archidocs: the Dynamic View with `brokers` does the two-leg split (`src/render/sequence.ts:143-160`). Logical views do neither.

## Q4. Line styles and legends

- C4: nothing prescribed. It suggests a different line style (solid vs dashed) or colour to tell message-based relationships from API calls (https://c4model.com/abstractions/queues-and-topics) and says a Key should explain line types (https://c4model.com/diagrams/notation).
- Structurizr: every relationship is dashed grey by default (https://docs.structurizr.com/dsl/cookbook/relationship-styles/). Async is a tag you style yourself. A dashed-for-all default means dashing alone cannot mark async there.
- LikeC4: a relationship kind can set `line` (`dashed` default, `solid`, `dotted`), `head`, `tail` and `color` (https://likec4.dev/dsl/styling/). Its own example styles `async` as dotted with a diamond head.
- UML: head shape separates sync from async, and a dashed line marks a reply `[unverified]`.
- Azure: "If you introduce border or line semantics, for example, solid is a synchronous call while dash is asynchronous, include a compact legend", and avoid colour alone (https://learn.microsoft.com/en-us/azure/well-architected/architect-role/design-diagrams). The nearest thing to a vendor standard I found, and it matches the article.
- AWS: the official icon deck, as summarised by search results, treats arrows as showing a flow of information and recommends the open-arrow preset. I could not open the deck or the Prescriptive Guidance page (404). Treat as unverified.
- Google Cloud: no arrow rule found. An identity-management page uses its own per-diagram legend (solid for reference or contains, dashed for federation), which shows legends are per diagram there. Search-result text only.

Legend: Azure and C4 both ask for one when line style carries meaning; no source treats it as mandatory otherwise.

## Q5. Topic, queue or channel as element or edge attribute

- C4: element. Each queue or topic is a container and a data store; the "via" label is the allowed shortcut (https://c4model.com/abstractions/queues-and-topics).
- IcePanel offers both: a topic as an app (object), or as `via` (https://icepanel.io/academy/how-to-diagram/event-based-architecture). It advises against modelling topics as stores, since they mainly pass information on.
- Structurizr and LikeC4: element, with technology or a relationship kind on the edge. LikeC4's `async` example puts `Kafka` in the kind's technology (https://likec4.dev/dsl/relationships/).
- The article: separate element per queue or topic.
- Archidocs: `via` names a broker Service; `channel` is a free string on the Relationship (`src/schema/workspace.ts:91-94`). So the topic is an edge attribute and the broker an element, one level coarser than C4 or the article. Two topics on one broker are the same node.

## Q6. Bidirectional channels

- The article: double arrows are right for WebSockets and MQTT, with a label carrying the lost client/server story.
- Azure: avoid bidirectional arrows; use two separate flows (preferred) or annotate one arrow with request and response notes (https://learn.microsoft.com/en-us/azure/well-architected/architect-role/design-diagrams). This disagrees with the article.
- C4: every line unidirectional (https://c4model.com/diagrams/notation).
- LikeC4: `<->` defines one bidirectional relationship, shown with a tail marker; in views `<->` means "either direction" instead. Advises `->` for request-response (https://likec4.dev/dsl/relationships/).
- IcePanel: direction is Outgoing (default), No direction or Bidirectional (https://docs.icepanel.io/core-features/diagramming).
- Archidocs: no bidirectional concept. A Relationship is a directed edge consumer to provider (`GLOSSARY.md:59`); the schema has no direction field. A WebSocket would be one Relationship from the opener to the server, or two, and the Dynamic View has `return` only for sync (`src/schema/workspace.ts:473`).

## Options for Archidocs

None is chosen here. Each lists what it touches and which article recommendation it meets (R1 sync follows control flow, R2 async follows data flow, R3 solid sync and dotted async, R4 topic as its own element, R5 double arrows only for bidirectional channels).

### A. Keep the dependency arrow; dash async edges

Logical views keep consumer to provider. An edge whose Relationships are all `async` draws dashed; a mixed edge draws solid, or splits.

- `src/render/svg.ts`: `drawEdge` (`:258-267`) takes a dash flag from `edge.relationships`; the lit and faint variants need it too.
- `viewer/src/Canvas.tsx`: pass the flag in `RouteData` and the `Route` component (`:682`).
- Key: one new swatch in each Key (`viewer/src/Canvas.tsx:396-431`, `src/render/svg.ts:269-290`), shown only when the view has an async edge.
- Docs: a line in `relationships.mdx` and the guide topic; `GLOSSARY.md` unchanged.
- Meets R3. Misses R2 (the arrow still points subscriber to publisher, bypassing the broker). R1 holds. Impact, paths and the model are untouched.
- Cost: smallest. Risks: dashes already mean External on node borders; mixed edges need a rule. Azure's legend advice applies.

### B. Draw async along data flow in logical views; model unchanged

An async edge draws publisher to subscriber (the arrowhead flips, or the endpoints swap in `build`), dashed. The stored direction and all analysis stay as they are, as Dynamic Views already do.

- `src/core/views/model.ts`: `build` swaps `from`/`to` for async edges, or adds a `drawn` direction to `ViewEdge` (`src/core/views/types.ts`). Merging by pair breaks if a sync edge and a reversed async edge now sit on opposite pairs, which changes layout and the one-edge-per-pair rule.
- `src/render/svg.ts` and `viewer/src/Canvas.tsx`: mostly the dash from A. Edge selection and the Lens (impact lit up as upstream and downstream) rely on `from`/`to`; they would need to read the stored direction, not the drawn one, or "upstream" will light the wrong side.
- Key: dashed swatch plus a note that async arrows follow the data. Docs: `relationships.mdx`, the guide, and a decision recorded (ADR) because the drawn and stored directions now differ.
- Meets R1, R2, R3. This is the article's recommendation, and it matches Dynamic Views. It costs a second meaning of "edge direction" in the viewer and the Lens, which is where analysis and picture can drift.

### C. Route through the broker when it is in view

When the broker Service is among the shown nodes, an async Relationship draws as two edges, publisher to broker and broker to subscriber (or subscriber to broker, in the dependency reading), dashed. When it is not in view, fall back to A or B.

- `src/core/views/model.ts`: expand an async Relationship with `via` into two lifted edges when `via` is shown. The set `shown` is known there (`:15`).
- Edge payloads carry the Relationship on both legs so click-through still lands on the stored one.
- `src/render/svg.ts`, `viewer/src/Canvas.tsx`: layout now has a hub node; the dash from A, plus the direction rule of B or A for the two legs.
- Key and docs as in B. The Dynamic View already does this for the sequence chart (`src/render/sequence.ts:143-160`), so the model of the idea exists.
- Meets R2 and R4 in spirit, and R3 with dashing. Cost: layout and edge-merge changes, hub-and-spoke on busy brokers (the problem IcePanel built Via to avoid), and channel-level fan-out needs the per-channel element the model lacks.

### D. Put the broker on the edge, as IcePanel's Via does

Keep one edge per Relationship and draw the broker (and channel) as a badge or label on the line, dashed; direction as in A or B.

- `src/render/svg.ts` and `viewer/src/Canvas.tsx`: an edge label already exists for Network Connections (`src/render/svg.ts:258-262`) and for `label` in the viewer (`viewer/src/Canvas.tsx:290`); extend it to show `via` and `channel`.
- `src/core/views/types.ts`: surface `via` and `channel` on the edge.
- Key: dashed swatch. Docs: short.
- Meets R3 and keeps the layout of A. Does not meet R4 (the topic is not its own node) and meets R2 only if combined with B. Cheaper than C, and closest to what IcePanel ships.

Combinations are natural: A is the first step of all of them, and B or C then adds the direction change.

## Sources I could not reach

- ArchiMate 3.x and 3.2 specifications, `pubs.opengroup.org/architecture/archimate3-doc/` and `archimate32-doc/`: redirect to a login at `identity.opengroup.org`. ArchiMate claims are `[unverified]`.
- UML 2.5.1 specification text: not opened. UML head-shape claims are from search-result quotes of section 17.4.4. The OMG issue tracker page (UMLR-317) redirects to a login.
- Structurizr's `InteractionStyle` Javadoc (`javadoc.io`, 1.4.1): 404.
- AWS Architecture Icons deck and AWS Prescriptive Guidance diagram best practices: the Prescriptive Guidance page 404ed; the deck was not opened. AWS statements come from search-result summaries.
- Google Cloud diagramming guidance: the Architecture Center page 404ed on both hosts I tried; no official arrow rule found.
- IcePanel's release-note page on Connection via described the feature but not how it is drawn; "initiates the connection" for `outgoing` is from search-result text.
- c4model.com `/abstractions/relationship` 404ed; `/faq` had nothing on this.
- Medium, the article: blocked; read from a saved extract.
