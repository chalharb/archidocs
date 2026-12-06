import type { McpServer } from "@modelcontextprotocol/server";
import { registerCheckTool } from "./analysis-tools.ts";
import type { Log } from "./announce.ts";
import { pastOf } from "./history.ts";
import { createReadServer, newServer, registerReadTools } from "./read-server.ts";
import type { Source } from "./source.ts";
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
 * protocol error. A Bundle source gets {@link createReadServer}; on a checkout,
 * write tools return `read_only` unless the transport allows writes.
 */
export function createServer(options: ServerOptions): McpServer {
  const { source } = options;
  if (source.kind === "bundle") return createReadServer({ ...options, source });
  const server = newServer(options.version);
  const host = {
    server,
    source,
    past: pastOf(source),
    writable: source.writesAllowed && options.allowWrites !== false ? source : undefined,
    readOnlyReason: "Write tools are off over HTTP; restart the server with --allow-writes to allow them.",
    viewerUrl: options.viewerUrl,
    log: options.log,
    logReads: options.logReads === true,
  };
  registerReadTools(host);
  registerCheckTool(host);
  registerWriteTools(host);
  return server;
}
