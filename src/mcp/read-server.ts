import { McpServer } from "@modelcontextprotocol/server";
import { registerAdrTools } from "./adr-tools.ts";
import { registerAnalysisTools } from "./analysis-tools.ts";
import type { Log } from "./announce.ts";
import { registerGuideTools } from "./guide-tools.ts";
import { registerHistoryTools } from "./history-tools.ts";
import { registerModelTools, registerOwnershipTools } from "./model-tools.ts";
import { bundlePast } from "./past.ts";
import type { BundleSource } from "./source.ts";
import type { ToolHost } from "./tools.ts";
import { registerViewTools } from "./view-tools.ts";

export interface ReadServerOptions {
  source: BundleSource;
  /** Base URL of a published viewer; when set, results carry `viewerUrl` links. */
  viewerUrl?: string;
  /** The archidocs version, reported to clients. */
  version?: string;
  /** Where to log read calls, with `logReads`. */
  log?: Log;
  logReads?: boolean;
}

export const newServer = (version = "0.0.0") => new McpServer({ name: "archidocs", version }, { capabilities: { tools: {} } });

/** The tools every server lists: model, view, analysis, ownership, ADR, history and guide. */
export function registerReadTools(host: ToolHost): void {
  registerModelTools(host);
  registerViewTools(host);
  registerAnalysisTools(host);
  registerOwnershipTools(host);
  registerAdrTools(host);
  registerHistoryTools(host);
  registerGuideTools(host);
}

/**
 * The read-only Archidocs MCP server over a published Bundle: the read tools
 * only, no write tools and no `check`. Nothing it imports needs Node, so it
 * runs on any host with `fetch`.
 */
export function createReadServer(options: ReadServerOptions): McpServer {
  const { source } = options;
  const server = newServer(options.version);
  registerReadTools({
    server,
    source,
    past: bundlePast(source),
    writable: undefined,
    readOnlyReason: `This server reads a published Bundle (${source.location}); write tools need a checkout.`,
    viewerUrl: options.viewerUrl,
    log: options.log,
    logReads: options.logReads === true,
  });
  return server;
}

