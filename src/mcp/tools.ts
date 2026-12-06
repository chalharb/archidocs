import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { reason } from "./errors.ts";
import { callLine, type Log } from "./announce.ts";
import { where } from "./format.ts";
import type { Past } from "./past.ts";
import { advertise, fail, toResult, type ToolOutcome } from "./result.ts";
import { At } from "./schemas.ts";
import type { CheckoutSource, Snapshot, Source } from "./source.ts";

/** What every tool registration shares: the server, the source and its past, and how writes and logging are set. */
export interface ToolHost {
  server: McpServer;
  source: Source;
  past: Past;
  /** The checkout write tools edit; undefined when the source or the transport doesn't allow writes. */
  writable: CheckoutSource | undefined;
  /** Why `writable` is undefined, as `read_only` words it; needed only where write tools are registered. */
  readOnlyReason?: string;
  viewerUrl: string | undefined;
  log: Log | undefined;
  logReads: boolean;
}

/**
 * How a tool meets the source:
 * - `read` takes `at` and runs over the Snapshot there.
 * - `current` runs over the current Snapshot and, like a write, refuses `at` and needs writes allowed.
 * - `write` edits the checkout and refuses `at`.
 * - `static` takes `at` and ignores it: its answer ships with this version, so it is the same at every point.
 */
type Mode = "read" | "current" | "write" | "static";

interface ToolConfig<I extends z.ZodObject> {
  title: string;
  description: string;
  input: I;
  output: z.ZodType;
  destructive?: boolean;
  idempotent?: boolean;
}

type PastContext = { past: Past; at: string | undefined };
type Runs<A> = {
  read: (args: A, snapshot: Snapshot, context: PastContext) => ToolOutcome | Promise<ToolOutcome>;
  current: (args: A, snapshot: Snapshot) => ToolOutcome | Promise<ToolOutcome>;
  write: (args: A, checkout: CheckoutSource) => ToolOutcome | Promise<ToolOutcome>;
  static: (args: A) => ToolOutcome | Promise<ToolOutcome>;
};

const takesAt = (raw: unknown) => raw !== null && typeof raw === "object" && "at" in raw;
const atRefused = "Write tools never take `at`: they edit the Workspace as it is now.";

const annotations = (mode: Mode, { destructive, idempotent }: { destructive?: boolean; idempotent?: boolean }) => {
  if (mode === "read" || mode === "static") return { readOnlyHint: true, openWorldHint: false };
  if (mode === "current") return { readOnlyHint: false, openWorldHint: false };
  return { readOnlyHint: false, destructiveHint: destructive ?? false, idempotentHint: idempotent ?? true, openWorldHint: false };
};

/** The one way a tool is registered: gate, parse, load, run, log. */
export function defineTool<M extends Mode, I extends z.ZodObject>(host: ToolHost, name: string, mode: M, config: ToolConfig<I>, run: Runs<z.output<I>>[M]): void {
  const { server, source, past, writable } = host;
  const isWrite = mode === "current" || mode === "write";
  const input: z.ZodObject = isWrite ? config.input : config.input.extend({ at: At.optional() });

  const handle = async (raw: unknown): Promise<CallToolResult> => {
    if (isWrite && !writable) return toResult(fail("read_only", host.readOnlyReason ?? "This server can't write."));
    if (isWrite && takesAt(raw)) return toResult(fail("invalid_input", atRefused));
    const parsed = input.safeParse(raw ?? {});
    if (!parsed.success) return toResult(fail("invalid_input", z.prettifyError(parsed.error)));
    const { at, ...args } = parsed.data as { at?: string };
    if (mode === "write") return toResult(await (run as Runs<unknown>["write"])(args, writable!));
    if (mode === "static") return toResult(await (run as Runs<unknown>["static"])(args));
    let snapshot: Snapshot;
    try {
      snapshot = await source.snapshot();
    } catch (error) {
      return toResult(fail("source_unavailable", `Could not read the Workspace from ${where(source)}: ${reason(error)}`));
    }
    if (mode === "current") return toResult(await (run as Runs<unknown>["current"])(args, snapshot));
    if (at !== undefined) {
      const then = await past.at(at, snapshot);
      if (!then.ok) return toResult(then);
      snapshot = then.snapshot;
    }
    return toResult(await (run as Runs<unknown>["read"])(args, snapshot, { past, at }));
  };

  server.registerTool(
    name,
    { title: config.title, description: config.description, inputSchema: advertise(input), outputSchema: config.output, annotations: annotations(mode, config) },
    async (raw: unknown): Promise<CallToolResult> => {
      let result: CallToolResult;
      try {
        result = await handle(raw);
      } catch (error) {
        // A handler that throws still returns a coded result; no code means "server bug", so this one says so.
        result = toResult(fail("source_unavailable", `${name} failed inside the server, not reading the Workspace: ${reason(error)}`));
      }
      if (host.log && (isWrite || host.logReads)) host.log(callLine(name, raw, result));
      return result;
    },
  );
}
