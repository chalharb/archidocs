import { bundleAt, buildHistory, resolvePoint, type History } from "../history/index.ts";
import { timeSpan } from "../revisions/index.ts";
import { commitInfo } from "../history/git.ts";
import { reason } from "./errors.ts";
import { bundlePast, findFailure, unavailable, type Past, type PastFailure } from "./past.ts";
import type { CheckoutSource, Source } from "./source.ts";

export function pastOf(source: Source): Past {
  return source.kind === "checkout" ? failSoft(checkoutPast(source), source) : bundlePast(source);
}

/** A `git` call that throws (no commits, an unreadable ref) is `history_unavailable`, not an error past the contract. */
function failSoft(past: Past, source: CheckoutSource): Past {
  const soft =
    <A extends unknown[], R>(call: (...args: A) => Promise<R | PastFailure>) =>
    async (...args: A): Promise<R | PastFailure> => {
      try {
        return await call(...args);
      } catch (error) {
        return unavailable(`Could not read the history of ${source.root}: ${reason(error)}`);
      }
    };
  return { at: soft(past.at), index: soft(past.index), span: soft(past.span) };
}

/** A ref spans its commit's instant, a tag that looks like a date included; otherwise a day or a time spans itself. */
const refWinsOverDate = (resolved: Awaited<ReturnType<typeof resolvePoint>>) => resolved.ok && resolved.ref;

function checkoutPast(source: CheckoutSource): Past {
  const repo = async (): Promise<History | undefined> => (await source.checkout.repo())?.history;
  const noGit = unavailable(`The Workspace at ${source.root} is not in a git repository, so it has no history.`);

  return {
    async at(point) {
      const h = await repo();
      if (!h) return noGit;
      const resolved = await resolvePoint(h, point);
      if (!resolved.ok) return findFailure(point, resolved);
      const { sha } = resolved;
      try {
        return { ok: true, commit: sha, snapshot: { bundle: (await bundleAt(h, sha)).bundle, issues: [] } };
      } catch (error) {
        return unavailable(`Could not build the Bundle at ${sha.slice(0, 7)}: ${reason(error)}`);
      }
    },
    async index() {
      const h = await repo();
      if (!h) return noGit;
      try {
        return { ok: true, revisions: (await buildHistory(h)).index.revisions };
      } catch (error) {
        return unavailable(`Could not read the history of ${h.repoRoot}: ${reason(error)}`);
      }
    },
    async span(point) {
      const own = timeSpan(point);
      const h = await repo();
      if (!h) return own ? { ok: true, span: own } : noGit;
      const resolved = await resolvePoint(h, point);
      if (own && !refWinsOverDate(resolved)) return { ok: true, span: own };
      if (!resolved.ok) return findFailure(point, resolved);
      const at = Date.parse((await commitInfo(h.repoRoot, resolved.sha)).date);
      return { ok: true, span: { start: at, end: at + 1 } };
    },
  };
}
