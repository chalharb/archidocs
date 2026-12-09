import type { Bundle, BundleDeployment } from "../../schema/bundle.ts";
import type { ModelIndex } from "../model-index.ts";
import { cmp } from "../sort.ts";
import { addDeployment, addTargetChain, deploymentsIn, usedIn, type DeploymentScope } from "./environment.ts";
import type { ResolvedView, ViewEdge, ViewNode } from "./types.ts";

/** What a Networking View draws: the Deployments `deployed` and `keep` accept, in the Network Targets `network` accepts. */
export interface NetworkingScope extends DeploymentScope {
  network?: (target: string) => boolean;
}

/**
 * Resolves the Networking View of one Environment:
 * - every Network Target `usedIn` it is a container, nested in the Locations and Network
 *   Targets above it; a Location with no Network Target inside it is left out,
 *   and Hosting Targets are never drawn;
 * - each Deployment is drawn once inside every Network Target it is attached
 *   to (`attachedNetworks`, id `<service>@<target>@<network>`), in a System box when its
 *   Service has a System; a Deployment attached to none is left out;
 * - the edges are the Network Connections between drawn Network Targets, with
 *   no Relationships: those never appear here.
 * Nodes are sorted by id.
 */
export function resolveNetworking(bundle: Bundle, model: ModelIndex, head: { id: string; title: string }, environment: string, scope: NetworkingScope = {}): ResolvedView {
  const inScope = scope.network ?? (() => true);
  const used = usedIn(model, bundle.deployments.flatMap((d) => attachedNetworks(model, d).map((n) => [d.environment, n] as const)), environment);
  const isNetwork = (id: string) => model.targetById.get(id)?.category === "network";

  const nodes = new Map<string, ViewNode>();
  for (const t of bundle.targets) if (isNetwork(t.id) && inScope(t.id) && used(t.id)) addTargetChain(model, nodes, t.id, "hosting");
  for (const d of deploymentsIn(bundle, model, environment, scope)) {
    for (const network of attachedNetworks(model, d)) if (isNetwork(network) && inScope(network)) addDeployment(model, nodes, d, network);
  }

  // A connection has no direction: one line per pair, however many sides declare it, with its kinds merged.
  const pairs: { from: string; to: string; kinds: string[]; description?: string }[] = [];
  for (const t of bundle.targets) {
    for (const c of t.connections) {
      if (!nodes.has(t.id) || !nodes.has(c.to)) continue;
      const at = pairs.find((e) => (e.from === t.id && e.to === c.to) || (e.from === c.to && e.to === t.id));
      if (!at) pairs.push({ from: t.id, to: c.to, kinds: [c.kind], ...(c.description === undefined ? {} : { description: c.description }) });
      else if (!at.kinds.includes(c.kind)) at.kinds.push(c.kind);
    }
  }
  const edges: ViewEdge[] = pairs.map(({ from, to, kinds, description }) => ({ from, to, relationships: [], connection: { kind: kinds.join(", "), ...(description === undefined ? {} : { description }) } }));
  edges.sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));

  return { ...head, kind: "networking", direction: "TB", environment, nodes: [...nodes.values()].sort((a, b) => cmp(a.id, b.id)), edges };
}

/** The Network Targets a Deployment is attached to: those in its `networks`, and the nearest one above its `target` in the Target tree (a node pool in a subnet), each once. */
export function attachedNetworks(model: ModelIndex, d: BundleDeployment): string[] {
  const above = model.ancestry(d.target).find((t) => model.targetById.get(t)?.category === "network");
  return [...new Set(above === undefined ? d.networks : [...d.networks, above])];
}
