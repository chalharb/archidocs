import type { Bundle, BundleDeployment, BundleTarget } from "../schema/bundle.ts";
import { ModelIndex } from "./model-index.ts";

/** One Deployment Target in a chain: enough to name it. */
export interface TargetStep extends Pick<BundleTarget, "category" | "summary" | "description" | "size" | "os" | "scaling"> {
  id: string;
  name: string;
  kind: string;
}

/** A Deployment with its full Deployment Target chain, outermost first, ending at its own Target. */
export interface DeploymentDetail extends BundleDeployment {
  targetPath: TargetStep[];
}

/**
 * A Service's Deployments, optionally in one Environment, each with the chain
 * of Deployment Targets it sits in (e.g. region › cluster). Ordered as in the
 * Bundle: by Environment, then Target. A Target the Bundle does not know
 * leaves the chain empty.
 */
export function getDeployments(bundle: Bundle, service: string, environment?: string): DeploymentDetail[] {
  const model = new ModelIndex(bundle);
  return bundle.deployments
    .filter((d) => d.service === service && (environment === undefined || d.environment === environment))
    .map((d) => ({ ...d, targetPath: chain(model, d.target) }));
}

function chain(model: ModelIndex, id: string): TargetStep[] {
  if (!model.targetById.has(id)) return [];
  return model.ancestry(id).reverse().map((x) => {
    const t = model.targetById.get(x)!;
    return { id: x, name: t.name, category: t.category, kind: t.kind, summary: t.summary, description: t.description, size: t.size, os: t.os, scaling: t.scaling };
  });
}
