import type { Bundle, BundleDynamicView, BundleStructuralView } from "../../schema/bundle.ts";
import { fragmentOperatorOf, isEnvironmentLevel, operandsOf } from "../../schema/workspace.ts";
import { adrOwners } from "../adrs.ts";
import { qualifyAdr } from "../adr.ts";
import type { AdrDecl, ElementDecl, LoadedWorkspace, Project, RelationshipDecl, SourceFile, ViewDecl } from "../model.ts";
import { asList, asRecord, referenceResolver, type Resolved } from "../refs.ts";
import { checkView, type DynamicResolution, type SavedResolution } from "../views/index.ts";

/** A value written at `path` (relative to the View) in a Saved View. */
export type ViewValue = { path: (string | number)[]; value: unknown };

/** An Element reference, from a Relationship or a Saved View, with what it resolves to. */
export interface ElementRef {
  file: SourceFile;
  path: (string | number)[];
  /** The Project it is written in. */
  project: Project;
  ref: string;
  resolved: Resolved;
}

/** A Relationship's `to` or `via`, with what it resolves to. */
export interface RelationshipRef {
  r: RelationshipDecl;
  field: "to" | "via";
  ref: string;
  resolved: Resolved;
}

/**
 * Each Saved and Dynamic View that made it into the Bundle (the first of a repeated id), with its definition and
 * resolution.
 */
export interface ResolvedViews {
  /** An Infrastructure or Networking View with a missing or unknown Environment, which other rules report, isn't resolved. */
  saved: { decl: ViewDecl; def: BundleStructuralView; resolution: SavedResolution }[];
  dynamic: { decl: ViewDecl; def: BundleDynamicView; resolution: DynamicResolution }[];
}

/** A well-formed `supersedes` entry of a numbered ADR, qualified, with the ADR it names if any. */
export interface SupersedesEntry {
  id: string;
  adr: AdrDecl;
  index: number;
  to: string;
  target: AdrDecl | undefined;
}

/**
 * What every rule is given: the loaded Workspace and its Bundle, plus the
 * resolution several rules need. Each is computed on first use and shared for
 * the rest of the load.
 */
export interface RuleContext {
  ws: LoadedWorkspace;
  bundle: Bundle;
  /** Each Relationship reference (`to`, `via`) with what it resolves to. */
  resolvedRefs(): RelationshipRef[];
  /** The Relationships whose `to` resolves, with the Element it names. */
  providers(): { r: RelationshipDecl; to: ElementDecl }[];
  /** Every Element reference made by a Relationship or a Saved View. */
  elementRefs(): ElementRef[];
  views(): ResolvedViews;
  /** The file that owns each ADR number, by qualified id. */
  adrOwners(): Map<string, AdrDecl>;
  /** Each well-formed `supersedes` entry of a numbered ADR. A repeat counts once, at its first index. */
  supersedesEntries(): SupersedesEntry[];
}

const once = <T>(compute: () => T): (() => T) => {
  let value: T | undefined;
  let done = false;
  return () => {
    if (!done) {
      value = compute();
      done = true;
    }
    return value as T;
  };
};

export function ruleContext(ws: LoadedWorkspace, bundle: Bundle): RuleContext {
  const resolve = once(() => referenceResolver(ws));

  const resolvedRefs = once(() =>
    ws.relationships.flatMap((r) =>
      (["to", "via"] as const).filter((field) => r.data[field] !== undefined).map((field) => ({ r, field, ref: r.data[field] as string, resolved: resolve()(r.data[field], r.from.project) })),
    ),
  );

  const providers = once(() => resolvedRefs().flatMap(({ r, field, resolved }) => (field === "to" && resolved.ok ? [{ r, to: resolved.element }] : [])));

  const elementRefs = once((): ElementRef[] => [
    ...resolvedRefs().map(({ r, field, ref, resolved }) => ({ file: r.file, path: [...r.path, field], project: r.from.project, ref, resolved })),
    ...ws.views.flatMap((v) =>
      viewElementRefs(v).flatMap(({ path, value }) => (typeof value === "string" ? [{ file: v.file, path: [...v.path, ...path], project: v.project, ref: value, resolved: resolve()(value, v.project) }] : [])),
    ),
  ]);

  // Path search is the costliest step of a load, so the rules share one resolution of each View.
  const views = once((): ResolvedViews => {
    const out: ResolvedViews = { saved: [], dynamic: [] };
    const bundled = new Map(bundle.views.map((v) => [`${v.id}\0${v.source.file}\0${v.source.line}`, v]));
    for (const decl of ws.views) {
      const def = bundled.get(`${decl.project.id}:${decl.id}\0${decl.file.path}\0${decl.line}`);
      if (def?.kind === "dynamic") out.dynamic.push({ decl, def, resolution: checkView(bundle, def) });
      else if (def && (!isEnvironmentLevel(def.level) || bundle.environments.some((e) => e.id === def.environment))) out.saved.push({ decl, def, resolution: checkView(bundle, def) });
    }
    return out;
  });

  const owners = once(() => adrOwners(ws));

  const supersedesEntries = once(() =>
    [...owners()].flatMap(([id, a]) => {
      const seen = new Set<string>();
      return asList(a.data.supersedes).flatMap((ref, i) => {
        const to = qualifyAdr(ref, a.project);
        if (to === undefined || seen.has(to)) return [];
        seen.add(to);
        return [{ id, adr: a, index: i, to, target: owners().get(to) }];
      });
    }),
  );

  return { ws, bundle, resolvedRefs, providers, elementRefs, views, adrOwners: owners, supersedesEntries };
}

/** The Element references a Saved View makes: bare-id and `{element}` and path selectors, `expand`, `collapse` and the Lens; a Dynamic View's `participants` and Step ends. */
function viewElementRefs(v: ViewDecl): ViewValue[] {
  const out: ViewValue[] = [];
  for (const key of ["include", "exclude"] as const) {
    asList(v.data[key]).forEach((s, i) => {
      if (typeof s === "string") out.push({ path: [key, i], value: s });
      else for (const field of ["element", "from", "to"]) if (field in asRecord(s)) out.push({ path: [key, i, field], value: asRecord(s)[field] });
    });
  }
  for (const key of ["expand", "collapse", "participants"] as const) asList(v.data[key]).forEach((id, i) => out.push({ path: [key, i], value: id }));
  stepEnds(v.data.steps, ["steps"], out);
  const lens = asRecord(v.data.lens);
  if ("impact" in lens) out.push({ path: ["lens", "impact"], value: lens.impact });
  const path = asRecord(lens.path);
  for (const field of ["from", "to"]) if (field in path) out.push({ path: ["lens", "path", field], value: path[field] });
  return out;
}

/** The `from` and `to` of every Step in a `steps` list, at any depth of fragments. */
function stepEnds(steps: unknown, path: (string | number)[], out: ViewValue[]) {
  asList(steps).forEach((step, i) => {
    const record = asRecord(step);
    const operator = fragmentOperatorOf(record);
    if (operator === undefined) {
      for (const end of ["from", "to"]) if (end in record) out.push({ path: [...path, i, end], value: record[end] });
    } else for (const { at, operand } of operandsOf(record, operator)) stepEnds(asRecord(operand).steps, [...path, i, ...at, "steps"], out);
  });
}

/** The Team references a Saved View makes: `{team}` selectors and a Team Lens. */
export function viewTeamRefs(v: ViewDecl): ViewValue[] {
  const out: ViewValue[] = [];
  for (const key of ["include", "exclude"] as const) asList(v.data[key]).forEach((s, i) => "team" in asRecord(s) && out.push({ path: [key, i, "team"], value: asRecord(s).team }));
  if ("team" in asRecord(v.data.lens)) out.push({ path: ["lens", "team"], value: asRecord(v.data.lens).team });
  return out;
}
