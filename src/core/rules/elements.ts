import { Id, parentKindOf, type ElementKind } from "../../schema/workspace.ts";
import type { ElementDecl, IssueDraft } from "../model.ts";
import { qualified, qualify } from "../refs.ts";
import { byPosition } from "../sort.ts";
import { didYouMean } from "../suggest.ts";
import { withDeployments, withServices } from "./examples.ts";
import { ancestors, at, kindName, named, qualifiedIds, unknownIn } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

/** Where each kind belongs, said when it is nested somewhere it can't be. */
const belongs: Record<ElementKind, string> = {
  person: "a Person is declared only at the top level, under `people`",
  system: "Systems don't nest; declare it at the top level, under `systems`",
  service: "a Service goes inside a System, or at the top level",
  component: "a Component goes inside a Service",
};

/** The `in:` an Element names, if it is a usable id. */
const inRef = (e: ElementDecl): string | undefined => (Id.safeParse(e.data.in).success ? (e.data.in as string) : undefined);

export const elementsRules: RuleDefinition[] = [
  {
    id: "duplicate-id",
    severity: "error",
    area: "elements",
    since: "1.0.0",
    summary: "An Element or Deployment Target id is declared twice in a Project, across files too, whatever its kind or nesting.",
    why: "A reference such as `to: web` has to name one thing. Ids are unique across the whole Project, whatever the kind or nesting, so moving an Element under another parent never changes its id.",
    fix: "Rename one of the Elements or Targets, or remove the second declaration.",
    related: ["duplicate-relationship-id", "duplicate-view-id", "duplicate-project-id"],
    example: {
      failing: withServices("services:\n  web:\n    name: Web\n", { "shop/more.yaml": "services:\n  web:\n    name: Web v2\n" }),
      passing: withServices("services:\n  web:\n    name: Web\n", { "shop/more.yaml": "services:\n  web-v2:\n    name: Web v2\n" }),
    },
    check: ({ ws }) => {
      const seen = new Map<string, { file: string; line: number }>();
      const issues: IssueDraft[] = [];
      const decls = [...ws.elements, ...ws.targets].sort(byPosition);
      for (const e of decls) {
        if (e.project.duplicateOf || e.project.id === undefined) continue;
        const key = `${e.project.id}:${e.id}`;
        const first = seen.get(key);
        if (first) {
          issues.push({ ...at(e.file, e.path, `Id "${e.id}" is already declared in Project "${e.project.id}"`, true), duplicateOf: first });
        } else {
          seen.set(key, { file: e.file.path, line: e.line });
        }
      }
      return issues;
    },
  },
  {
    id: "invalid-nesting",
    severity: "error",
    area: "elements",
    since: "1.0.0",
    summary: "System > Service > Component is broken, by nesting or `in:`.",
    why: "Every View shows the Model at a level: Systems at C1, Services at C2, Components at C3. That depends on the nesting System > Service > Component: a Component directly inside a System has no Service to be drawn in.",
    fix: "Move the Element under a parent of the right kind (a Service under a System, a Component under a Service), or point `in:` at one.",
    related: ["external-with-components", "unknown-element"],
    example: {
      failing: withServices("systems:\n  checkout:\n    name: Checkout\n    components:\n      cart-api:\n        name: Cart API\n"),
      passing: withServices(
        "systems:\n  checkout:\n    name: Checkout\n    services:\n      cart:\n        name: Cart\n        components:\n          cart-api:\n            name: Cart API\n",
      ),
    },
    check: ({ ws }) =>
      ws.elements.flatMap((e): IssueDraft[] => {
        const ref = inRef(e);
        if (e.nestedIn) {
          const issues: IssueDraft[] = [];
          if (parentKindOf[e.kind] !== e.nestedIn.kind) issues.push(at(e.file, e.path, `${named(e)} can't sit inside ${named(e.nestedIn)}; ${belongs[e.kind]}`, true));
          if (ref !== undefined) issues.push(at(e.file, [...e.path, "in"], `${named(e)} is nested under ${named(e.nestedIn)} and also names \`in: ${ref}\`; remove \`in:\``));
          return issues;
        }
        if (e.parent && parentKindOf[e.kind] !== e.parent.kind) {
          return [at(e.file, [...e.path, "in"], `${named(e)} can't sit inside ${named(e.parent)}; \`in:\` must name a ${kindName[parentKindOf[e.kind]!]}`)];
        }
        if (e.kind === "component" && ref === undefined) {
          return [at(e.file, e.path, `${named(e)} has no parent; nest it under a Service or add \`in: <service>\``, true)];
        }
        return [];
      }),
  },
  {
    id: "external-with-components",
    severity: "error",
    area: "elements",
    since: "1.0.0",
    summary: "An External System or Service declares Components.",
    why: "An External System or Service runs outside the organization, and you can't see inside it. Components declared there would describe software that its Owner, the Team accountable for the integration, doesn't run and can't check.",
    fix: "Remove the Components, or drop `external` if the organization runs the Element itself.",
    related: ["invalid-nesting"],
    example: {
      failing: withServices("services:\n  stripe:\n    name: Stripe\n    external: true\n    components:\n      stripe-sdk:\n        name: Stripe SDK\n"),
      passing: withServices("services:\n  stripe:\n    name: Stripe\n    external: true\n"),
    },
    check: ({ ws }) =>
      ws.elements
        .filter((e) => e.kind === "component")
        .flatMap((e) => {
          const p = ancestors(e).find((a) => a.data.external === true && (a.kind === "service" || a.kind === "system"));
          return p ? [at(e.file, e.path, `${named(e)} is inside External ${named(p)}; an External Element can't contain declared Components`, true)] : [];
        }),
  },
  {
    id: "unknown-element",
    severity: "error",
    area: "elements",
    since: "1.0.0",
    summary: "A reference names no Element: in `to`, `via`, `in`, a Deployment's `service`, or a Saved View's selectors, `expand`, `collapse` or Lens.",
    why: "A reference that names no Element leaves something hanging: a Relationship with no provider, a Deployment with no Service, a Saved View that selects nothing. It is nearly always a misspelled id, so `check` suggests the nearest one.",
    fix: "Use the id of an Element declared in the Project, or declare it.",
    related: ["unknown-project", "wrong-kind", "unknown-target", "unknown-adr-link"],
    example: {
      failing: withServices("systems:\n  checkout:\n    name: Checkout\n", { "shop/cart.yaml": "services:\n  cart:\n    name: Cart\n    in: chekout\n" }),
      passing: withServices("systems:\n  checkout:\n    name: Checkout\n", { "shop/cart.yaml": "services:\n  cart:\n    name: Cart\n    in: checkout\n" }),
    },
    check: ({ ws, elementRefs }) => {
      const projectName = (e: ElementDecl) => e.project.id ?? e.project.folder;
      const parents = ws.elements.flatMap((e) => {
        const ref = inRef(e);
        if (ref === undefined || e.nestedIn || e.parent) return [];
        const ids = ws.elements.filter((o) => o.project === e.project).map((o) => o.id);
        return [at(e.file, [...e.path, "in"], `Unknown Element "${ref}" in Project "${projectName(e)}"${didYouMean(ref, ids)}`)];
      });
      const references = elementRefs().flatMap(({ file, path, project, resolved }) => {
        if (resolved.ok || resolved.reason !== "unknown-element") return [];
        const own = resolved.project === project;
        const ids = ws.elements.filter((o) => o.project === resolved.project).map((o) => (own ? o.id : qualified(o)));
        const input = own ? resolved.id : `${resolved.project.id}:${resolved.id}`;
        return [at(file, path, `Unknown Element "${resolved.id}" in Project "${resolved.project.id}"${didYouMean(input, ids)}`)];
      });
      const deployments = ws.deployments.flatMap((d) => {
        const ref = qualify(d.data.service, d.project);
        if (ref === undefined || d.service || qualifiedIds(ws.targets).has(ref)) return [];
        if (ws.projectsAlone && !ws.projects.some((p) => p.id === ref.slice(0, ref.indexOf(":")))) return [];
        return [at(d.file, [...d.path, "service"], unknownIn("Element", ref, ws.elements))];
      });
      return [...parents, ...references, ...deployments];
    },
  },
  {
    id: "wrong-kind",
    severity: "error",
    area: "elements",
    since: "1.0.0",
    summary: "An id resolves to a kind the field doesn't accept, such as a Deployment's `service` naming a Component or System, or a Relationship's `via` naming something other than a Service.",
    why: "Some fields take one kind only. Only a Service is deployed, because Systems and Components run as part of their Services, and only a Service can be the broker an async Relationship runs through.",
    fix: "Point the field at an id of the kind it accepts: a Deployment's `service` and a Relationship's `via` each name a Service.",
    related: ["unknown-element", "via-not-broker", "unknown-target"],
    example: {
      failing: withDeployments("  - { service: cart, environment: prod, target: eks-prod }\n"),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n"),
    },
    check: ({ ws, resolvedRefs }) => {
      const targets = qualifiedIds(ws.targets);
      const deployments = ws.deployments.flatMap((d) => {
        const ref = qualify(d.data.service, d.project);
        if (ref === undefined) return [];
        const kind = d.service ? (d.service.kind === "service" ? undefined : kindName[d.service.kind]) : targets.has(ref) ? "Deployment Target" : undefined;
        return kind ? [at(d.file, [...d.path, "service"], `A Deployment's \`service\` must name a Service, but "${ref}" is a ${kind}`)] : [];
      });
      const vias = resolvedRefs().flatMap(({ r, field, ref, resolved }) =>
        field === "via" && resolved.ok && resolved.element.kind !== "service"
          ? [at(r.file, [...r.path, field], `\`via\` must name a broker Service, but "${ref}" is a ${kindName[resolved.element.kind]}`)]
          : [],
      );
      return [...deployments, ...vias];
    },
  },
];
