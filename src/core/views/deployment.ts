import type { BundleDeployment } from "../../schema/bundle.ts";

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

/** A Deployment's node id: its Service and Target, as `<service>@<target>`. */
export const deploymentNodeId = (d: Pick<BundleDeployment, "service" | "target">): string => `${d.service}@${d.target}`;
