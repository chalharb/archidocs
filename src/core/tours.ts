import { formatViewId, parseViewId } from "./views/index.ts";
import { isPlaceHash, parsePlace, URL_PARAMETERS, VIEW_ROUTE, type Lens, type Place } from "../place/index.ts";

/** Why the viewer can't read a Stop's place in full: its route, a whole URL pasted for its hash, the form of its View id, or a parameter it doesn't know. */
export type PlaceProblem = { kind: "route" } | { kind: "url"; hash: string } | { kind: "view"; view: string } | { kind: "parameter"; name: string };

/** An id a place names, by what it names. */
export type PlaceRef = { kind: "view" | "element" | "team" | "adr"; id: string };

/** Qualifies a bare id the way the Stop's Project writes it; returns anything else as it is. */
type Qualify = (id: string) => string;

const NAMES = new Set<string>(URL_PARAMETERS.map((p) => p.name));

/**
 * Reads a Stop's `place`: a viewer hash, or a bare View id standing for its
 * route. Every id comes back qualified by `element` (an ADR's by `adr`), a
 * bare View id as a Saved View of the Project. A Tour in the place is dropped:
 * the Tour playing it sets its own.
 */
export function readStop(text: string, element: Qualify, adr: Qualify): { place: Place } | { problem: PlaceProblem } {
  if (!text.startsWith("#") && text.includes(VIEW_ROUTE.prefix)) return { problem: { kind: "url", hash: text.slice(text.indexOf("#")) } };
  const hash = text.startsWith("#") ? text : `${VIEW_ROUTE.prefix}${text}`;
  if (!isPlaceHash(hash)) return { problem: { kind: "route" } };
  const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
  const unknown = [...new URLSearchParams(query).keys()].find((name) => !NAMES.has(name));
  if (unknown !== undefined) return { problem: { kind: "parameter", name: unknown } };
  const place = parsePlace(hash);
  const view = qualifyView(place.view, element);
  if (!parseViewId(view)) return { problem: { kind: "view", view } };
  const lens = (l: Lens): Lens => ("impact" in l ? { ...l, impact: element(l.impact) } : "path" in l ? { path: { ...l.path, from: element(l.path.from), to: element(l.path.to) } } : l);
  return {
    place: {
      ...place,
      view,
      open: place.open.map(element),
      closed: place.closed.map(element),
      selected: place.selected && element(place.selected),
      edge: place.edge && { ...place.edge, from: element(place.edge.from), to: element(place.edge.to) },
      lens: place.lens && lens(place.lens),
      picks: place.picks.map(element),
      adr: place.adr && adr(place.adr),
      tour: null,
    },
  };
}

/** `c2/<system>` and `c3/<service>` qualify their Element; a bare word is a Saved View of the Project. */
function qualifyView(id: string, element: Qualify): string {
  const ref = parseViewId(id);
  if (ref?.form === "focused") return formatViewId({ ...ref, element: element(ref.element) });
  return ref === undefined && !id.includes("/") ? element(id) : id;
}

/** What a place names that must exist: its View, the Elements it opens, closes, selects, picks, joins by an edge or puts a Lens on, a Team Lens's Team and its ADR. */
export function placeRefs(place: Place): PlaceRef[] {
  const lens = place.lens;
  const lensElements = lens === null ? [] : "impact" in lens ? [lens.impact] : "path" in lens ? [lens.path.from, lens.path.to] : [];
  // A node id with `@` is a Deployment on an Infrastructure or Networking View, not an Element.
  const elements = [...place.open, ...place.closed, ...(place.selected === null ? [] : [place.selected]), ...(place.edge === null ? [] : [place.edge.from, place.edge.to]), ...place.picks, ...lensElements].filter((id) => !id.includes("@"));
  return [
    { kind: "view", id: place.view },
    ...elements.map((id) => ({ kind: "element" as const, id })),
    ...(lens !== null && "team" in lens ? [{ kind: "team" as const, id: lens.team }] : []),
    ...(place.adr === null ? [] : [{ kind: "adr" as const, id: place.adr }]),
  ];
}
