import type { DeploymentDetail } from "../core/deployments.ts";
import type { ListedAdr } from "../core/adrs.ts";
import { countChanges, changeKinds, type Change, type ChangeCounts } from "../core/diff.ts";
import type { resolveScope } from "../core/history-scope.ts";
import type { ImpactRing } from "../core/impact.ts";
import { elementPlace, formatPlace } from "../place/index.ts";
import type { Bundle, BundleElement } from "../schema/bundle.ts";
import { fail, notFound, type ToolOutcome } from "./result.ts";

export function page<T>(all: T[], limit: number): { items: T[]; total: number; truncated: boolean } {
  return { items: all.slice(0, limit), total: all.length, truncated: all.length > limit };
}

/** Cuts the lists under `key` to `limit` items in all, in order, and drops groups left empty. */
export function cutGroups<G extends { [P in K]: unknown[] }, K extends string>(groups: G[], key: K, limit: number): G[] {
  let left = limit;
  return groups
    .map((g) => {
      const items = g[key].slice(0, Math.max(left, 0));
      left -= items.length;
      return { ...g, [key]: items };
    })
    .filter((g) => g[key].length);
}

export function pageRings(rings: ImpactRing[], limit: number): { total: number; truncated: boolean; rings: ImpactRing[] } {
  const total = rings.reduce((n, r) => n + r.elements.length, 0);
  return { total, truncated: total > limit, rings: cutGroups(rings, "elements", limit) };
}

export const summary = (e: BundleElement) => ({ id: e.id, kind: e.kind, name: e.name });

export const deploymentResult = (d: DeploymentDetail) => ({
  environment: d.environment,
  target: d.target,
  targetPath: d.targetPath,
  url: d.url,
  endpoints: d.endpoints,
  instances: d.instances,
  networks: d.networks,
  owner: d.owner,
  source: d.source,
});

export const adrSummary = (a: ListedAdr) => ({
  id: a.id,
  title: a.title,
  status: a.status,
  effectiveStatus: a.effectiveStatus,
  date: a.date,
  elements: a.elements,
  views: a.views,
  supersedes: a.supersedes,
  supersededBy: a.supersededBy,
  tags: a.tags,
  ...(a.matchedVia ? { matchedVia: a.matchedVia } : {}),
});

/** `{viewerUrl}` for an Element when a viewer base URL is configured, else nothing. */
export function viewerLink(base: string | undefined, bundle: Bundle, id: string): { viewerUrl?: string } {
  if (!base) return {};
  const url = new URL(base);
  url.hash = formatPlace(elementPlace(bundle, id));
  return { viewerUrl: url.href };
}

export function countsByKind(changes: Change[]): Partial<Record<string, ChangeCounts>> {
  return Object.fromEntries(
    changeKinds.flatMap((k) => {
      const of = changes.filter((c) => c.kind === k);
      return of.length ? [[k, countChanges(of)]] : [];
    }),
  );
}

export function scopeFailure(scope: string, found: Extract<ReturnType<typeof resolveScope>, { ok: false }>): ToolOutcome {
  if (found.reason === "ambiguous") return fail("ambiguous", `"${scope}" is both a ${found.candidates.map((c) => c.kind).join(" and a ")}; pass scope_kind to pick one.`, found.candidates.map((c) => c.kind));
  return notFound("Element, Team or Project", scope, found.known);
}

/** A thing's `summary` and `description`, each left out when it has none. */
export const texts = ({ summary, description }: { summary: string | null; description: string | null }) => ({
  ...(summary === null ? {} : { summary }),
  ...(description === null ? {} : { description }),
});
