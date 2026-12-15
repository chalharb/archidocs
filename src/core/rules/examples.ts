import type { Files } from "../files.ts";

export const base: Files = {
  "workspace.yaml": "teams:\n  core:\n    name: Core\nenvironments:\n  prod:\n    name: Production\n",
  "shop/project.yaml": "id: shop\nname: Shop\nowner: core\n",
};

export const withServices = (yaml: string, extra: Files = {}): Files => ({
  ...base,
  "shop/services.yaml": yaml,
  ...extra,
});

/** A Service, a Target it can run on, and `deployments` (a YAML list) in one Project file. */
export const withDeployments = (deployments: string, extra: Files = {}): Files =>
  withServices(`services:\n  web:\n    name: Web\n  checkout:\n    name: Checkout\n    components:\n      cart:\n        name: Cart\ntargets:\n  eks-prod:\n    name: EKS prod\n    kind: cluster\n    category: hosting\ndeployments:\n${deployments}`, extra);

/** A second Project for examples that reference across Projects. */
export const payments: Files = {
  "payments/project.yaml": "id: payments\nname: Payments\nowner: core\n",
  "payments/services.yaml": "services:\n  payments-api:\n    name: Payments API\n",
};

/** A Service with one Relationship, given as the YAML lines under `- `. */
export const relating = (fields: string, extra = "") =>
  withServices(`services:\n  web:\n    name: Web\n    relationships:\n      - ${fields.split("\n").join("\n        ")}\n${extra}`);

export const cart = "  cart:\n    name: Cart\n";
export const events = (type: string) => `  events:\n    name: Events\n    type: ${type}\n`;

/** Two Relationships from `web` to `cart`, with the given ids. */
export const twoToCart = (first: string, second: string) =>
  withServices(
    `services:\n  web:\n    name: Web\n    relationships:\n      - id: ${first}\n        to: cart\n      - id: ${second}\n        to: cart\n        description: Adds a gift card\n${cart}`,
  );

/**
 * A Dynamic View example: web calls cart; orders publishes `order-placed` on
 * the events broker, which mailer subscribes to. `views: dynamic:` is given
 * as the YAML under it, and `extra` adds fields to orders.
 */
export const scenario = (views: string, extra = "") =>
  withServices(
    `services:\n  web:\n    name: Web\n    relationships:\n      - to: cart\n  cart:\n    name: Cart\n    components:\n      cart-api:\n        name: Cart API\n  orders:\n    name: Orders\n${extra}${events("broker")}  mailer:\n    name: Mailer\n    relationships:\n      - to: orders\n        interaction: async\n        via: events\n        channel: order-placed\nviews:\n  dynamic:\n${views.replace(/^/gm, "    ")}\n`,
  );

/** A Saved View example: two Services, one with a Component, and `views: structural:` given as the YAML under it. */
export const viewing = (views: string, extra: Files = {}) =>
  withServices(
    `services:\n  web:\n    name: Web\n    relationships:\n      - to: cart\n  cart:\n    name: Cart\n    components:\n      cart-api:\n        name: Cart API\n  search:\n    name: Search\nviews:\n  structural:\n${views.replace(/^/gm, "    ")}\n`,
    extra,
  );

/** A Tour example: two Services, and a Tour `first-day` whose one Stop goes to `place`; `extra` adds files. */
export const touring = (place: string, extra: Files = {}) =>
  withServices(`services:\n  web:\n    name: Web\n    relationships:\n      - to: cart\n  cart:\n    name: Cart\ntours:\n  first-day:\n    title: Your first day\n    stops:\n      - place: "${place}"\n        say: Web calls Cart.\n`, extra);

/** An ADR file for examples: frontmatter lines, a `# ` title and a short body. */
export const adrText = (frontmatter: string, title = "Use Kafka for events") => `---\n${frontmatter}\n---\n\n# ${title}\n\nWe publish domain events on Kafka.\n`;

/** An ADR example: one Service, a Saved View, and the given files under `shop/adr/`. */
export const deciding = (adrs: Files): Files =>
  withServices(
    "services:\n  web:\n    name: Web\ntargets:\n  eks-prod:\n    name: EKS prod\n    kind: cluster\n    category: hosting\nviews:\n  structural:\n    front:\n      title: Front\n      level: c2\n",
    Object.fromEntries(Object.entries(adrs).map(([name, text]) => [`shop/adr/${name}`, text])),
  );

/** `count` Services as one-line YAML entries `<prefix>N: { name: <PREFIX>N }`, indented by `indent`, numbered from `from + 1`. */
export function numbered(count: number, prefix: string, indent: number, from = 0): string {
  return Array.from({ length: count }, (_, i) => `${" ".repeat(indent)}${prefix}${from + i + 1}: { name: ${prefix.toUpperCase()}${from + i + 1} }\n`).join("");
}
