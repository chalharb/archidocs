import { LATEST_BUNDLE_PATH, openSite, type SiteReader } from "../revisions/index.ts";
import type { BundleSource, Snapshot } from "./source.ts";

/** How long the site's latest Bundle and index are trusted before the site is asked again. */
const RECHECK_MS = 60_000;

/** How many past Bundles a long-running server holds at once; each can be megabytes, and one call reads at most two. */
const PAST_BUNDLES_HELD = 4;

/**
 * A published Workspace Bundle, read-only, through `reader`: its latest at
 * `bundle` below the site's root. The Bundle and the site's Revision index are
 * re-checked at most every 60 s; over HTTP the re-check is a conditional
 * request when the host gave an ETag or Last-Modified, so an unchanged file
 * costs a 304. A Bundle from an older Archidocs is migrated. A source that
 * can't be read, or doesn't hold a Bundle this version can read, rejects and
 * the tool returns `source_unavailable`; the next call tries again.
 */
export function readerSource(reader: SiteReader, bundle: string = LATEST_BUNDLE_PATH): BundleSource {
  const site = openSite(reader, { recheckMs: RECHECK_MS, bundle, pastBundlesHeld: PAST_BUNDLES_HELD });
  let held: Snapshot | undefined;
  return {
    kind: "bundle",
    site,
    get location() {
      return site.location;
    },
    writesAllowed: false,
    async snapshot() {
      const latest = await site.latest();
      // A Bundle is only ever published from a Workspace with no errors; check's warnings aren't kept in it.
      if (held?.bundle !== latest) held = { bundle: latest, issues: [] };
      return held;
    },
  };
}
