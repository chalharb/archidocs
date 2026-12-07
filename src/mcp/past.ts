import { find, INDEX_PATH, span, timeSpan, type Dated, type Found, type RevisionEntry, type Span } from "../revisions/index.ts";
import type { BundleSource, Snapshot } from "./source.ts";

/** Why a point in time can't be answered: it names no commit, or its Bundle can't be had. */
export type PastFailure = { ok: false; code: "not_found" | "history_unavailable"; message: string; suggestions?: string[] };

/** A Snapshot at a point in time: the commit the point resolved to and the Bundle there. */
export type PastSnapshot = { ok: true; commit: string; snapshot: Snapshot };

/**
 * The source's past: Bundles at a point in time and the Revision index.
 * A checkout builds both from git and caches them in `.archidocs/cache/`;
 * a published Bundle reads `bundles/index.json` and `bundles/<sha>.json`
 * beside it, and reports a Bundle it can't have as `history_unavailable`.
 */
export interface Past {
  /** The Bundle at a ref or a date. `current` answers when the point is the commit the source already holds. */
  at(point: string, current: Snapshot): Promise<PastSnapshot | PastFailure>;
  /** The Revisions, newest first, as the index records them. */
  index(): Promise<{ ok: true; revisions: RevisionEntry[] } | PastFailure>;
  /** The time a point spans: a commit's one instant, a whole UTC day, or a time's instant. */
  span(point: string): Promise<{ ok: true; span: Span } | PastFailure>;
}

export const unavailable = (message: string): PastFailure => ({ ok: false, code: "history_unavailable", message });
const noCommit = (point: string, suggestions?: string[]): PastFailure => ({
  ok: false,
  code: "not_found",
  message: `"${point}" names no Revision: give a ref (sha, tag or branch) or a date (YYYY-MM-DD).`,
  ...(suggestions?.length ? { suggestions } : {}),
});

/** `find`'s failure in MCP's words: no Revision (naming the first one for a date before it), or a prefix of several. */
export function findFailure(point: string, failure: Exclude<Found<Dated>, { ok: true }>): PastFailure {
  if (failure.kind === "ambiguous") {
    return { ok: false, code: "not_found", message: `"${point}" is the start of ${failure.count} Revisions' shas; give more of it.`, suggestions: failure.candidates.map((r) => r.sha) };
  }
  const missing = noCommit(point, failure.tags);
  return failure.first ? { ...missing, message: `${missing.message} The first Revision is ${failure.first.sha.slice(0, 7)}, ${failure.first.date}.` } : missing;
}

/** A published Bundle's past, read from its site. */
export function bundlePast(source: BundleSource): Past {
  const { site } = source;

  const index: Past["index"] = async () => {
    const read = await site.index();
    if (!read.ok) return unavailable(read.message);
    if (!read.index) return unavailable(`The site has no Revision index (${INDEX_PATH}), so it has no history.`);
    return { ok: true, revisions: read.index.revisions };
  };

  return {
    index,
    async at(point, current) {
      const { commit } = current.bundle;
      // A Bundle with no commit can only be answered from the index.
      const fromCurrent = commit === null ? undefined : ({ ok: true, commit, snapshot: current } as const);
      if (fromCurrent && point === commit) return fromCurrent;
      const prefixesCurrent = fromCurrent !== undefined && /^[0-9a-f]{4,64}$/i.test(point) && fromCurrent.commit.startsWith(point.toLowerCase());
      const listed = await index();
      if (!listed.ok) return prefixesCurrent ? fromCurrent : listed;
      const found = find(listed.revisions, point);
      if (!found.ok) return found.kind === "not_found" && prefixesCurrent ? fromCurrent : findFailure(point, found);
      const entry = found.revision;
      if (fromCurrent && entry.sha === commit) return fromCurrent;
      const past = await site.bundle(entry);
      if (!past.ok) return unavailable(past.message);
      return { ok: true, commit: entry.sha, snapshot: { bundle: past.bundle, issues: [] } };
    },
    async span(point) {
      const listed = await index();
      if (!listed.ok) {
        const own = timeSpan(point);
        return own ? { ok: true, span: own } : listed;
      }
      const spanned = span(listed.revisions, point);
      return spanned.ok ? spanned : findFailure(point, spanned);
    },
  };
}
