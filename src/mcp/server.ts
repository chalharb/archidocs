import { McpServer } from "@modelcontextprotocol/server";
import { registerAdrTools } from "./adr-tools.ts";
import { registerAnalysisTools, registerCheckTool } from "./analysis-tools.ts";
import type { Log } from "./announce.ts";
import { registerGuideTools } from "./guide-tools.ts";
import { registerHistoryTools } from "./history-tools.ts";
import { pastOf } from "./history.ts";
import { registerModelTools, registerOwnershipTools } from "./model-tools.ts";
import type { Source } from "./source.ts";
import type { ToolHost } from "./tools.ts";
import { registerViewTools } from "./view-tools.ts";
import { registerWriteTools } from "./writes.ts";

export interface ServerOptions {
  source: Source;
  /** Base URL of a published viewer; when set, results carry `viewerUrl` links. */
  viewerUrl?: string;
  /**
   * Whether the transport lets write tools run. True by default (stdio);
   * false over HTTP unless `--allow-writes` is passed. A Bundle source lists no
   * write tools and no `check` at all.
   */
  allowWrites?: boolean;
  /** The archidocs version, reported to clients. */
  version?: string;
  /** Where to log tool calls: every write call, and read calls too with `logReads`. */
  log?: Log;
  logReads?: boolean;
}

/**
 * The Archidocs MCP server: stateless tools over one Source. Every result is
 * `structuredContent` plus a compact Markdown copy; a lookup that fails is a
 * tool result with `isError` and `{code, message, suggestions?}`. Only a
 * malformed request (unknown tool, arguments that are not an object) is a
 * protocol error. Write tools return `read_only` unless both the source and
 * the transport allow writes.
 */
export function createServer(options: ServerOptions): McpServer {
  const { source } = options;
  const server = new McpServer({ name: "archidocs", version: options.version ?? "0.0.0" }, { capabilities: { tools: {} } });
  const host: ToolHost = {
    server,
    source,
    past: pastOf(source),
    writable: source.kind === "checkout" && source.writesAllowed && options.allowWrites !== false ? source : undefined,
    readOnlyReason:
      source.kind === "bundle"
        ? `This server reads a published Bundle (${source.location}); write tools need a checkout.`
        : "Write tools are off over HTTP; restart the server with --allow-writes to allow them.",
    viewerUrl: options.viewerUrl,
    log: options.log,
    logReads: options.logReads === true,
  };

  registerModelTools(host);
  registerViewTools(host);
  registerAnalysisTools(host);
  registerOwnershipTools(host);
  registerAdrTools(host);
  registerHistoryTools(host);
  registerGuideTools(host);
  // A Bundle can't be written or checked, so its server doesn't list those tools at all.
  if (source.kind === "checkout") {
    registerCheckTool(host);
    registerWriteTools(host);
  }
  return server;
}
