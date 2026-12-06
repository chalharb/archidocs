import type { CallToolResult, StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { suggest } from "../core/suggest.ts";
import type { Bundle } from "../schema/bundle.ts";
import type { ErrorCode } from "./errors.ts";

export type ToolOutcome =
  | { ok: true; data: object; text: string }
  | { ok: false; code: ErrorCode; message: string; suggestions?: string[]; details?: Record<string, unknown>; detailText?: string };

export const ok = (data: object, text: string): ToolOutcome => ({ ok: true, data, text });
export const fail = (code: ErrorCode, message: string, suggestions?: string[]): ToolOutcome => ({ ok: false, code, message, ...(suggestions ? { suggestions } : {}) });

export function toResult(outcome: ToolOutcome): CallToolResult {
  if (outcome.ok) return { content: [{ type: "text", text: outcome.text }], structuredContent: outcome.data as Record<string, unknown> };
  const error = { code: outcome.code, message: outcome.message, ...(outcome.suggestions ? { suggestions: outcome.suggestions } : {}), ...outcome.details };
  const hint = outcome.suggestions?.length ? `\nDid you mean: ${outcome.suggestions.join(", ")}?` : "";
  const detail = outcome.detailText ? `\n${outcome.detailText}` : "";
  return { content: [{ type: "text", text: `${error.code}: ${error.message}${hint}${detail}` }], structuredContent: error, isError: true };
}

export function notFound(what: string, id: string, known: string[]): ToolOutcome {
  const bare = id.slice(id.indexOf(":") + 1);
  const sameBare = known.filter((k) => k.slice(k.indexOf(":") + 1) === bare);
  const near = suggest(id, known);
  const suggestions = [...new Set([...sameBare, ...(near ? [near] : [])])].slice(0, 5);
  return fail("not_found", `No ${what} "${id}".`, suggestions.length ? suggestions : undefined);
}

export function unknownElement(bundle: Bundle, ...ids: string[]): ToolOutcome | undefined {
  const known = bundle.elements.map((e) => e.id);
  const missing = ids.find((id) => !known.includes(id));
  return missing === undefined ? undefined : notFound("Element", missing, known);
}

/**
 * Advertises `schema` in `tools/list` but lets every object through to the
 * handler, which parses it itself. The SDK would otherwise turn bad arguments
 * into a plain-text error; this way they become a typed `invalid_input`.
 */
export function advertise(schema: z.ZodObject): StandardSchemaWithJSON {
  return {
    "~standard": {
      version: 1,
      vendor: "archidocs",
      validate: (value: unknown) => ({ value }),
      jsonSchema: schema["~standard"].jsonSchema,
    },
  };
}
