import { z } from "zod";
import { texts } from "../core/short-text.ts";
import { describeLens, drawnEnds, EDGE_KINDS, listViews, resolveView, type ViewEdge } from "../core/views/index.ts";
import { BundleDeployment, BundleLens, BundleRelationship } from "../schema/bundle.ts";
import { fragmentOperators, Interaction, type FragmentOperator } from "../schema/workspace.ts";
import { count, nodeLine, relationshipLabel, stepLines, listHead } from "./format.ts";
import { notFound, ok } from "./result.ts";
import { ElementKind, Limit, QualifiedId, ViewKind, ViewSummary } from "./schemas.ts";
import { page } from "./shape.ts";
import { defineTool, type ToolHost } from "./tools.ts";

const ViewEdgeOut = z.object({ from: z.string(), to: z.string(), kind: z.enum(EDGE_KINDS), drawn: z.object({ from: z.string(), to: z.string() }).optional(), label: z.string().optional(), relationships: z.array(BundleRelationship), connection: z.object({ kind: z.string(), description: z.string().optional() }).optional(), lit: z.boolean().optional() });

// A new ViewEdge field fails typecheck until ViewEdgeOut has it. `change` is Compare-only, never returned by get_view.
type SameKeys<A, B> = [keyof A] extends [keyof B] ? ([keyof B] extends [keyof A] ? true : never) : never;
const edgeKeysMatch: SameKeys<z.infer<typeof ViewEdgeOut>, Omit<ViewEdge, "change">> = true;
void edgeKeysMatch;

/** The Views: the list and one View as nodes and edges. */
export function registerViewTools(host: ToolHost): void {
  defineTool(
    host,
    "list_views",
    "read",
    {
      title: "List Views",
      description:
        "The Generated Views: c1 and c2 (the Landscapes), c2/<system> and c3/<service> (Services with Components); then the Saved Views (project:view-id), structural ones listed under their level and Dynamic Views under `dynamic`, each with its short text as `summary` (`get_view` returns its summary and description in full). With `element`, only the Views that show that Element as a node, and the Dynamic Views it takes part in (as a participant, or as the broker an event Step runs via).",
      input: z.object({
        kind: ViewKind.optional(),
        element: QualifiedId.optional().describe("Only Views containing this Element (project:id)"),
        limit: Limit,
      }),
      output: z.object({ total: z.number(), truncated: z.boolean(), views: z.array(ViewSummary.omit({ description: true }).extend({ summary: z.string().optional().describe("A Saved View's short text: its summary, else its description's first paragraph as plain text; `get_view` returns both in full") })) }),
    },
    ({ kind, element, limit }, { bundle }) => {
      if (element !== undefined && !bundle.elements.some((e) => e.id === element)) return notFound("Element", element, bundle.elements.map((e) => e.id));
      const { items, total, truncated } = page(listViews(bundle, { kind, element }), limit);
      return ok({ total, truncated, views: items }, [listHead(total, "View", truncated, limit), ...items.map((v) => `- ${v.id}: ${v.title}${v.folder ? ` [${v.folder}]` : ""}`)].join("\n"));
    },
  );

  defineTool(
    host,
    "get_view",
    "read",
    {
      title: "Get View",
      description:
        "One View by id (c1, c2, c2/<system>, c3/<service>, infrastructure/<environment>, networking/<environment>, or a Saved View's project:view-id) as nodes and edges. Neighbors outside the focus are collapsed to the highest level that still separates them; each edge carries the declared Relationships beneath it and its `kind` (`call`; `event` for Relationships through a broker, drawn dotted; `bidirectional` for a two-way connection, drawn with an arrowhead at both ends from the client that opens it; or `connection` for a Network Connection; Relationships merge per pair and kind, so a call and an event between two nodes are two edges). Arrows show how things talk, analysis follows dependencies: `from` and `to` are the stored direction (a dependency, which impact and paths follow), `drawn` {from, to} is the way the arrow points (an event is drawn Publisher → Subscriber, against `from` → `to`), and an event edge's `label` is `via <broker> · <channel>`, each distinct pair once; the text listing writes edges in the drawn direction, tagging each edge that is not a call with its kind, and `direction` is the way the View draws (a Saved View's own, else TB for an Infrastructure or Networking View, else LR). An Infrastructure View nests Locations and the Hosting Targets (kind `target`) that run Deployments, a System box per System inside each Target (id `<system>@<target>`) and the Deployments (kind `deployment`, id `<service>@<target>`, `element` the Service, `target` the Hosting Target) inside them, returns its `environment`, and has no edges; a Hosting Target nested in a Network Target is drawn in its nearest Location. A Networking View nests Locations and Network Targets (kind `target`, with the Network Target's `address` when it has one), with each Deployment drawn once inside every subnet in its `networks` (id `<service>@<target>@<network>`, `target` its hosting Target); a Deployment with no `networks` is left out. Its edges are Network Connections between Network Targets, one per pair however many sides declare it, each with a `connection` {kind, description?} (`description` being the short text: each side's `summary`, else its `description`'s first paragraph, merged) and no Relationships. A Saved View with a Lens also returns the Lens, a `mark` ({hit, distance?, side?}, `side` being origin, upstream or downstream for an impact Lens) per node and `lit` per edge; the Lens never changes which nodes the View holds. A Dynamic View instead returns `participants` in drawing order, `steps` [{n, kind: call|return|event, from, to, relationship, interaction, via?, channel?, description (the arrow's label), summary? and fullDescription? (the Step's own), note?, path}] in document order through every fragment, and `fragments` [{operator, parent?, operands: [{when?, else?, first?, last?}]}], the UML combined fragments (alt, par, loop …) that group Steps, listed outer first, with every operand as written, each covering Steps `first` to `last` (neither when none of its Steps resolves); a Step's `path` [{fragment, operand}] gives the fragments it sits in, outermost first (an index into `fragments`, and an operand of it): an event is drawn publisher → subscriber while `relationship` is the stored subscriber → publisher subscription; a return replies over the sync `relationship` the other way; a Step with `interaction` bidirectional is a message on a two-way connection, which may run server → client against the stored `relationship`, and the text listing tags it `(bidirectional)`. Steps that don't resolve are left out (`check` reports them), and `n` is a Step's written position, so the numbers skip them.",
      input: z.object({
        id: z.string().min(1).describe("A View id, such as c1, c2/shop:checkout, c3/shop:cart or architecture:purchase"),
        expand: z.array(QualifiedId).optional().describe("Systems and Services to open, showing their children, as the viewer opens them"),
        collapse: z.array(QualifiedId).optional().describe("Boxes to close: Systems on the C2 Landscape, or boxes a Saved View opens"),
      }),
      output: ViewSummary.extend({
        direction: z.enum(["TB", "BT", "LR", "RL"]).optional(),
        environment: z.string().optional(),
        lens: BundleLens.optional(),
        nodes: z
          .array(
            z.object({
              id: z.string(),
              kind: z.enum([...ElementKind.options, "target", "deployment"]),
              name: z.string(),
              element: z.string().optional(),
              target: z.string().optional(),
              address: z.string().optional(),
              instances: BundleDeployment.shape.instances.optional(),
              parent: z.string().nullable(),
              collapsed: z.boolean(),
              external: z.boolean(),
              mark: z.object({ hit: z.boolean(), distance: z.number().optional(), side: z.enum(["origin", "upstream", "downstream"]).optional() }).optional(),
            }),
          )
          .optional(),
        edges: z.array(ViewEdgeOut).optional(),
        participants: z.array(z.string()).optional(),
        steps: z
          .array(
            z.object({
              n: z.number(),
              kind: z.enum(["call", "return", "event"]),
              from: z.string(),
              to: z.string(),
              relationship: BundleRelationship,
              interaction: Interaction,
              via: z.string().optional(),
              channel: z.string().optional(),
              description: z.string(),
              summary: z.string().optional(),
              fullDescription: z.string().optional(),
              note: z.string().optional(),
              path: z.array(z.object({ fragment: z.number(), operand: z.number() })),
            }),
          )
          .optional(),
        fragments: z
          .array(
            z.object({
              operator: z.enum(fragmentOperators as [FragmentOperator, ...FragmentOperator[]]),
              parent: z.number().optional(),
              operands: z.array(z.object({ when: z.string().optional(), else: z.literal(true).optional(), first: z.number().optional(), last: z.number().optional() })),
            }),
          )
          .optional(),
      }),
    },
    ({ id, expand, collapse }, { bundle }) => {
      const view = resolveView(bundle, id, { expand, collapse });
      if (!view) return notFound("View", id, listViews(bundle).map((v) => v.id));
      const saved = bundle.views.find((v) => v.id === view.id);
      if (view.kind === "dynamic") {
        return ok(
          { ...view, ...(saved && texts(saved)) },
          [
            `${view.title} (${view.id}): ${count(view.participants.length, "participant")}, ${count(view.steps.length, "Step")}.`,
            `Participants: ${view.participants.join(", ")}`,
            ...(view.steps.length ? ["Steps:", ...stepLines(view)] : []),
          ].join("\n"),
        );
      }
      return ok(
        { ...view, ...(saved && texts(saved)) },
        [
          `${view.title} (${view.id}): ${count(view.nodes.length, "node")}, ${count(view.edges.length, "edge")}.`,
          ...(view.lens ? [`Lens: ${describeLens(bundle, view.lens)}.`] : []),
          "Nodes:",
          ...view.nodes.map(nodeLine),
          ...(view.edges.length ? ["Edges:", ...view.edges.map(edgeLine)] : []),
        ].join("\n"),
      );
    },
  );
}

/** An edge in the drawn direction, with what it carries and its kind unless a call. */
function edgeLine(e: ViewEdge): string {
  const { from, to } = drawnEnds(e);
  const carries = e.connection ? `${e.connection.kind}${e.connection.description ? ` (${e.connection.description})` : ""}` : e.relationships.map(relationshipLabel).join("; ");
  const kind = e.kind === "call" ? "" : ` (${e.kind}${e.label ? `, ${e.label}` : ""})`;
  return `- ${from} → ${to}: ${carries}${kind}${e.lit ? " (lit)" : ""}`;
}
