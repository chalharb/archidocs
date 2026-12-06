import { z } from "zod";
import { changeKinds, diff, type ChangeCounts } from "../core/diff.ts";
import { filterChanges, resolveScope, scopeMatcher, type HistoryScope } from "../core/history-scope.ts";
import { POINT_GRAMMAR, touching, type Span } from "../revisions/index.ts";
import { changeLine, count } from "./format.ts";
import { ok } from "./result.ts";
import { ChangeKind, ChangeRecord, Limit, Point, RevisionRecord, ScopeKind } from "./schemas.ts";
import { countsByKind, page, scopeFailure } from "./shape.ts";
import { defineTool, type ToolHost } from "./tools.ts";
import type { Snapshot } from "./source.ts";

/** The Model over time: what changed between two points, and the Revisions that changed it. */
export function registerHistoryTools(host: ToolHost): void {
  defineTool(
    host,
    "get_changes",
    "read",
    {
      title: "Get Changes",
      description:
        `What changed in the Model between two points in time, each ${POINT_GRAMMAR} (on a checkout, any git ref too): a flat list of Changes (added, removed or changed), each with the fields that differ and the whole item before and after. \`to\` defaults to \`at\`, else the Workspace the server is reading. \`scope\` narrows to an Element (with its descendants and the Relationships, Deployments and ADRs touching them), a Team (what it owns at either side) or a Project; pass \`scope_kind\` when a Team and a Project share the id. \`kinds\` keeps only some item kinds.`,
      input: z.object({
        from: Point.describe(`The point to compare from: ${POINT_GRAMMAR}`),
        to: Point.optional().describe(`The point to compare to: ${POINT_GRAMMAR}. Defaults to \`at\`, else the current Workspace`),
        scope: z.string().min(1).optional().describe("An Element (project:id), a Team id or a Project id"),
        scope_kind: ScopeKind.optional(),
        kinds: z.array(ChangeKind).min(1).optional().describe(`Only these item kinds: ${changeKinds.join(", ")}`),
        limit: Limit,
      }),
      output: z.object({
        from: z.object({ point: z.string(), commit: z.string() }),
        to: z.object({ point: z.string().nullable(), commit: z.string().nullable() }),
        scope: z.object({ kind: ScopeKind, id: z.string() }).nullable(),
        total: z.number(),
        truncated: z.boolean(),
        counts: z.record(z.string(), z.object({ added: z.number(), removed: z.number(), changed: z.number() })),
        changes: z.array(ChangeRecord),
      }),
    },
    async ({ from, to, scope, scope_kind, kinds, limit }, snapshot, { past, at }) => {
      const before = await past.at(from, snapshot);
      if (!before.ok) return before;
      let after: Snapshot = snapshot;
      if (to !== undefined) {
        const then = await past.at(to, snapshot);
        if (!then.ok) return then;
        after = then.snapshot;
      }
      const sides = [before.snapshot.bundle, after.bundle];
      let resolved: HistoryScope | undefined;
      if (scope !== undefined) {
        const found = resolveScope(scope, sides, scope_kind);
        if (!found.ok) return scopeFailure(scope, found);
        resolved = found.scope;
      }
      const changes = filterChanges(diff(before.snapshot.bundle, after.bundle), { before: before.snapshot.bundle, after: after.bundle, scope: resolved, kinds });
      const { items, total, truncated } = page(changes, limit);
      const toPoint = to ?? at ?? null;
      const short = (sha: string | null) => (sha ? sha.slice(0, 7) : "no commit");
      return ok(
        {
          from: { point: from, commit: before.commit },
          to: { point: toPoint, commit: after.bundle.commit },
          scope: resolved ?? null,
          total,
          truncated,
          counts: countsByKind(changes),
          changes: items,
        },
        [
          `${count(total, "Change")} from ${from} (${short(before.commit)}) to ${toPoint ?? "the current Workspace"} (${short(after.bundle.commit)})${resolved ? ` in ${resolved.kind} ${resolved.id}` : ""}${truncated ? `; showing the first ${limit}` : ""}.`,
          ...items.map(changeLine),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "list_history",
    "read",
    {
      title: "List history",
      description:
        "The Revisions (default-branch commits that changed the Workspace), newest first, each with sha, date, subject, author, tags, change counts against the Revision before, and whether its Bundle can be read with `at`. `scope` keeps the Revisions that touched an Element or its descendants, a Team or what it owns, or a Project (as they are at `at`, else now). `since` and `until` are points, inclusive: a day covers the whole UTC day. With `at`, Revisions after it are left out. Read from the Revision index, so it is cheap.",
      input: z.object({
        scope: z.string().min(1).optional().describe("An Element (project:id), a Team id or a Project id"),
        scope_kind: ScopeKind.optional(),
        since: Point.optional().describe(`The earliest point: ${POINT_GRAMMAR}`),
        until: Point.optional().describe(`The latest point: ${POINT_GRAMMAR}`),
        limit: Limit,
      }),
      output: z.object({
        scope: z.object({ kind: ScopeKind, id: z.string() }).nullable(),
        total: z.number(),
        truncated: z.boolean(),
        revisions: z.array(RevisionRecord),
      }),
    },
    async ({ scope, scope_kind, since, until, limit }, { bundle }, { past, at }) => {
      const listed = await past.index();
      if (!listed.ok) return listed;
      let revisions = listed.revisions;
      const startsAtOrAfter = (s: Span, d: number) => d >= s.start;
      const endsBefore = (s: Span, d: number) => d < s.end;
      for (const [point, keep] of [
        [since, startsAtOrAfter],
        [until, endsBefore],
        [at, endsBefore],
      ] as const) {
        if (point === undefined) continue;
        const spanned = await past.span(point);
        if (!spanned.ok) return spanned;
        revisions = revisions.filter((r) => keep(spanned.span, Date.parse(r.date)));
      }
      let resolved: HistoryScope | undefined;
      if (scope !== undefined) {
        const found = resolveScope(scope, [bundle], scope_kind, listed.revisions.flatMap((r) => r.changedIds));
        if (!found.ok) return scopeFailure(scope, found);
        resolved = found.scope;
        revisions = touching(revisions, scopeMatcher(resolved, [bundle]));
      }
      const { items, total, truncated } = page(
        revisions.map(({ sha, date, subject, author, tags, counts, bundle: kept }) => ({ sha, date, subject, author, tags, counts, bundle: kept })),
        limit,
      );
      const tally = ({ added, removed, changed }: ChangeCounts) => [added && `+${added}`, removed && `-${removed}`, changed && `~${changed}`].filter(Boolean).join(" ") || "no Changes";
      return ok(
        { scope: resolved ?? null, total, truncated, revisions: items },
        [
          `${count(total, "Revision")}${resolved ? ` touching ${resolved.kind} ${resolved.id}` : ""}${truncated ? `; showing the first ${limit}` : ""}.`,
          ...items.map((r) => `- ${r.sha.slice(0, 7)} ${r.date.slice(0, 10)} ${r.subject} (${r.author})${r.tags.length ? ` [${r.tags.join(", ")}]` : ""}: ${tally(r.counts)}${r.bundle ? "" : " (Bundle not kept)"}`),
        ].join("\n"),
      );
    },
  );
}
