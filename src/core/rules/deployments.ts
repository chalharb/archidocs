import type { BundleTarget } from "../../schema/bundle.ts";
import type { IssueDraft, LoadedWorkspace } from "../model.ts";
import { asList, asRecord, indexByQualifiedId, qualify } from "../refs.ts";
import { didYouMean } from "../suggest.ts";
import { withDeployments, withServices } from "./examples.ts";
import { at, qualifiedIds, unknownIn, wellFormedButUnknown } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

/** What each category may nest in. Anything else is `invalid-target-nesting`. */
const nestsIn: Record<BundleTarget["category"], readonly BundleTarget["category"][]> = {
  location: ["location"],
  network: ["location", "network"],
  hosting: ["location", "hosting", "network"],
};

const isCategory = (c: unknown): c is BundleTarget["category"] => typeof c === "string" && Object.hasOwn(nestsIn, c);

/** The Target fields only one category takes. */
const fieldCategory = { size: "hosting", os: "hosting", scaling: "hosting", address: "network", connections: "network" } as const;

/** An issue at each of `fields` a Target has when its category isn't the one that takes the field. */
const misplaced = (ws: LoadedWorkspace, fields: (keyof typeof fieldCategory)[], message: (id: string, field: string, category: string) => string): IssueDraft[] =>
  ws.targets.flatMap((t) => {
    const category = t.data.category;
    if (typeof category !== "string") return [];
    return fields.filter((f) => t.data[f] !== undefined && category !== fieldCategory[f]).map((f) => at(t.file, [...t.path, f], message(t.id, f, category), true));
  });

export const deploymentsRules: RuleDefinition[] = [
  {
    id: "duplicate-deployment",
    severity: "error",
    area: "deployments",
    since: "1.0.0",
    summary: "The same Service, Environment and Target appear twice.",
    why: "A Deployment is one Service in one Environment on one Deployment Target, and those three name it: it has no id of its own. A second one with the same three could carry a different `url`, with nothing to say which is right.",
    fix: "Remove the second Deployment, or merge its `url` and `endpoints` into the first.",
    example: {
      failing: withDeployments(
        "  - { service: web, environment: prod, target: eks-prod, url: https://shop.example.com }\n",
        { "shop/more.yaml": "deployments:\n  - { service: web, environment: prod, target: eks-prod, url: https://www.shop.example.com }\n" },
      ),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod, url: https://shop.example.com }\n"),
    },
    check: ({ ws }) => {
      const seen = new Map<string, { file: string; line: number }>();
      const issues: IssueDraft[] = [];
      for (const d of ws.deployments) {
        const service = qualify(d.data.service, d.project);
        const target = qualify(d.data.target, d.project);
        const environment = d.data.environment;
        if (service === undefined || target === undefined || typeof environment !== "string" || d.project.duplicateOf) continue;
        const key = `${service}\0${environment}\0${target}`;
        const first = seen.get(key);
        if (first) {
          issues.push({ file: d.file.path, line: d.line, column: d.column, message: `Service "${service}" is already deployed to "${target}" in Environment "${environment}"`, duplicateOf: first });
        } else {
          seen.set(key, { file: d.file.path, line: d.line });
        }
      }
      return issues;
    },
  },
  {
    id: "invalid-target-nesting",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Deployment Target is nested in one its `category` doesn't allow.",
    why: "The Networking and Infrastructure Views each draw one category of Target, and relies on the nesting to place them: a network inside a hosting plan, or a location inside a network, has no sensible place in any of them.",
    fix: "Nest a `location` only in a `location`, a `network` in a `location` or a `network`, and a `hosting` Target in a `location`, a `hosting` Target or a `network`; or move the Target to where it may nest.",
    related: ["unknown-target"],
    example: {
      failing: withServices("targets:\n  eks-prod:\n    name: EKS prod\n    category: hosting\n    kind: cluster\n    targets:\n      vnet:\n        name: VNet\n        category: network\n        kind: network\n"),
      passing: withServices("targets:\n  eu:\n    name: EU\n    category: location\n    kind: region\n    targets:\n      vnet:\n        name: VNet\n        category: network\n        kind: network\n"),
    },
    check: ({ ws }) =>
      ws.targets.flatMap((t) => {
        const category = t.data.category;
        const parent = t.parent?.data.category;
        if (!isCategory(category) || !isCategory(parent) || nestsIn[category].includes(parent)) return [];
        return [at(t.file, t.path, `Deployment Target "${t.id}" is a ${category} Target, which cannot be nested in "${t.parent!.id}", a ${parent} Target. A ${category} Target nests in ${nestsIn[category].map((c) => `a ${c}`).join(" or ")} Target`, true)];
      }),
  },
  {
    id: "hosting-field-on-wrong-category",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Deployment Target that isn't a Hosting Target has `size`, `os` or `scaling`.",
    why: "Size, OS and scaling describe capacity a Service runs on, which only a `hosting` Target has. On a location or a network they would never be drawn, and read as if the place itself scaled.",
    fix: "Move the field to the `hosting` Target it describes, or remove it.",
    related: ["invalid-target-nesting", "target-not-hosting"],
    example: {
      failing: withServices("targets:\n  eu:\n    name: EU\n    category: location\n    kind: region\n    size: P1v3\n"),
      passing: withServices("targets:\n  plan:\n    name: Plan\n    category: hosting\n    kind: plan\n    size: P1v3\n"),
    },
    check: ({ ws }) => misplaced(ws, ["size", "os", "scaling"], (id, f, category) => `Invalid value for "${f}": only a hosting Target takes it, and "${id}" is a ${category} Target`),
  },
  {
    id: "target-not-hosting",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Deployment's `target` is not a Hosting Target.",
    why: "A Deployment says what runs the Service. A location or a network is a place, not something that runs it, so a Deployment placed there would sit in no Infrastructure View.",
    fix: "Point `target` at the `hosting` Target that runs the Service. A subnet it is attached to goes in `networks`.",
    related: ["unknown-target", "hosting-field-on-wrong-category"],
    example: {
      failing: withDeployments("  - { service: web, environment: prod, target: eu }\n", {
        "shop/targets.yaml": "targets:\n  eu:\n    name: EU\n    category: location\n    kind: region\n",
      }),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n"),
    },
    check: ({ ws }) =>
      ws.deployments.flatMap((d) => {
        const category = d.target?.data.category;
        return d.target && typeof category === "string" && category !== "hosting"
          ? [at(d.file, [...d.path, "target"], `Deployment of "${d.data.service}" runs on "${qualify(d.data.target, d.project)}", a ${category} Target. A Deployment's target must be a hosting Target`)]
          : [];
      }),
  },
  {
    id: "address-on-non-network",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Deployment Target that is not a `network` Target has an `address`.",
    why: "An `address` is the CIDR range of a network or subnet, and the Networking View prints it in that Target's box. On a location or a hosting Target it describes nothing, and no View would show it.",
    fix: "Remove the `address`, or change the Target's `category` to `network` if it is one.",
    related: ["invalid-target-nesting"],
    example: {
      failing: withServices("targets:\n  eu:\n    name: EU\n    category: location\n    kind: region\n    address: 10.0.0.0/16\n"),
      passing: withServices("targets:\n  vnet:\n    name: VNet\n    category: network\n    kind: network\n    address: 10.0.0.0/16\n"),
    },
    check: ({ ws }) => misplaced(ws, ["address"], (id, _, category) => `Deployment Target "${id}" is a ${category} Target; only a network Target has an \`address\``),
  },
  {
    id: "invalid-network",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Deployment's `networks` names a Target that is not a `network` Target, or names one twice.",
    why: "`networks` says which subnets a Deployment is attached to, and the Networking View draws the Deployment inside each. A hosting Target or a location is not a place on a network, and a repeat would draw the Deployment twice in one subnet.",
    fix: "List each Network Target once, or remove the entry; put the Target a Deployment runs on in `target`.",
    related: ["unknown-target", "invalid-target-nesting"],
    example: {
      failing: withDeployments("  - { service: web, environment: prod, target: eks-prod, networks: [eks-prod] }\n"),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod, networks: [snet] }\n", {
        "shop/net.yaml": "targets:\n  snet:\n    name: Subnet\n    category: network\n    kind: subnet\n",
      }),
    },
    check: ({ ws }) =>
      ws.deployments.flatMap((d) => {
        const seen = new Set<string>();
        return asList(d.data.networks).flatMap((ref, i) => {
          const id = qualify(ref, d.project) ?? "";
          const target = d.networks?.find((t) => id === `${t.project.id}:${t.id}`);
          if (!target) return [];
          const category = target.data.category;
          if (typeof category === "string" && category !== "network") {
            return [at(d.file, [...d.path, "networks", i], `Deployment Target "${id}" is a ${category} Target, not a Network Target; \`networks\` lists Network Targets`)];
          }
          if (seen.has(id)) return [at(d.file, [...d.path, "networks", i], `Network Target "${id}" is listed twice in \`networks\``)];
          seen.add(id);
          return [];
        });
      }),
  },
  {
    id: "connections-on-non-network",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Deployment Target that is not a `network` Target has `connections`.",
    why: "A Network Connection is a line between two networks in the Networking View. A location or a hosting Target is not on that View as a network, so its connections would never be drawn.",
    fix: "Remove the `connections`, or change the Target's `category` to `network` if it is one.",
    related: ["invalid-connection", "address-on-non-network"],
    example: {
      failing: withServices("targets:\n  eu:\n    name: EU\n    category: location\n    kind: region\n    connections:\n      - { to: vnet, kind: peering }\n  vnet:\n    name: VNet\n    category: network\n    kind: network\n"),
      passing: withServices("targets:\n  vnet-eu:\n    name: VNet EU\n    category: network\n    kind: network\n    connections:\n      - { to: vnet, kind: peering }\n  vnet:\n    name: VNet\n    category: network\n    kind: network\n"),
    },
    check: ({ ws }) => misplaced(ws, ["connections"], (id, _, category) => `Deployment Target "${id}" is a ${category} Target; only a network Target has \`connections\``),
  },
  {
    id: "invalid-connection",
    severity: "error",
    area: "deployments",
    since: "1.7.0",
    summary: "A Network Connection's `to` names a Target that is not a `network` Target, or the Target that declares it.",
    why: "A Network Connection joins two networks, and the Networking View draws it as a line between them. A hosting Target or a location is not one end of a network link, and a network joined to itself draws a loop that says nothing.",
    fix: "Point `to` at another Network Target, or remove the connection.",
    related: ["unknown-target", "connections-on-non-network"],
    example: {
      failing: withServices("targets:\n  vnet:\n    name: VNet\n    category: network\n    kind: network\n    connections:\n      - { to: eks-prod, kind: peering }\n  eks-prod:\n    name: EKS prod\n    category: hosting\n    kind: cluster\n"),
      passing: withServices("targets:\n  vnet:\n    name: VNet\n    category: network\n    kind: network\n    connections:\n      - { to: vnet-2, kind: peering }\n  vnet-2:\n    name: VNet 2\n    category: network\n    kind: network\n"),
    },
    check: ({ ws }) => {
      const targets = indexByQualifiedId(ws.targets);
      return ws.targets.flatMap((t) =>
        asList(t.data.connections).flatMap((c, i) => {
          const id = qualify(asRecord(c).to, t.project);
          const where = [...t.path, "connections", i, "to"];
          if (id !== undefined && id === `${t.project.id}:${t.id}`) return [at(t.file, where, `Deployment Target "${id}" has a connection to itself; \`connections\` join two Network Targets`)];
          const category = id === undefined ? undefined : targets.get(id)?.data.category;
          if (typeof category !== "string" || category === "network") return [];
          return [at(t.file, where, `Deployment Target "${id}" is a ${category} Target, not a Network Target; \`connections\` join Network Targets`)];
        }),
      );
    },
  },
  {
    id: "unknown-environment",
    severity: "error",
    area: "deployments",
    since: "1.0.0",
    summary: "A Deployment, or a Saved Infrastructure or Networking View, names no Environment.",
    why: "Environments are defined once, in `workspace.yaml`, so `prod` means the same thing in every Project. A Deployment that says `production` when the Environment is `prod` belongs to no Environment, and nobody asking where the Service runs in `prod` will find it.",
    fix: "Use the id of an Environment defined in `workspace.yaml`, or define the Environment there.",
    related: ["unknown-target", "target-outside-environment", "definition-outside-workspace"],
    example: {
      failing: withDeployments("  - { service: web, environment: production, target: eks-prod }\n"),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n"),
    },
    check: ({ ws }) => {
      const environments = new Set(ws.environments.map((e) => e.id));
      const unknown = wellFormedButUnknown(environments);
      return [...ws.deployments, ...ws.views].flatMap((d) => {
        const env = d.data.environment;
        return unknown(env) ? [at(d.file, [...d.path, "environment"], `Unknown Environment "${env}"${didYouMean(env, environments)}`)] : [];
      });
    },
  },
  {
    id: "unknown-target",
    severity: "error",
    area: "deployments",
    since: "1.0.0",
    summary: "A Deployment, its `networks`, a Network Connection's `to`, or a Saved Infrastructure or Networking View's `targets`, names no Deployment Target.",
    why: "A Deployment says where a Service runs. If its `target` names no Deployment Target, the Deployment has nowhere to be placed in an Infrastructure View; a Saved Infrastructure or Networking View that names one narrows to a Target that doesn't exist.",
    fix: "Use the id of a Target declared in the Project, or `project:id` for one declared in another Project.",
    related: ["unknown-environment", "target-outside-environment", "wrong-kind"],
    example: {
      failing: withDeployments("  - { service: web, environment: prod, target: eks-prd }\n"),
      passing: withDeployments("  - { service: web, environment: prod, target: eks-prod }\n"),
    },
    check: ({ ws }) => {
      const known = qualifiedIds(ws.targets);
      const deployments = ws.deployments.flatMap((d) => {
        const ref = qualify(d.data.target, d.project);
        if (ref === undefined || d.target) return [];
        return [at(d.file, [...d.path, "target"], unknownIn("Deployment Target", ref, ws.targets))];
      });
      const views = ws.views.flatMap((v) =>
        asList(v.data.targets).flatMap((target, i) => {
          const ref = qualify(target, v.project);
          return ref === undefined || known.has(ref) ? [] : [at(v.file, [...v.path, "targets", i], unknownIn("Deployment Target", ref, ws.targets))];
        }),
      );
      const networks = ws.deployments.flatMap((d) =>
        asList(d.data.networks).flatMap((target, i) => {
          const ref = qualify(target, d.project);
          return ref === undefined || known.has(ref) ? [] : [at(d.file, [...d.path, "networks", i], unknownIn("Deployment Target", ref, ws.targets))];
        }),
      );
      const connections = ws.targets.flatMap((t) =>
        asList(t.data.connections).flatMap((c, i) => {
          const ref = qualify(asRecord(c).to, t.project);
          return ref === undefined || known.has(ref) ? [] : [at(t.file, [...t.path, "connections", i, "to"], unknownIn("Deployment Target", ref, ws.targets))];
        }),
      );
      return [...deployments, ...networks, ...connections, ...views];
    },
  },
];
