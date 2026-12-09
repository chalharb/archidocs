import type { Bundle } from "../../schema/bundle.ts";
import type { ModelIndex } from "../model-index.ts";
import { cmp } from "../sort.ts";
import { deploymentNodeId, isScaled, type DeploymentScope } from "./deployment.ts";
import type { ResolvedView, ViewNode } from "./types.ts";

/**
 * Resolves the Infrastructure View of one Environment: the Hosting Targets
 * that run a drawn Deployment are containers, nested in the Locations and
 * Hosting Targets above them, with each Deployment inside its Target (in a box
 * for its System, as the Deployment View does). A Hosting Target nested in a
 * Network Target is drawn in the nearest Location or Hosting Target above it,
 * and Network Targets are never drawn. There are no edges: Relationships play
 * no part. Nodes are sorted by id.
 */
export function resolveInfrastructure(bundle: Bundle, model: ModelIndex, head: { id: string; title: string }, environment: string, scope: DeploymentScope = {}): ResolvedView {
  const targets = new Map(bundle.targets.map((t) => [t.id, t]));
  const keep = scope.keep ?? (() => true);
  const deployed = scope.deployed ?? (() => true);
  const drawn = bundle.deployments.filter((d) => d.environment === environment && targets.get(d.target)?.category === "hosting" && model.byId.get(d.service)?.kind === "service" && keep(d.service) && deployed(d));

  const nodes = new Map<string, ViewNode>();
  for (const d of drawn) {
    const chain = model.ancestry(d.target).reverse().filter((t) => targets.get(t)!.category !== "network");
    chain.forEach((t, i) => {
      if (!nodes.has(t)) nodes.set(t, { id: t, kind: "target", name: targets.get(t)!.name, parent: chain[i - 1] ?? null, collapsed: false, external: false });
    });
    const system = model.ancestry(d.service).find((a) => model.byId.get(a)?.kind === "system");
    let parent = d.target;
    if (system !== undefined) {
      parent = `${system}@${d.target}`;
      const s = model.byId.get(system)!;
      nodes.set(parent, { id: parent, kind: "system", name: s.name, parent: d.target, element: system, collapsed: false, external: "external" in s && s.external });
    }
    const service = model.byId.get(d.service)!;
    nodes.set(deploymentNodeId(d), {
      id: deploymentNodeId(d),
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

  return { ...head, kind: "infrastructure", direction: "TB", environment, nodes: [...nodes.values()].sort((a, b) => cmp(a.id, b.id)), edges: [] };
}
