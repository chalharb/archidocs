import type { Bundle, BundleDeployment, BundleTarget } from "../../schema/bundle.ts";
import type { ModelIndex } from "../model-index.ts";
import type { ViewNode } from "./types.ts";

/** Which Deployments an Infrastructure or Networking View draws, and which Services it leaves out altogether. */
export interface DeploymentScope {
  /** A Deployment of the Environment is drawn when this accepts it; one that isn't counts as absent from the View. */
  deployed?: (d: BundleDeployment) => boolean;
  /** A Service this rejects is left out, with its Relationships. */
  keep?: (service: string) => boolean;
}

/** True when a Deployment runs, or may run, more than one instance. */
export const isScaled = (instances: BundleDeployment["instances"]): boolean => (typeof instances === "number" ? instances > 1 : instances.max > 1);

/** A scaled Deployment's chip text: `×3` for a fixed count, `2–10` for an autoscale range. */
export const instancesChip = (instances: BundleDeployment["instances"]): string => (typeof instances === "number" ? `×${instances}` : `${instances.min}–${instances.max}`);

/** A Deployment's node id: its Service and the Target it is drawn in (its `target`, or a Network Target it is attached to), as `<service>@<target>`. */
export const deploymentNodeId = (service: string, target: string): string => `${service}@${target}`;

/** A Target's header after its name: its kind, then a Network Target's address or a Hosting Target's size, OS and scaling, such as `plan · P1v3 · linux · 2–10`. */
export const targetLabel = (t: BundleTarget): string => [t.kind, t.address, t.size, t.os, t.scaling === null ? null : instancesChip(t.scaling)].filter(Boolean).join(" · ");

/** The Deployments of one Environment a View draws: each of a Service that `scope` keeps and deploys. */
export function deploymentsIn(bundle: Bundle, model: ModelIndex, environment: string, scope: DeploymentScope): BundleDeployment[] {
  const { keep = () => true, deployed = () => true } = scope;
  return bundle.deployments.filter((d) => d.environment === environment && model.byId.get(d.service)?.kind === "service" && keep(d.service) && deployed(d));
}

/**
 * Whether a Target belongs in one Environment's View, given every Deployment's
 * placements as `[environment, target]`: it does when it, or a Target below it,
 * places a Deployment of that Environment, or when no Deployment of any
 * Environment is placed in or below it. Targets have no Environment of their own.
 */
export function usedIn(model: ModelIndex, placements: Iterable<readonly [environment: string, target: string]>, environment: string): (target: string) => boolean {
  const users = new Map<string, Set<string>>();
  for (const [env, at] of placements) for (const t of model.ancestry(at)) users.set(t, (users.get(t) ?? new Set()).add(env));
  return (target) => users.get(target)?.has(environment) ?? true;
}

const plain = { collapsed: false, external: false };

/** Adds a Target and the Targets above it, less those of the `hidden` category, each nested in the nearest one drawn. */
export function addTargetChain(model: ModelIndex, nodes: Map<string, ViewNode>, id: string, hidden: BundleTarget["category"]): void {
  const chain = model.ancestry(id).reverse().filter((t) => model.targetById.get(t)?.category !== hidden);
  chain.forEach((t, i) => {
    if (nodes.has(t)) return;
    const target = model.targetById.get(t)!;
    nodes.set(t, { id: t, kind: "target", name: target.name, parent: chain[i - 1] ?? null, ...(target.address === null ? {} : { address: target.address }), ...plain });
  });
}

/** Adds a Deployment inside the Target node `at`, in a `<system>@<at>` box when its Service has a System. */
export function addDeployment(model: ModelIndex, nodes: Map<string, ViewNode>, d: BundleDeployment, at: string): void {
  const system = model.ancestry(d.service).find((a) => model.byId.get(a)?.kind === "system");
  let parent = at;
  if (system !== undefined) {
    parent = `${system}@${at}`;
    const s = model.byId.get(system)!;
    nodes.set(parent, { id: parent, kind: "system", name: s.name, parent: at, element: system, collapsed: false, external: "external" in s && s.external });
  }
  const service = model.byId.get(d.service)!;
  const id = deploymentNodeId(d.service, at);
  nodes.set(id, { id, kind: "deployment", name: service.name, parent, element: d.service, target: d.target, ...(isScaled(d.instances) ? { instances: d.instances } : {}), collapsed: false, external: "external" in service && service.external });
}
