import { deploymentNodeId, formatViewId } from "../../src/core/views/index.ts";
import { formatPlace, viewPlace, type Place } from "../../src/place/index.ts";
import { focusOn, stopPlace, viewFromRail } from "./navigate.ts";
import type { Workspace } from "./workspace.ts";

/** The hash of the Place an id names, or undefined when the loaded Bundle has no such item. `whole`: the id is all of an inline code span. */
export type PlaceLinks = (id: string, whole: boolean) => string | undefined;

type Kind = "element" | "view" | "adr" | "tour" | "deployment";

/** Every item with a Place by its id, built once per Bundle. An id two kinds share is the first kind written here. */
const kinds = new WeakMap<Workspace, Map<string, Kind>>();

function indexOf(workspace: Workspace): Map<string, Kind> {
  let index = kinds.get(workspace);
  if (index) return index;
  const { bundle } = workspace;
  index = new Map();
  const add = (kind: Kind, ids: Iterable<string>) => {
    for (const id of ids) if (!index!.has(id)) index!.set(id, kind);
  };
  add("element", workspace.byId.keys());
  add("view", workspace.views.map((v) => v.id));
  add("adr", bundle.adrs.map((a) => a.id));
  add("tour", bundle.tours.filter((t) => t.stops.length > 0).map((t) => t.id));
  add("deployment", bundle.deployments.map((d) => deploymentNodeId(d.service, d.target)));
  kinds.set(workspace, index);
  return index;
}

/**
 * Where each item an Assistant answer names goes, from the Place on screen: an Element as the viewer's own links focus it, a View as the
 * Rail opens it, an ADR over the Place, a Tour at its first Stop, a Deployment on its Environment's Infrastructure View. The bare `c1` and
 * `c2` link only as a whole code span, or every "c1" in prose would. Each id is resolved once per call to this function.
 */
export function placeLinks(workspace: Workspace, place: Place): PlaceLinks {
  const index = indexOf(workspace);
  const resolved = new Map<string, string | undefined>();
  const resolve = (id: string): Place | undefined => {
    switch (index.get(id)) {
      case "element":
        return focusOn(workspace, place, id).place;
      case "view":
        return viewFromRail(workspace, place, id);
      case "adr":
        return { ...place, adr: id };
      case "tour":
        return stopPlace(workspace.bundle.tours.find((t) => t.id === id)!, 1, place);
      case "deployment": {
        const d = workspace.bundle.deployments.find((x) => deploymentNodeId(x.service, x.target) === id)!;
        return viewPlace(formatViewId({ form: "infrastructure", environment: d.environment }), id, place.lens, place);
      }
    }
  };
  return (id, whole) => {
    if (!whole && !id.includes(":") && !id.includes("/") && !id.includes("@")) return undefined;
    if (!resolved.has(id)) {
      const target = resolve(id);
      resolved.set(id, target && formatPlace(target));
    }
    return resolved.get(id);
  };
}
