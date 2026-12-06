import { z } from "zod";
import { listAdrs } from "../core/adrs.ts";
import { AdrStatus } from "../schema/adr.ts";
import { BundleAdr } from "../schema/bundle.ts";
import { count, statusLabel } from "./format.ts";
import { notFound, ok } from "./result.ts";
import { AdrSummary, Limit, QualifiedId } from "./schemas.ts";
import { adrSummary, page } from "./shape.ts";
import { defineTool, type ToolHost } from "./tools.ts";

/** The Architecture decision records: the list and one ADR. */
export function registerAdrTools(host: ToolHost): void {
  defineTool(
    host,
    "list_adrs",
    "read",
    {
      title: "List ADRs",
      description:
        "Architecture decision records, newest first (by date, then number). With `element`, only the ADRs that link that Element or Deployment Target or any of its descendants (not its ancestors), each with `matchedVia`: the linked ids that matched. `status` filters on the effective status, so `superseded` finds ADRs replaced by an accepted one. Superseded ADRs are included and carry `supersededBy`.",
      input: z.object({
        element: QualifiedId.optional().describe("Only ADRs linking this Element or Deployment Target (project:id), or its descendants"),
        status: AdrStatus.optional().describe("Only ADRs with this effective status"),
        tag: z.string().min(1).optional(),
        limit: Limit,
      }),
      output: z.object({ total: z.number(), truncated: z.boolean(), adrs: z.array(AdrSummary) }),
    },
    ({ element, status, tag, limit }, { bundle }) => {
      if (element !== undefined) {
        const known = [...bundle.elements, ...bundle.targets].map((e) => e.id);
        if (!known.includes(element)) return notFound("Element or Deployment Target", element, known);
      }
      const { items, total, truncated } = page(listAdrs(bundle, { element, status, tag }).map(adrSummary), limit);
      const filters = [element ? `for ${element}` : "", status ? `with status ${status}` : "", tag ? `tagged ${tag}` : ""].filter(Boolean).join(", ");
      return ok(
        { total, truncated, adrs: items },
        [
          `${count(total, "ADR")}${filters ? ` ${filters}` : ""}${truncated ? `; showing the first ${limit}` : ""}.`,
          ...items.map((a) => `- ${a.id} ${a.title}: ${statusLabel(a)}, ${a.date}${a.matchedVia ? ` (via ${a.matchedVia.join(", ")})` : ""}`),
        ].join("\n"),
      );
    },
  );

  defineTool(
    host,
    "get_adr",
    "read",
    {
      title: "Get ADR",
      description:
        "One ADR by id (project:NNNN): its title, status as written and effective status, date, linked Elements, Targets and Saved Views, supersedes and the derived supersededBy, decision-makers, consulted, informed, tags, the full markdown body and its file.",
      input: z.object({ id: z.string().min(1).describe("An ADR id, project:NNNN") }),
      output: BundleAdr,
    },
    ({ id }, { bundle }) => {
      const adr = bundle.adrs.find((a) => a.id === id);
      if (!adr) return notFound("ADR", id, bundle.adrs.map((a) => a.id));
      const fields: [string, string][] = [
        ["elements", adr.elements.join(", ")],
        ["views", adr.views.join(", ")],
        ["supersedes", adr.supersedes.join(", ")],
        ["decision-makers", adr.decisionMakers.join(", ")],
        ["consulted", adr.consulted.join(", ")],
        ["informed", adr.informed.join(", ")],
        ["tags", adr.tags.join(", ")],
      ];
      return ok(
        adr,
        [
          `ADR ${adr.id} (${adr.title}): ${adr.status}, ${adr.date}; ${adr.source.file}.`,
          ...(adr.supersededBy.length ? [`Superseded by ${adr.supersededBy.join(", ")}.`] : []),
          ...fields.filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`),
          "",
          adr.body.trimEnd(),
        ].join("\n"),
      );
    },
  );
}
