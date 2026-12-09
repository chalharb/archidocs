import type { Bundle } from "../../schema/bundle.ts";
import type { ModelIndex } from "../model-index.ts";
import { cmp } from "../sort.ts";
import { addDeployment, addTargetChain, deploymentsIn, usedIn, type DeploymentScope } from "./environment.ts";
import type { ResolvedView, ViewNode } from "./types.ts";

/** What an Infrastructure View draws: the Deployments `deployed` and `keep` accept, on the Hosting Targets `hosting` accepts. */
export interface InfrastructureScope extends DeploymentScope {
  hosting?: (target: string) => boolean;
}

/**
 * Resolves the Infrastructure View of one Environment: every Hosting Target
 * `usedIn` it is a container, nested in the Locations and Hosting Targets above it, with each
 * Deployment inside its Target (in a box for its System). A Hosting Target
 * nested in a Network Target is drawn in the nearest Location or Hosting
 * Target above it, and Network Targets are never drawn. There are no edges:
 * Relationships play no part. Nodes are sorted by id.
 */
export function resolveInfrastructure(bundle: Bundle, model: ModelIndex, head: { id: string; title: string }, environment: string, scope: InfrastructureScope = {}): ResolvedView {
  const inScope = scope.hosting ?? (() => true);
  const used = usedIn(model, bundle.deployments.map((d) => [d.environment, d.target] as const), environment);
  const isHosting = (id: string) => model.targetById.get(id)?.category === "hosting";

  const nodes = new Map<string, ViewNode>();
  for (const t of bundle.targets) if (isHosting(t.id) && inScope(t.id) && used(t.id)) addTargetChain(model, nodes, t.id, "network");
  for (const d of deploymentsIn(bundle, model, environment, scope)) if (isHosting(d.target) && inScope(d.target)) addDeployment(model, nodes, d, d.target);

  return { ...head, kind: "infrastructure", direction: "TB", environment, nodes: [...nodes.values()].sort((a, b) => cmp(a.id, b.id)), edges: [] };
}
