import { deploymentNodeId, formatViewId } from "../../src/core/views/index.ts";
import { formatPlace, viewPlace, type Place } from "../../src/place/index.ts";
import { focusOn, lensTo, stopPlace, viewFromRail } from "./navigate.ts";
import { structuralView, type Workspace } from "./workspace.ts";

/** The hash of the Place an id names, or undefined when the loaded Bundle has no such item. `whole`: the id is all of a code span or of a link's target. */
export type PlaceLinks = (id: string, whole: boolean) => string | undefined;

/**
 * Where each item an Assistant answer names goes, from the Place on screen: an Element as the viewer's own links focus it, a View as the
 * Rail opens it, an ADR over the Place, a Tour at its first Stop, a Deployment on its Environment's Infrastructure View, a Target on the
 * first Environment's View that draws it, a Team as the Rail's Teams list opens it, an Environment on its Infrastructure View. An id two
 * kinds share is the first kind added here. A bare slug, such as `c1` or a Team, links only when it is `whole`, or every "c1" in prose would.
 */
export function placeLinks(workspace: Workspace, place: Place): PlaceLinks {
  const { bundle } = workspace;
  const items = new Map<string, () => Place | undefined>();
  const add = (id: string, to: () => Place | undefined) => {
    if (!items.has(id)) items.set(id, to);
  };
  const on = (form: "infrastructure" | "networking", environment: string, selected: string | null) => viewPlace(formatViewId({ form, environment }), selected, place.lens, place);

  for (const id of workspace.byId.keys()) add(id, () => focusOn(workspace, place, id).place);
  for (const { id } of workspace.views) add(id, () => viewFromRail(workspace, place, id));
  for (const { id } of bundle.adrs) add(id, () => ({ ...place, adr: id }));
  for (const tour of bundle.tours) if (tour.stops.length > 0) add(tour.id, () => stopPlace(tour, 1, place));
  for (const d of bundle.deployments) {
    const id = deploymentNodeId(d.service, d.target);
    add(id, () => on("infrastructure", d.environment, id));
  }
  for (const { id } of bundle.targets) {
    add(id, () =>
      (["infrastructure", "networking"] as const)
        .flatMap((form) => bundle.environments.map((env) => on(form, env.id, id)))
        .find((p) => structuralView(bundle, p.view, { lens: "none" })?.nodes.some((n) => n.id === id)),
    );
  }
  for (const { id } of bundle.teams) add(id, () => lensTo(workspace, place, { team: id }));
  for (const { id } of bundle.environments) add(id, () => on("infrastructure", id, null));

  // An answer is rendered again on each token, and finding a Place can resolve a View.
  const hashes = new Map<string, string | undefined>();
  return (id, whole) => {
    if (!whole && !/[:/@]/.test(id)) return undefined;
    if (!hashes.has(id)) {
      const to = items.get(id)?.();
      hashes.set(id, to && formatPlace(to));
    }
    return hashes.get(id);
  };
}
