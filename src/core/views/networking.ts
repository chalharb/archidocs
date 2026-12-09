import type { Bundle } from "../../schema/bundle.ts";
import type { ModelIndex } from "../model-index.ts";
import { cmp } from "../sort.ts";
import { isScaled, type DeploymentScope } from "./deployment.ts";
import type { ResolvedView, ViewEdge, ViewNode } from "./types.ts";

/** What a Networking View draws: the Deployments `deployed` and `keep` accept, in the Network Targets `network` accepts. */
export interface NetworkingScope extends DeploymentScope {
  network?: (target: string) => boolean;
}

/**
 * Resolves the Networking View of one Environment:
 * - every Network Target is a container, nested in the Locations and Network
 *   Targets above it; a Location with no Network Target inside it is left out,
 *   and Hosting Targets are never drawn;
 * - each Deployment is drawn once inside every Network Target in its `networks`
 *   (id `<service>@<network>`), in a System box when its Service has a System;
 *   a Deployment with no `networks` is left out;
 * - the edges are the Network Connections between drawn Network Targets, with
 *   no Relationships: those never appear here.
 * Nodes are sorted by id.
 */
export function resolveNetworking(bundle: Bundle, model: ModelIndex, head: { id: string; title: string }, environment: string, scope: NetworkingScope = {}): ResolvedView {
  const keep = scope.keep ?? (() => true);
  const deployed = scope.deployed ?? (() => true);
  const inScope = scope.network ?? (() => true);
  const isNetwork = (id: string) => model.targetById.get(id)?.category === "network";

  const nodes = new Map<string, ViewNode>();
  const plain = { collapsed: false, external: false };
  const drawTarget = (id: string) => {
    const chain = model.ancestry(id).reverse().filter((t) => model.targetById.get(t)?.category !== "hosting");
    chain.forEach((t, i) => {
      if (nodes.has(t)) return;
      const target = model.targetById.get(t)!;
      nodes.set(t, { id: t, kind: "target", name: target.name, parent: chain[i - 1] ?? null, ...(target.address === null ? {} : { address: target.address }), ...plain });
    });
  };
  for (const t of bundle.targets) if (isNetwork(t.id) && inScope(t.id)) drawTarget(t.id);

  for (const d of bundle.deployments) {
    if (d.environment !== environment || model.byId.get(d.service)?.kind !== "service" || !keep(d.service) || !deployed(d)) continue;
    for (const network of new Set(d.networks)) {
      if (!isNetwork(network) || !inScope(network)) continue;
      const service = model.byId.get(d.service)!;
      const system = model.ancestry(d.service).find((a) => model.byId.get(a)?.kind === "system");
      let parent = network;
      if (system !== undefined) {
        parent = `${system}@${network}`;
        const s = model.byId.get(system)!;
        nodes.set(parent, { id: parent, kind: "system", name: s.name, parent: network, element: system, collapsed: false, external: "external" in s && s.external });
      }
      const id = `${d.service}@${network}`;
      nodes.set(id, {
        id,
        kind: "deployment",
        name: service.name,
        parent,
        element: d.service,
        target: d.target,
        ...(isScaled(d.instances) ? { instances: d.instances } : {}),
        collapsed: false,
        external: "external" in service && service.external,
      });
    }
  }

  const edges: ViewEdge[] = [];
  for (const t of bundle.targets) {
    for (const c of t.connections) {
      if (!nodes.has(t.id) || !nodes.has(c.to)) continue;
      // A connection has no direction: one line per pair, however many sides declare it.
      const at = edges.find((e) => (e.from === t.id && e.to === c.to) || (e.from === c.to && e.to === t.id));
      if (at) {
        const kinds = at.connection!.kind.split(", ");
        if (!kinds.includes(c.kind)) at.connection = { ...at.connection!, kind: [...kinds, c.kind].join(", ") };
      }
      else edges.push({ from: t.id, to: c.to, relationships: [], connection: { kind: c.kind, ...(c.description === undefined ? {} : { description: c.description }) } });
    }
  }
  edges.sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));

  return { ...head, kind: "networking", direction: "TB", environment, nodes: [...nodes.values()].sort((a, b) => cmp(a.id, b.id)), edges };
}
