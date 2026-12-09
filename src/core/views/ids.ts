import type { Bundle } from "../../schema/bundle.ts";
import { ModelIndex } from "../model-index.ts";

/**
 * A View id taken apart. The grammar:
 * - `c1`, `c2`: the two Landscapes;
 * - `c2/<system>`, `c3/<service>`: one Element's Generated View;
 * - `deployment/<environment>`: one Environment's Generated Deployment View;
 * - `infrastructure/<environment>`: one Environment's Generated Infrastructure View;
 * - `networking/<environment>`: one Environment's Generated Networking View;
 * - `project:view-id`: a Saved View, by its Qualified id.
 */
export type ViewRef =
  | { form: "landscape"; level: "c1" | "c2" }
  | { form: "focused"; level: "c2" | "c3"; element: string }
  | { form: "deployment"; environment: string }
  | { form: "infrastructure"; environment: string }
  | { form: "networking"; environment: string }
  | { form: "saved"; id: string };

/**
 * Reads a View id by its form alone, without a Bundle: it says what the id
 * would name, not whether that View exists. Undefined for a string in none of
 * the forms.
 */
export function parseViewId(id: string): ViewRef | undefined {
  if (id === "c1" || id === "c2") return { form: "landscape", level: id };
  const slash = id.indexOf("/");
  const scope = slash < 0 ? undefined : id.slice(0, slash);
  const rest = id.slice(slash + 1);
  if (scope === "c2" || scope === "c3") return rest === "" ? undefined : { form: "focused", level: scope, element: rest };
  if (scope === "deployment" || scope === "infrastructure" || scope === "networking") return rest === "" ? undefined : { form: scope, environment: rest } as ViewRef;
  return slash < 0 && id.includes(":") ? { form: "saved", id } : undefined;
}

/** Writes a View id; the inverse of `parseViewId`. */
export function formatViewId(ref: ViewRef): string {
  if (ref.form === "landscape") return ref.level;
  if (ref.form === "focused") return `${ref.level}/${ref.element}`;
  if (ref.form === "deployment" || ref.form === "infrastructure" || ref.form === "networking") return `${ref.form}/${ref.environment}`;
  return ref.id;
}

/**
 * An Element's own Generated View: `c2/<system>` for a System, `c3/<service>`
 * for a Service with Components, else the `c2/<system>` of the System it sits
 * in. Undefined for an unknown Element or one outside any System.
 */
export function ownViewId(bundle: Bundle, element: string): string | undefined {
  const model = new ModelIndex(bundle);
  const own = model.byId.get(element);
  if (!own) return undefined;
  if (own.kind === "service" && model.children(element).length > 0) return formatViewId({ form: "focused", level: "c3", element });
  const system = model.ancestry(element).find((id) => model.byId.get(id)?.kind === "system");
  return system === undefined ? undefined : formatViewId({ form: "focused", level: "c2", element: system });
}

/** The base name an exported View is written to, CLI and viewer alike. */
export const viewFileName = (id: string) => id.replace(/\//g, "-").replace(/:/g, "_");
