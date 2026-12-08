import { z } from "zod";
import { getImpact } from "../core/impact.ts";
import { findPaths } from "../core/paths.ts";
import { issueMessage, withDocs } from "../core/rules/index.ts";
import { BundleRelationship } from "../schema/bundle.ts";
import { count, label, relationshipLabel, issueCounts, skippedText } from "./format.ts";
import { fail, ok, unknownElement } from "./result.ts";
import { Edge, ImpactSide, IssueRecord, Limit, QualifiedId, SkippedCheckRecord } from "./schemas.ts";
import { page, pageRings } from "./shape.ts";
import { defineTool, type ToolHost } from "./tools.ts";

/** What the Model implies: how Elements connect and what an outage reaches. */
export function registerAnalysisTools(host: ToolHost): void {
  defineTool(
    host,
    "find_paths",
    "read",
    {
      title: "Find paths",
      description:
        "How two Elements are connected: the Relationships directly between them both ways, declared or derived from their descendants' (each derived edge lists the declared Relationships beneath it), and the shortest paths each way up to max_hops, each hop with its Relationships. Compared at the levels of the two Elements given. A `via` broker counts as a hop.",
      input: z.object({
        from: QualifiedId,
        to: QualifiedId,
        max_hops: z.number().int().min(1).max(10).default(4).describe("The longest path to look for, in hops"),
        limit: Limit,
      }),
      output: z.object({
        from: z.string(),
        to: z.string(),
        maxHops: z.number(),
        direct: z.array(z.object({ from: z.string(), to: z.string(), derived: z.boolean(), relationships: z.array(BundleRelationship) })),
        total: z.number(),
        truncated: z.boolean(),
        paths: z.array(z.object({ hops: z.array(Edge) })),
      }),
    },
    ({ from, to, max_hops, limit }, { bundle }) => {
      const missing = unknownElement(bundle, from, to);
      if (missing) return missing;
      if (from === to) return fail("invalid_input", "`from` and `to` name the same Element.");
      const result = findPaths(bundle, from, to, { maxHops: max_hops });
      const { items, total, truncated } = page(result.paths, limit);
      const head = `${from} and ${to}: ${result.direct.length ? `${count(result.direct.length, "direct edge")}` : "no direct Relationships"}; ${
        total ? `${count(total, "shortest path")} within ${max_hops} hops` : `no path within ${max_hops} hops`
      }${truncated ? `; showing the first ${limit}` : ""}.`;
      return ok(
        { from, to, maxHops: max_hops, direct: result.direct, total, truncated, paths: items },
        [
          head,
          ...result.direct.map((d) => `- direct ${d.from} → ${d.to}${d.derived ? " (derived)" : ""}: ${d.relationships.map(relationshipLabel).join(", ")}`),
          ...items.map((p) => `- ${count(p.hops.length, "hop")}: ${[p.hops[0]!.from, ...p.hops.map((h) => h.to)].join(" → ")}`),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "get_impact",
    "read",
    {
      title: "Get impact",
      description:
        "Who an outage of an Element affects: the transitive upstream (what depends on it) or downstream (what it depends on) set, grouped by distance, with each Element's Owner and the Relationships that carry the impact from the ring before. Includes the Relationships of the Element's descendants; a `via` broker is a dependency of both its subscriber and its publisher. Logical Model only.",
      input: z.object({
        id: QualifiedId,
        direction: z.enum(["upstream", "downstream", "both"]),
        max_depth: z.number().int().min(1).optional().describe("The furthest distance to follow; unlimited when left out"),
        limit: Limit,
      }),
      output: z.object({
        id: z.string(),
        direction: z.enum(["upstream", "downstream", "both"]),
        maxDepth: z.number().nullable(),
        upstream: ImpactSide.optional(),
        downstream: ImpactSide.optional(),
      }),
    },
    ({ id, direction, max_depth, limit }, { bundle }) => {
      const missing = unknownElement(bundle, id);
      if (missing) return missing;
      const result = getImpact(bundle, id, direction, max_depth === undefined ? {} : { maxDepth: max_depth });
      const sides = (["upstream", "downstream"] as const).flatMap((side) => (result[side] ? [[side, pageRings(result[side], limit)] as const] : []));
      const element = bundle.elements.find((e) => e.id === id)!;
      return ok(
        { id, direction, maxDepth: result.maxDepth, ...Object.fromEntries(sides) },
        [
          `Impact of ${label(element)}: ${sides.map(([side, s]) => `${s.total} ${side}${s.truncated ? ` (showing ${limit})` : ""}`).join(", ")}.`,
          ...sides.flatMap(([side, s]) => [
            `${side[0]!.toUpperCase()}${side.slice(1)}:`,
            ...(s.rings.length ? s.rings.map((r) => `- ${r.distance}: ${r.elements.map((e) => `${e.id} (${e.owner || "no Team"})`).join(", ")}`) : ["- nothing"]),
          ]),
        ].join("\n"),
      );
    },
  );
}

/** What `check` finds in the Workspace on disk. */
export function registerCheckTool(host: ToolHost): void {
  defineTool(
    host,
    "check",
    "current",
    {
      title: "Check the Workspace",
      description:
        "Validate the Workspace as it is on disk, as `archidocs check` does, and return its issues. Use it after editing YAML with your own file tools.",
      input: z.object({}),
      output: z.object({
        issues: z.array(IssueRecord),
        summary: z.object({ errors: z.number(), warnings: z.number() }),
        skipped: z.array(SkippedCheckRecord).optional().describe("Projects-alone mode: the checks left out, because they need the rest of the Workspace"),
      }),
    },
    (_, { issues, skipped }) => {
      const summary = issueCounts(issues);
      return ok(
        { issues: issues.map(withDocs), summary, ...(skipped ? { skipped } : {}) },
        [
          `${count(summary.errors, "error")}, ${count(summary.warnings, "warning")}.`,
          ...issues.map((i) => `- ${i.file}:${i.line} ${i.severity} ${i.rule}: ${issueMessage(i)}`),
          ...(skipped ? ["", skippedText(skipped)] : []),
        ].join("\n"),
      );
    },
  );
}
