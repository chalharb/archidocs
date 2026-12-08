import type { Issue, SkippedCheck } from "../core/index.ts";
import { checkoutAt, type Checkout } from "../workspace/index.ts";
import type { Bundle } from "../schema/bundle.ts";
import type { Site } from "../revisions/index.ts";
import { readerSource } from "./bundle-source.ts";
import { siteAt } from "./site.ts";

/** The Bundle the server answers from, with the issues Load found building it. */
export interface Snapshot {
  bundle: Bundle;
  issues: Issue[];
  /** The checks left out when the Projects are read without a Workspace. */
  skipped?: readonly SkippedCheck[];
}

/**
 * Where the server reads the Workspace from. One source per server process,
 * set at startup: a local checkout, or a published Bundle file or URL.
 */
export type Source = CheckoutSource | BundleSource;

interface SourceBase {
  /** Whether the source can take edits at all; a Bundle never can. */
  readonly writesAllowed: boolean;
  /** The current Bundle, refreshed first if the source has changed. Rejects when the source can't be read. */
  snapshot(): Promise<Snapshot>;
}

export interface CheckoutSource extends SourceBase {
  readonly kind: "checkout";
  /** The folder read: the Workspace root, or in Projects-alone mode the folder the Projects were found in. */
  readonly root: string;
  /** The Checkout at `root` the Bundle is built from. */
  readonly checkout: Checkout;
}

export interface BundleSource extends SourceBase {
  readonly kind: "bundle";
  /** The Bundle file's URL or absolute path. */
  readonly location: string;
  /** The site the Bundle is read from, which also holds its Revision index and past Bundles. */
  readonly site: Site;
}

/**
 * A local checkout: the Bundle is built in memory and rebuilt when a file
 * under the Workspace root or a Project repository's folder changes, or HEAD moves. Change is detected per
 * call from every model file's mtime and size, so an edit is seen by the very
 * next call with no watcher to start or stop.
 */
export function checkoutSource({ root, projectsAlone }: { root: string; projectsAlone?: boolean }): CheckoutSource {
  const checkout = checkoutAt(root, { projectsAlone });
  let cached: { key: string; snapshot: Snapshot } | undefined;
  return {
    kind: "checkout",
    root,
    checkout,
    writesAllowed: true,
    async snapshot() {
      const [files, head] = await Promise.all([checkout.fingerprint(), checkout.head()]);
      const key = `${head.commit}\n${head.builtAt}\n${files}`;
      if (cached?.key !== key) cached = { key, snapshot: await checkout.load() };
      return cached.snapshot;
    },
  };
}

/**
 * A published Workspace Bundle, read-only, as {@link readerSource} reads it.
 * `location` is a URL or a path, naming either the Bundle file or the site
 * (folder) that holds `workspace.bundle.json`.
 */
export function bundleSource({ location }: { location: string }): BundleSource {
  const { reader, bundle } = siteAt(location);
  return readerSource(reader, bundle);
}
