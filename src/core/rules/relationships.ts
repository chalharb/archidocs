import type { RelationshipDecl } from "../model.ts";
import { Interaction } from "../../schema/workspace.ts";
import { cart, events, relating, twoToCart, withServices } from "./examples.ts";
import { ancestors, at, named } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

/** What to tell a non-async Relationship that has `via` or `channel`; async, which may have them, is null. Keyed by Interaction so a new value must pick a side. */
const BROKER_HINT: Record<Interaction, ((field: string) => string) | null> = {
  sync: (field) => `\`${field}\` is only for an async Relationship; add \`interaction: async\` or remove \`${field}\``,
  async: null,
  bidirectional: (field) => `\`${field}\` is only for an async Relationship; a bidirectional Relationship is a direct connection, so remove \`${field}\``,
};

export const relationshipsRules: RuleDefinition[] = [
  {
    id: "duplicate-relationship-id",
    severity: "error",
    area: "relationships",
    since: "1.0.0",
    summary: "A Relationship `id` repeats in a Project.",
    why: "A Relationship has an `id` so that a Dynamic View Step, or an agent, can say which of several Relationships between two Elements it means. Two Relationships with the same id can't be told apart.",
    fix: "Give one of the Relationships a different id.",
    related: ["ambiguous-step", "duplicate-id"],
    example: {
      failing: twoToCart("add-item", "add-item"),
      passing: twoToCart("add-item", "add-gift-card"),
    },
    check: ({ ws }) => {
      const seen = new Map<string, RelationshipDecl>();
      return ws.relationships.flatMap((r) => {
        const id = r.data.id;
        if (typeof id !== "string" || r.from.project.id === undefined) return [];
        const key = `${r.from.project.id}:${id}`;
        const first = seen.get(key);
        if (!first) {
          seen.set(key, r);
          return [];
        }
        return [{ ...at(r.file, [...r.path, "id"], `Relationship id "${id}" is already used in Project "${r.from.project.id}"`), duplicateOf: { file: first.file.path, line: first.line } }];
      });
    },
  },
  {
    id: "self-relationship",
    severity: "error",
    area: "relationships",
    since: "1.0.0",
    summary: "An Element has a Relationship to itself.",
    why: "A Relationship says that one Element depends on another. Pointed at itself, an Element would be its own upstream and downstream, which tells a reader nothing; it is usually a `to` that names the wrong id.",
    fix: "Point `to` at the Element depended on, or remove the Relationship.",
    related: ["ancestor-descendant-relationship"],
    example: {
      failing: relating("to: web", cart),
      passing: relating("to: cart", cart),
    },
    check: ({ providers }) =>
      providers().flatMap(({ r, to }) => (to === r.from ? [at(r.file, [...r.path, "to"], `${named(r.from)} has a Relationship to itself`)] : [])),
  },
  {
    id: "person-as-provider",
    severity: "error",
    area: "relationships",
    since: "1.0.0",
    summary: "The provider of a Relationship is a Person.",
    why: "A Relationship points from what depends to what is depended on, and a Person is only ever a consumer: it uses Systems, and nothing depends on it. Pointed at a Person, the Relationship runs backward, so impact answers upstream and downstream of it are wrong.",
    fix: "A Person is only ever a consumer: declare the Relationship under the Person, pointing at what it uses.",
    example: {
      failing: relating("to: shopper", "people:\n  shopper:\n    name: Shopper\n"),
      passing: withServices("services:\n  web:\n    name: Web\npeople:\n  shopper:\n    name: Shopper\n    relationships:\n      - to: web\n"),
    },
    check: ({ providers }) =>
      providers().flatMap(({ r, to }) =>
        to.kind === "person" ? [at(r.file, [...r.path, "to"], `${named(to)} can't be a provider; declare the Relationship under the Person instead`)] : [],
      ),
  },
  {
    id: "ancestor-descendant-relationship",
    severity: "error",
    area: "relationships",
    since: "1.0.0",
    summary: "An Element is linked to its own ancestor or descendant.",
    why: "A Component is part of its Service, and a Service part of its System; the nesting already says so. A Relationship between an Element and its own ancestor can't be drawn at the ancestor's level, where both ends are the same node.",
    fix: "Point `to` at an Element outside the consumer's own branch, such as a sibling.",
    related: ["self-relationship", "ancestor-descendant-participants"],
    example: {
      failing: withServices("services:\n  web:\n    name: Web\n    components:\n      web-ui:\n        name: Web UI\n        relationships:\n          - to: web\n"),
      passing: withServices(
        "services:\n  web:\n    name: Web\n    components:\n      web-ui:\n        name: Web UI\n        relationships:\n          - to: web-api\n      web-api:\n        name: Web API\n",
      ),
    },
    check: ({ providers }) =>
      providers().flatMap(({ r, to }) => {
        if (ancestors(r.from).includes(to)) return [at(r.file, [...r.path, "to"], `${named(r.from)} is inside ${named(to)}, so it can't have a Relationship to it`)];
        if (ancestors(to).includes(r.from)) return [at(r.file, [...r.path, "to"], `${named(to)} is inside ${named(r.from)}, so ${named(r.from)} can't have a Relationship to it`)];
        return [];
      }),
  },
  {
    id: "via-on-sync",
    severity: "error",
    area: "relationships",
    since: "1.0.0",
    summary: "`via` or `channel` on a sync or bidirectional Relationship.",
    why: "`via` and `channel` say which broker and channel carry a Publisher's events to a Subscriber. A sync Relationship is a call that waits for an answer, and a bidirectional one is a direct two-way connection; neither has a broker in it, so they would add a hop that isn't there to impact and path answers.",
    fix: "Set `interaction: async` if the Relationship runs through a broker, or remove `via` and `channel`. A bidirectional Relationship has no broker: remove them.",
    related: ["via-not-broker", "return-on-async"],
    example: {
      failing: relating("to: cart\nvia: events\nchannel: cart.updated", `${cart}${events("broker")}`),
      passing: relating("to: cart\ninteraction: async\nvia: events\nchannel: cart.updated", `${cart}${events("broker")}`),
    },
    check: ({ ws }) =>
      ws.relationships.flatMap((r) => {
        // `catch`, as Load does: a missing or invalid interaction reads as sync rather than crashing the check.
        const hint = BROKER_HINT[Interaction.catch("sync").parse(r.data.interaction)];
        if (hint === null) return [];
        return (["via", "channel"] as const).filter((field) => r.data[field] !== undefined).map((field) => at(r.file, [...r.path, field], hint(field), true));
      }),
  },
  {
    id: "via-not-broker",
    severity: "error",
    area: "relationships",
    since: "1.0.0",
    summary: "`via` names a Service that isn't `type: broker`.",
    why: "Impact and path answers count the `via` Service as a hop, and as something both sides depend on. That is true only of a broker: for any other Service it would claim that both sides depend on it when they don't.",
    fix: "Point `via` at a broker Service, or mark the Service `type: broker`.",
    related: ["via-on-sync", "wrong-kind"],
    example: {
      failing: relating("to: cart\ninteraction: async\nvia: events", `${cart}${events("app")}`),
      passing: relating("to: cart\ninteraction: async\nvia: events", `${cart}${events("broker")}`),
    },
    check: ({ resolvedRefs }) =>
      resolvedRefs().flatMap(({ r, field, resolved }) => {
        if (field !== "via" || !resolved.ok || resolved.element.kind !== "service") return [];
        const type = resolved.element.data.type ?? "app";
        return type === "broker" ? [] : [at(r.file, [...r.path, field], `\`via\` must name a broker Service, but ${named(resolved.element)} has type "${String(type)}"`)];
      }),
  },
];
