import type { DynamicProblem } from "../views/index.ts";
import { attachedNetworks, generatedViews, listViews, MAX_VIEW_NODES, parseViewId } from "../views/index.ts";
import { isEnvironmentLevel } from "../../schema/workspace.ts";
import type { TourDecl, ViewDecl } from "../model.ts";
import { ModelIndex } from "../model-index.ts";
import { asList, asRecord, qualify } from "../refs.ts";
import { qualifyAdr } from "../adr.ts";
import { didYouMean } from "../suggest.ts";
import { placeRefs, readStop, type PlaceProblem, type PlaceRef } from "../tours.ts";
import type { IssueDraft } from "../model.ts";
import type { RuleContext } from "./context.ts";
import { numbered, scenario, touring, viewing, withDeployments, withServices } from "./examples.ts";
import { at } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

/** A rule reporting one kind of Dynamic View problem, at the Step or participant it is about. */
const dynamicProblems = (rule: DynamicProblem["rule"]) => ({ views }: RuleContext) =>
  views().dynamic.flatMap(({ decl, resolution }) =>
    resolution.problems.filter((p) => p.rule === rule).map((p) => at(decl.file, [...decl.path, ...p.at], p.message)),
  );

/** Each Tour Stop with a `place` string, read as `readStop` reads it, with where to report it. */
const stops = ({ ws }: RuleContext) =>
  ws.tours.flatMap((t) =>
    asList(t.data.stops).flatMap((stop, i) => {
      const text = asRecord(stop).place;
      if (typeof text !== "string") return [];
      const read = readStop(text, (id) => qualify(id, t.project) ?? id, (id) => qualifyAdr(id, t.project) ?? id);
      const report = (message: string): IssueDraft => at(t.file, [...t.path, "stops", i, "place"], `Stop ${i + 1} of Tour "${t.id}" ${message}`);
      return [{ text, read, report }];
    }),
  );

const VIEW_FORMS = "`c1`, `c2`, `c2/<system>`, `c3/<service>`, `infrastructure/<environment>`, `networking/<environment>` or a Saved View's id";

const problemMessage = (text: string, p: PlaceProblem): string =>
  p.kind === "route"
    ? `has place "${text}", which isn't a viewer link: write \`#/view/<view-id>\`, with any query after a \`?\``
    : p.kind === "url"
      ? `has place "${text}", a whole URL: keep only the part from \`#\`, here "${p.hash}"`
      : p.kind === "view"
      ? `names View "${p.view}", which is no View id: use ${VIEW_FORMS}`
      : `has parameter "${p.name}", which the viewer doesn't read`;

const REF_NAMES: Record<PlaceRef["kind"], string> = { view: "View", element: "Element", team: "Team", adr: "ADR" };

/** A client Service holding a bidirectional Relationship to `orders`, for the `return-on-bidirectional` example. */
const CHAT = "  chat:\n    name: Chat\n    relationships:\n      - to: orders\n        interaction: bidirectional\n";

export const viewsRules: RuleDefinition[] = [
  {
    id: "oversized-view",
    severity: "warning",
    area: "views",
    since: "1.0.0",
    summary: `A View has more than ${MAX_VIEW_NODES} nodes, too many for a readable diagram. A Generated View is reported at its System or Service, or at \`workspace.yaml\` for the Landscapes; a Saved View at its id.`,
    why: `A View is a diagram for people to read. With more than ${MAX_VIEW_NODES} nodes the boxes and lines are too many to follow, so the View answers no question at a glance.`,
    fix: "Split the System, or group top-level Services and Systems, so each Generated View stays within the limit; narrow a Saved View's selectors or raise its `level`. The C2 Landscape opens every System, so it stays within the limit only while the Workspace's Systems, Services and Persons do.",
    related: ["empty-view"],
    example: {
      failing: withServices(`systems:\n  big:\n    name: Big\n    services:\n${numbered(MAX_VIEW_NODES, "s", 6)}`),
      passing: withServices(
        `systems:\n  big:\n    name: Big\n    services:\n${numbered(MAX_VIEW_NODES / 2 - 1, "s", 6)}  more:\n    name: More\n    services:\n${numbered(MAX_VIEW_NODES / 2 - 1, "s", 6, MAX_VIEW_NODES / 2)}`,
      ),
    },
    check: ({ ws, bundle, views }) => {
      const workspaceFile = ws.files.find((f) => f.role === "workspace");
      const generated = generatedViews(bundle)
        .filter((v) => v.nodes.length > MAX_VIEW_NODES)
        .flatMap((v) => {
          const ref = parseViewId(v.id);
          const focus = ref?.form === "focused" ? bundle.elements.find((e) => e.id === ref.element) : undefined;
          const where = focus ? focus.source : workspaceFile ? { file: workspaceFile.path, line: 1 } : undefined;
          if (!where) return [];
          return [{ file: where.file, line: where.line, message: `Generated View "${v.id}" has ${v.nodes.length} nodes, more than the ${MAX_VIEW_NODES} a diagram stays readable at` }];
        });
      const saved = views().saved
        .filter(({ resolution }) => resolution.view.nodes.length > MAX_VIEW_NODES)
        .map(({ decl, def, resolution }) => at(decl.file, decl.path, `Saved View "${def.id}" has ${resolution.view.nodes.length} nodes, more than the ${MAX_VIEW_NODES} a diagram stays readable at`, true));
      return [...generated, ...saved];
    },
  },
  {
    id: "duplicate-view-id",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "A Saved View id repeats in a Project, across files too.",
    why: "A Saved View is opened, exported and linked from ADRs by its Qualified id, such as `shop:front`. Only the first View with an id goes into the Workspace Bundle, so the second could never be opened.",
    fix: "Give one of the Views a different id.",
    related: ["duplicate-id"],
    example: {
      failing: viewing("front:\n  title: Front\n  level: c2", { "shop/more.yaml": "views:\n  structural:\n    front:\n      title: Front again\n      level: c2\n" }),
      passing: viewing("front:\n  title: Front\n  level: c2", { "shop/more.yaml": "views:\n  structural:\n    front-v2:\n      title: Front again\n      level: c2\n" }),
    },
    check: ({ ws }) => {
      const seen = new Map<string, ViewDecl>();
      return ws.views.flatMap((v) => {
        if (v.project.id === undefined || v.project.duplicateOf) return [];
        const key = `${v.project.id}:${v.id}`;
        const first = seen.get(key);
        if (!first) {
          seen.set(key, v);
          return [];
        }
        return [{ ...at(v.file, v.path, `View id "${v.id}" is already used in Project "${v.project.id}"`, true), duplicateOf: { file: first.file.path, line: first.line } }];
      });
    },
  },
  {
    id: "missing-step",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "A Dynamic View Step has no Relationship or derived edge between `from` and `to` (nor a `via` subscription of `to` to `from`), or the named `relationship` doesn't connect them.",
    why: "Each Step must follow a Relationship that exists in the Model, so a scenario can't show a call the architecture doesn't have. A Step with no Relationship behind it means the scenario is wrong or the Model is missing a Relationship.",
    fix: "Point the Step at two Elements a Relationship connects, declare the Relationship, or name one that connects them.",
    related: ["ambiguous-step", "return-without-relationship"],
    example: {
      failing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: cart, to: web }"),
      passing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: web, to: cart }"),
    },
    check: dynamicProblems("missing-step"),
  },
  {
    id: "ambiguous-step",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "Several Relationships match a Dynamic View Step (several between the pair, or both a call and an event) and no `relationship` names one.",
    why: "A Step takes its kind, a call or an event, and its default label from the Relationship it follows. When several Relationships match, Archidocs doesn't guess which one the scenario means.",
    fix: "Name the Relationship the Step takes with `relationship: <id>`.",
    related: ["missing-step", "duplicate-relationship-id"],
    example: {
      failing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: orders, to: mailer }", "    relationships:\n      - id: notify\n        to: mailer\n"),
      passing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: orders, to: mailer, relationship: notify }", "    relationships:\n      - id: notify\n        to: mailer\n"),
    },
    check: dynamicProblems("ambiguous-step"),
  },
  {
    id: "return-without-relationship",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "A Dynamic View return Step has no Relationship the other way, from its `to` to its `from`.",
    why: "A return Step is the provider's reply to a consumer, so it follows a Relationship the other way round: from its `to` to its `from`. With no such Relationship there is no call for it to be the reply to.",
    fix: "Turn the Step round, or remove `return: true` if it is a call of its own.",
    related: ["return-on-async", "missing-step"],
    example: {
      failing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: web, to: cart, return: true }"),
      passing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: web, to: cart }\n    - { from: cart, to: web, return: true }"),
    },
    check: dynamicProblems("return-without-relationship"),
  },
  {
    id: "return-on-async",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "A Dynamic View return Step resolves to an async Relationship, which has no reply.",
    why: "An async Relationship doesn't wait for an answer, so there is no reply to draw. If the other side calls back later, that is a Relationship of its own and belongs in the Model.",
    fix: "Remove the return Step, or model the callback as a Relationship of its own and add a Step for it.",
    related: ["return-without-relationship", "return-on-bidirectional", "via-on-sync"],
    example: {
      failing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: orders, to: mailer, return: true }"),
      passing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: orders, to: mailer }"),
    },
    check: dynamicProblems("return-on-async"),
  },
  {
    id: "return-on-bidirectional",
    severity: "error",
    area: "views",
    since: "1.7.0",
    summary: "A Dynamic View return Step resolves to a bidirectional Relationship, which has no reply.",
    why: "A bidirectional Relationship is a connection both ends send on, so a Step over it already goes either way. There is no call for a return to answer.",
    fix: "Remove `return: true`; a Step may go client to server or server to client over the Relationship.",
    related: ["return-on-async", "return-without-relationship"],
    example: {
      failing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: orders, to: chat, return: true }", CHAT),
      passing: scenario("purchase:\n  title: Purchase\n  steps:\n    - { from: orders, to: chat }", CHAT),
    },
    check: dynamicProblems("return-on-bidirectional"),
  },
  {
    id: "ancestor-descendant-participants",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "An Element and its own ancestor are both participants of a Dynamic View.",
    why: "A Dynamic View tells its scenario with each Element at one level. With a Service and one of its own Components both taking part, the same software appears twice in the sequence chart, and a reader can't tell which of the two a Step really reaches.",
    fix: "Tell the scenario at one level: use the ancestor throughout, or its descendants throughout.",
    related: ["ancestor-descendant-relationship", "missing-step"],
    example: {
      failing: scenario("purchase:\n  title: Purchase\n  participants: [cart]\n  steps:\n    - { from: web, to: cart-api }"),
      passing: scenario("purchase:\n  title: Purchase\n  participants: [cart]\n  steps:\n    - { from: web, to: cart }"),
    },
    check: dynamicProblems("ancestor-descendant-participants"),
  },
  {
    id: "target-outside-environment",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "A Saved Infrastructure or Networking View's `targets` entry has no Deployment in the View's `environment`, on it or on any Target inside it.",
    why: "An Infrastructure or Networking View shows one Environment. A Deployment Target with no Deployment in that Environment, on it or on any Target inside it, has nothing to show there; it usually means the wrong Target or the wrong Environment.",
    fix: "Remove the Target from `targets`, or point the View at the Environment that runs on it.",
    related: ["unknown-target", "unknown-environment", "empty-view"],
    example: {
      failing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n", {
        "shop/views.yaml": "targets:\n  eks-staging:\n    name: EKS staging\n    kind: cluster\n    category: hosting\nviews:\n  structural:\n    runtime:\n      title: Runtime\n      level: infrastructure\n      environment: prod\n      targets: [eks-staging]\n",
      }),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n", {
        "shop/views.yaml": "targets:\n  eks-staging:\n    name: EKS staging\n    kind: cluster\n    category: hosting\nviews:\n  structural:\n    runtime:\n      title: Runtime\n      level: infrastructure\n      environment: prod\n      targets: [eks-prod]\n",
      }),
    },
    check: ({ ws, bundle }) => {
      const model = new ModelIndex(bundle);
      return ws.views.flatMap((v) => {
        const env = v.data.environment;
        const networking = v.data.level === "networking";
        if (!isEnvironmentLevel(v.data.level) || typeof env !== "string" || !ws.environments.some((e) => e.id === env)) return [];
        return asList(v.data.targets).flatMap((ref, i) => {
          const id = qualify(ref, v.project);
          if (id === undefined || !model.targetById.has(id)) return [];
          const hosts = bundle.deployments.some((d) => d.environment === env && (networking ? attachedNetworks(model, d) : [d.target]).some((t) => model.ancestry(t).includes(id)));
          return hosts ? [] : [at(v.file, [...v.path, "targets", i], `Deployment Target "${id}" has no Deployment in Environment "${env}"`)];
        });
      });
    },
  },
  {
    id: "bad-expand",
    severity: "error",
    area: "views",
    since: "1.0.0",
    summary: "A Saved View's `expand` or `collapse` id is not a node of the View once collapsed to its `level`, or has no children.",
    why: "`expand` and `collapse` open or close single Elements once the View is collapsed to its `level`. An id that isn't a node of the View, or has no children, can't be opened or closed, so the View doesn't show what its author meant.",
    fix: "Remove the id, include the Element in the View, or name an Element that has children.",
    related: ["unknown-element"],
    example: {
      failing: viewing("front:\n  title: Front\n  level: c2\n  include: [web]\n  expand: [web]"),
      passing: viewing("front:\n  title: Front\n  level: c2\n  include: [web, cart]\n  expand: [cart]"),
    },
    check: ({ bundle, views }) => {
      const known = new Set(bundle.elements.map((e) => e.id));
      return views().saved.flatMap(({ decl, resolution }) =>
        resolution.badExpand
          .filter((b) => known.has(b.id))
          .map((b) => at(decl.file, [...decl.path, b.field, b.index], `Can't ${b.field} "${b.id}": ${b.reason === "no-children" ? "it has no children" : "it is not in the View"}`)),
      );
    },
  },
  {
    id: "empty-view",
    severity: "warning",
    area: "views",
    since: "1.0.0",
    summary: "A Saved View resolves to no nodes.",
    why: "A Saved View that selects nothing draws an empty diagram, which answers no question. It usually means the selectors no longer match the Model.",
    fix: "Correct the selectors so they name Elements, or remove the View.",
    related: ["unresolved-path", "oversized-view"],
    example: {
      failing: viewing("front:\n  title: Front\n  level: c2\n  include: [{ tag: storefront }]"),
      passing: withServices("services:\n  web:\n    name: Web\n    tags: [storefront]\nviews:\n  structural:\n    front:\n      title: Front\n      level: c2\n      include: [{ tag: storefront }]\n"),
    },
    check: ({ views }) =>
      views().saved
        .filter(({ resolution }) => resolution.view.nodes.length === 0)
        .map(({ decl, def }) => at(decl.file, decl.path, `Saved View "${def.id}" resolves to no nodes`, true)),
  },
  {
    id: "invalid-stop-place",
    severity: "error",
    area: "views",
    since: "1.8.0",
    summary: "A Tour Stop's `place` is not a link the viewer reads: it doesn't start `#/view/`, its View id has none of the View id forms, or it has a query parameter the viewer doesn't know.",
    why: "A Stop takes the reader to its place. A place the viewer can't read lands them somewhere else, usually the C1 Landscape, while the note describes a screen they can't see.",
    fix: "Copy the link from the viewer's location bar, or write a View id such as `c2` or `c2/<system>`. The parameters the viewer reads are in the viewer URL reference.",
    related: ["unknown-stop-place"],
    example: {
      failing: touring("#/view/c2?select=cart"),
      passing: touring("#/view/c2?sel=cart"),
    },
    check: (ctx) => stops(ctx).flatMap(({ text, read, report }) => ("problem" in read ? [report(problemMessage(text, read.problem))] : [])),
  },
  {
    id: "unknown-stop-place",
    severity: "error",
    area: "views",
    since: "1.8.0",
    summary: "A Tour Stop's `place` names a View, Element, Team or ADR the Workspace doesn't have.",
    why: "A Stop's note describes what its place shows. When the View or the Element it selects is gone, the reader lands on a screen that doesn't show what the note says. It is nearly always a misspelled or renamed id, so `check` suggests the nearest one.",
    fix: "Use the id of a View, Element, Team or ADR that exists. Ids in a place are written bare for the Tour's own Project, or as `project:id`; a link copied from the viewer is already qualified.",
    related: ["invalid-stop-place", "unknown-element"],
    example: {
      failing: touring("#/view/c2?sel=crat"),
      passing: touring("#/view/c2?sel=cart"),
    },
    check: (ctx) => {
      const { bundle } = ctx;
      const known: Record<PlaceRef["kind"], string[]> = {
        view: listViews(bundle).map((v) => v.id),
        element: [...bundle.elements.map((e) => e.id), ...bundle.targets.map((t) => t.id)],
        team: bundle.teams.map((t) => t.id),
        adr: bundle.adrs.map((a) => a.id),
      };
      return stops(ctx).flatMap(({ read, report }) =>
        "place" in read
          ? placeRefs(read.place)
              .filter(({ kind, id }) => !known[kind].includes(id))
              // Only ids of the same shape are suggested: `c2` is a prefix of every `c2/<system>`.
              .map(({ kind, id }) => report(`names unknown ${REF_NAMES[kind]} "${id}"${didYouMean(id, known[kind].filter((k) => k.includes("/") === id.includes("/")))}`))
          : [],
      );
    },
  },
  {
    id: "duplicate-tour-id",
    severity: "error",
    area: "views",
    since: "1.8.0",
    summary: "A Tour id repeats in a Project, across files too.",
    why: "A Tour is played and linked by its Qualified id, such as `shop:first-day`. Only the first Tour with an id goes into the Workspace Bundle, so the second could never be played.",
    fix: "Give one of the Tours a different id.",
    related: ["duplicate-view-id"],
    example: {
      failing: touring("c2", { "shop/more.yaml": "tours:\n  first-day:\n    title: Day one again\n    stops:\n      - place: c1\n        say: Everything.\n" }),
      passing: touring("c2", { "shop/more.yaml": "tours:\n  first-week:\n    title: Your first week\n    stops:\n      - place: c1\n        say: Everything.\n" }),
    },
    check: ({ ws }) => {
      const seen = new Map<string, TourDecl>();
      return ws.tours.flatMap((t) => {
        if (t.project.id === undefined || t.project.duplicateOf) return [];
        const key = `${t.project.id}:${t.id}`;
        const first = seen.get(key);
        if (!first) {
          seen.set(key, t);
          return [];
        }
        return [{ ...at(t.file, t.path, `Tour id "${t.id}" is already used in Project "${t.project.id}"`, true), duplicateOf: { file: first.file.path, line: first.line } }];
      });
    },
  },
  {
    id: "unresolved-path",
    severity: "warning",
    area: "views",
    since: "1.0.0",
    summary: "A Saved View's path selector, or path Lens, finds no path between its two Elements.",
    why: "A path selector or path Lens is there to show how one Element reaches another, and with no path between the two it adds nothing to the View. It is a warning, not an error, because a Model edit can legitimately break the path.",
    fix: "Check the Relationships between the two Elements, or raise `paths`; remove the selector if the path is gone for good.",
    related: ["empty-view"],
    example: {
      failing: viewing("front:\n  title: Front\n  level: c2\n  include: [{ from: web, to: search }]"),
      passing: viewing("front:\n  title: Front\n  level: c2\n  include: [{ from: web, to: cart }]"),
    },
    check: ({ views }) =>
      views().saved.flatMap(({ decl, resolution }) =>
        resolution.unresolvedPaths.map((u) => at(decl.file, [...decl.path, ...u.at], `No path between "${u.from}" and "${u.to}"`)),
      ),
  },
];
