import { existsSync, statSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { directions, type Direction } from "../render/layout.ts";
import { themes, type Theme } from "../render/tokens.ts";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { gitTopLevel } from "../git.ts";
import { findCheckout, findProjectsCheckout, type Checkout } from "../workspace/index.ts";
import { build, buildHistory, check, diff, exportViews, gaps, type ExportOptions } from "../commands/index.ts";
import { bundleSource, checkoutSource, checkServer, createServer, DEFAULT_PORT, serveHttp, startupLine } from "../mcp/index.ts";
import { guide as skillGuide } from "../guide/index.ts";
import { EXIT, findCommand, NO_WORKSPACE, parseCommand, usageText, type CommandName, type ParsedCommand } from "./commands.ts";
import { init } from "./init.ts";
import { DEFAULT_DEV_PORT, serveDev } from "./dev.ts";
import { exitCodeFor, formatIssues, formats, formatText, plural, type Format } from "./format.ts";
import { DEFAULT_KEEP, pointMessage } from "../history/index.ts";
import { formatGaps, type Issue } from "../core/index.ts";
import { didYouMean } from "../core/suggest.ts";
import { isMcpEndpoint, LATEST_BUNDLE_PATH } from "../revisions/index.ts";
import { SCHEMA_VERSION } from "../schema/bundle.ts";
import { diffFormats, formatDiff, type DiffFormat } from "./diff-format.ts";

/** Where a run of the CLI writes and what it reads instead of `process`: its folder, environment and output streams. */
export interface Io {
  cwd: string;
  env: Record<string, string | undefined>;
  stdout: { write(chunk: string): unknown; isTTY?: boolean };
  stderr: { write(chunk: string): unknown };
}

const { ok: OK, foundErrors: FOUND_ERRORS, couldNotRun: COULD_NOT_RUN } = EXIT;

class UsageError extends Error {}

/**
 * The prebuilt viewer, which `build --out` copies as is. The CLI runs from
 * dist/cli/ when installed and from src/cli/ in this repo; both sit two
 * levels below the package root, whose dist/viewer/ holds the viewer.
 */
const VIEWER_DIR = fileURLToPath(new URL("../../dist/viewer/", import.meta.url));

/** The package's own package.json, two levels up from dist/cli/ or src/cli/ like the viewer. */
const PACKAGE_JSON = fileURLToPath(new URL("../../package.json", import.meta.url));

const usage = usageText();

const NOT_IN_GIT = "History needs the Workspace in a git repository.";

const viewerMissing = (viewerDir: string) => `The viewer is not built (no ${viewerDir}); run \`pnpm build\` first.`;

/**
 * Runs one CLI command and returns its exit code. It never throws: an error is
 * written to `io.stderr` as `archidocs: <message>`, with the usage text for a
 * usage error, and returns the could-not-run code.
 */
export async function run(argv: string[], io: Io): Promise<number> {
  try {
    return await main(argv, io);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr.write(`archidocs: ${message}\n`);
    if (error instanceof UsageError || errorCode(error)?.startsWith("ERR_PARSE_ARGS")) io.stderr.write(usage);
    return COULD_NOT_RUN;
  }
}

type Handlers = { [N in CommandName]: (parsed: ParsedCommand<N>, io: Io) => Promise<number> };

const handlers: Handlers = {
  async init({ values }, io) {
    if (values.workspace !== undefined && !values.skill) throw new UsageError("--workspace only applies with --skill; without it, init uses or creates this repo's Workspace.");
    if (values.example !== undefined && values.skill) throw new UsageError("--example needs a Workspace to write; drop --skill.");
    const cwd = await realpath(io.cwd);
    const repoRoot = (await gitTopLevel(cwd)) ?? cwd;
    if (values.project !== undefined && (values.skill || values.example !== undefined)) throw new UsageError("--project writes a Project; drop --skill and --example.");
    const lines = await init({ ...(values.project === undefined ? {} : { project: values.project }), ...(values.example === undefined ? {} : { example: values.example }), repoRoot, cwd, skillOnly: values.skill, noClaudeSkills: values["no-claude-skills"], env: io.env, version: await packageVersion(), ...(values.workspace === undefined ? {} : { workspace: values.workspace }) });
    io.stdout.write(lines.join("\n") + "\n");
    return OK;
  },

  async version({ values }, io) {
    if (values.format !== "text" && values.format !== "json") throw new UsageError(`Unknown format "${values.format}"; use text or json.`);
    const version = await packageVersion();
    io.stdout.write(values.format === "json" ? JSON.stringify({ version, schemaVersion: SCHEMA_VERSION }) + "\n" : `archidocs ${version} (Bundle schemaVersion ${SCHEMA_VERSION})\n`);
    return OK;
  },

  async guide({ positionals, values }, io) {
    if (positionals.length > 1) throw new UsageError(`Give one topic at a time; got ${positionals.join(", ")}.`);
    const guide = await skillGuide(values.skill, positionals[0]);
    if (!guide.ok) throw new UsageError(guide.message);
    io.stdout.write(guide.text);
    return OK;
  },

  async check({ values }, io) {
    const format = values.format as Format;
    if (!formats.includes(format)) throw new UsageError(`Unknown format "${values.format}"; use ${formats.join(", ")}.`);
    const { issues, skipped } = await check(await workspaceOrProjectsFrom(io.cwd));
    io.stdout.write(formatIssues(issues, format, { color: useColor(io), ...(skipped ? { skipped } : {}) }));
    return exitCodeFor(issues, { strict: values.strict });
  },

  async gaps({ values }, io) {
    const result = await gaps(await checkoutFrom(io.cwd), {
      ...(values.project === undefined ? {} : { project: values.project }),
      ...(values.owner === undefined ? {} : { owner: values.owner }),
    });
    switch (result.kind) {
      case "errors":
        return refuseErrors(io, result.issues, "listing gaps");
      case "unknown":
        throw new UsageError(`Unknown ${result.what} "${result.id}"${didYouMean(result.id, result.known) || "."}`);
      case "gaps":
        if (values.json) io.stdout.write(JSON.stringify({ total: result.gaps.length, gaps: result.gaps }, null, 2) + "\n");
        else io.stdout.write(result.gaps.length ? formatGaps(result.gaps, result.bundle) : "No gaps.\n");
        return OK;
    }
  },

  async build({ values }, io) {
    if (values.preview && values.keep !== undefined) throw new UsageError("--keep doesn't apply to --preview, whose site holds just the base and the PR head.");
    if (values.preview && values["bundle-only"]) throw new UsageError("--bundle-only doesn't apply to --preview, which writes a site.");
    if (values.base !== undefined && !values.preview) throw new UsageError("--base only applies with --preview.");
    if (values["mcp-endpoint"] !== undefined) {
      if (values["bundle-only"]) throw new UsageError("--mcp-endpoint doesn't apply to --bundle-only, which writes no site.json.");
      if (!isMcpEndpoint(values["mcp-endpoint"])) throw new UsageError(`--mcp-endpoint "${values["mcp-endpoint"]}" is not a site-relative path or an https: URL.`);
    }
    const keep = values.keep === undefined ? DEFAULT_KEEP : values.keep === "all" ? "all" : Number(values.keep);
    if (keep !== "all" && !(Number.isInteger(keep) && keep >= 0)) throw new UsageError(`--keep "${values.keep}" is not a count or all.`);
    if (values["bundle-only"] && values.keep !== undefined) throw new UsageError("--keep only applies to a site; --bundle-only writes no past Bundles.");
    const result = await build(await checkoutFrom(io.cwd), {
      out: resolve(io.cwd, values.out),
      viewerDir: VIEWER_DIR,
      keep,
      bundleOnly: values["bundle-only"],
      ...(values["mcp-endpoint"] === undefined ? {} : { mcpEndpoint: values["mcp-endpoint"] }),
      ...(values.preview ? { preview: values.base === undefined ? {} : { base: values.base } } : {}),
    });
    switch (result.kind) {
      case "errors":
        return refuseErrors(io, result.issues, `writing the ${values["bundle-only"] ? "Bundle" : "site"}`);
      case "not-in-git":
        throw new UsageError(NOT_IN_GIT);
      case "viewer-missing":
        throw new Error(viewerMissing(result.viewerDir));
      case "preview":
        io.stdout.write(`Wrote the preview site to ${values.out}: Compare origin/${result.base} (${result.baseSha.slice(0, 7)}) → PR (${result.headSha.slice(0, 7)})\n`);
        return OK;
      case "bundle":
        io.stdout.write(`Wrote ${join(values.out, LATEST_BUNDLE_PATH)}\n`);
        return OK;
      case "site":
        io.stdout.write(`Wrote the site to ${values.out}\n`);
        return OK;
    }
  },

  async dev({ values }, io) {
    const port = parsePort(values.port, DEFAULT_DEV_PORT);
    if (!existsSync(join(VIEWER_DIR, "index.html"))) throw new Error(viewerMissing(VIEWER_DIR));
    const checkout = await checkoutFrom(workspaceFolder(io.cwd, values.workspace));
    const color = useColor(io);
    const dev = await serveDev({
      checkout,
      viewerDir: VIEWER_DIR,
      port,
      ...(values.host === undefined ? {} : { host: values.host }),
      onLoad: ({ issues, kept, first }) => {
        const shown = issues.filter((i) => i.severity === "error" || first);
        if (shown.length > 0) io.stdout.write(formatText(shown, { color }));
        if (kept) io.stderr.write("The Workspace has errors; still serving the last good Bundle.\n");
        else if (!first) io.stderr.write(`Reloaded the Workspace (${new Date().toLocaleTimeString()})\n`);
      },
    }).catch((e: unknown) => {
      if (errorCode(e) === "EADDRINUSE") throw new UsageError(`Port ${port} is in use; pick another with --port.`);
      throw e;
    });
    io.stderr.write(`Archidocs dev server on ${dev.url} (watching ${checkout.root}; Ctrl+C to stop)\n`);
    return OK;
  },

  async export({ values, positionals }, io) {
    const { out } = values;
    const [viewId, ...extra] = positionals;
    let target: Pick<ExportOptions, "views" | "out" | "file">;
    if (values["all-saved"]) {
      if (viewId !== undefined) throw new UsageError("Give a View or --all-saved, not both.");
      if (out === undefined) throw new UsageError("--all-saved needs --out <dir> for the pictures.");
      target = { views: "all-saved", out: resolve(io.cwd, out) };
    } else {
      if (viewId === undefined) throw new UsageError("Give the View to export, such as c1 or c2/<system>, or --all-saved.");
      target = { views: [viewId], out: io.cwd, ...(out === undefined ? {} : { file: resolve(io.cwd, out) }) };
    }
    if (extra.length > 0) throw new UsageError(`Export one View at a time; got ${positionals.join(", ")}.`);
    const format = values.format;
    if (format !== "svg" && format !== "png") throw new UsageError(`Unknown format "${format}"; use svg or png.`);
    const direction = values.direction as Direction | undefined;
    if (direction !== undefined && !directions.includes(direction)) throw new UsageError(`Unknown direction "${direction}"; use ${directions.join(", ")}.`);
    const theme = values.theme as Theme;
    if (!themes.includes(theme)) throw new UsageError(`Unknown theme "${values.theme}"; use ${themes.join(" or ")}.`);
    const { label } = values;
    if (values.brokers && values["no-brokers"]) throw new UsageError("Give --brokers or --no-brokers, not both.");
    const brokers = values.brokers ? true : values["no-brokers"] ? false : undefined;
    const result = await exportViews(await checkoutFrom(io.cwd), {
      ...target,
      format,
      ...(direction === undefined ? {} : { direction }),
      theme,
      ...(label === undefined ? {} : { label }),
      ...(brokers === undefined ? {} : { brokers }),
    });
    switch (result.kind) {
      case "errors":
        return refuseErrors(io, result.issues, "exporting");
      case "unknown-view":
        throw new UsageError(`Unknown View "${result.id}"; Views are c1, c2, c2/<system>, c3/<service with Components>, deployment/<environment> and Saved Views (project:view-id).`);
      case "written":
        for (const { path } of result.files) io.stdout.write(`Wrote ${out === undefined ? basename(path) : target.views === "all-saved" ? join(out, basename(path)) : out}\n`);
        return OK;
    }
  },

  async diff({ values, positionals }, io) {
    const format = values.format as DiffFormat;
    if (!diffFormats.includes(format)) throw new UsageError(`Unknown format "${values.format}"; use ${diffFormats.join(", ")}.`);
    const [fromPoint, toPoint, ...extra] = positionals;
    if (fromPoint === undefined) throw new UsageError("Give the point to diff from: a ref or a date.");
    if (extra.length > 0) throw new UsageError(`Give at most two points; got ${positionals.join(", ")}.`);
    const result = await diff(await checkoutFrom(io.cwd), toPoint === undefined ? { from: fromPoint } : { from: fromPoint, to: toPoint });
    if (result.kind === "not-in-git") throw new UsageError(NOT_IN_GIT);
    if (result.kind === "unknown-point") throw new UsageError(pointMessage(result.point, result.failure));
    if (result.kind === "errors") return refuseErrors(io, result.issues, "diffing");
    io.stdout.write(formatDiff(result.changes, result.from, result.to, format));
    return OK;
  },

  async "history build"({ values }, io) {
    const result = await buildHistory(await checkoutFrom(io.cwd), values.since === undefined ? {} : { since: values.since });
    if (result.kind === "not-in-git") throw new UsageError(NOT_IN_GIT);
    if (result.kind === "errors") return refuseErrors(io, result.issues, "building history");
    const { revisions, built } = result;
    io.stdout.write(`Built ${plural(built, "Revision")}; ${revisions - built} of ${revisions} already built.\n`);
    return OK;
  },

  async mcp({ values }, io) {
    const viewerUrl = values["viewer-url"];
    if (viewerUrl !== undefined && !URL.canParse(viewerUrl)) throw new UsageError(`--viewer-url "${viewerUrl}" is not a URL.`);
    if (values.workspace !== undefined && values.bundle !== undefined) throw new UsageError("Give --workspace or --bundle, not both.");
    if (values.http && values.check) throw new UsageError("--check runs the stdio server; leave out --http.");
    if (!values.http && values["allow-writes"]) throw new UsageError("--allow-writes only applies with --http; over stdio a checkout already takes writes.");
    if (!values.http && values.public) throw new UsageError("--public only applies with --http.");
    if (!values.http && (values.host !== undefined || values.port !== undefined)) throw new UsageError("--host and --port only apply with --http.");
    const port = parsePort(values.port, DEFAULT_PORT);

    const source =
      values.bundle !== undefined
        ? bundleSource({ location: /^https?:\/\//i.test(values.bundle) ? values.bundle : resolve(io.cwd, values.bundle) })
        : await checkoutSourceFrom(workspaceFolder(io.cwd, values.workspace));
    const version = await packageVersion();
    const log = (line: string) => void io.stderr.write(`${line}\n`);
    const options = { source, version, log, logReads: io.env["ARCHIDOCS_LOG"] === "debug", ...(viewerUrl === undefined ? {} : { viewerUrl }) };
    if (values.check) {
      const result = await checkServer(options);
      io.stdout.write(result.lines.join("\n") + "\n");
      if (!result.ok) io.stderr.write(`archidocs: ${result.error}\n`);
      return result.ok ? OK : COULD_NOT_RUN;
    }
    if (values.http) {
      const writesAllowed = values["allow-writes"] && source.writesAllowed;
      const http = await serveHttp({ ...options, port, allowWrites: values["allow-writes"], public: values.public, ...(values.host === undefined ? {} : { host: values.host }) });
      log(`Archidocs MCP server on ${http.url} (writes ${writesAllowed ? "allowed" : "off"})`);
      void startupLine({ version, transport: "http", source, writesAllowed }).then(log);
      return OK;
    }
    // The one command bound to the process: stdout carries the protocol; the server runs until the client closes stdin.
    serveStdio(() => createServer(options));
    void startupLine({ version, transport: "stdio", source, writesAllowed: source.writesAllowed }).then(log);
    return OK;
  },
};

async function main(argv: string[], io: Io): Promise<number> {
  const found = findCommand(argv);
  if (!found) {
    const [command, sub] = argv;
    if (command === "history") throw new UsageError(sub ? `Unknown history command "${sub}".` : "Give a history command: build.");
    throw new UsageError(command ? `Unknown command "${command}".` : "No command given.");
  }
  const name = found.command.name as CommandName;
  return (handlers[name] as (parsed: ParsedCommand<CommandName>, io: Io) => Promise<number>)(parseCommand(name, found.args), io);
}

/** Prints a Workspace's errors to stdout as `check` does and says on stderr what was not done. */
function refuseErrors(io: Io, issues: Issue[], notDoing: string): number {
  io.stdout.write(formatText(issues, { color: useColor(io) }));
  io.stderr.write(`Not ${notDoing}: the Workspace has errors.\n`);
  return FOUND_ERRORS;
}

function parsePort(value: string | undefined, fallback: number): number {
  const port = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`--port "${value}" is not a port.`);
  return port;
}

async function packageVersion(): Promise<string> {
  return (JSON.parse(await readFile(PACKAGE_JSON, "utf8")) as { version: string }).version;
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
}

/** Colour only on a terminal; `NO_COLOR` turns it off and `FORCE_COLOR` on. */
function useColor(io: Io): boolean {
  const { NO_COLOR, FORCE_COLOR } = io.env;
  if (NO_COLOR) return false;
  if (FORCE_COLOR !== undefined) return FORCE_COLOR !== "0";
  return io.stdout.isTTY === true;
}

/**
 * Where to look for the Workspace: the current folder, or the folder
 * `--workspace` names. A named folder must exist, so a mistyped path fails
 * instead of finding a Workspace in a folder above it.
 */
function workspaceFolder(cwd: string, workspace: string | undefined): string {
  if (workspace === undefined) return cwd;
  const folder = resolve(cwd, workspace);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`--workspace "${workspace}" is not a folder.`);
  return folder;
}

/** The Checkout whose Workspace holds `start`, found by walking up from it. */
async function checkoutFrom(start: string): Promise<Checkout> {
  return (await findCheckout(start)) ?? failNoWorkspace();
}

/** The Checkout of the Workspace found from `start`, else of the Projects found there alone (a Project repository). */
async function workspaceOrProjectsFrom(start: string): Promise<Checkout> {
  return (await findCheckout(start)) ?? (await findProjectsCheckout(start)) ?? failNoWorkspace();
}

/** The MCP source for {@link workspaceOrProjectsFrom}. */
async function checkoutSourceFrom(start: string) {
  const { root, projectsAlone } = await workspaceOrProjectsFrom(start);
  return checkoutSource({ root, projectsAlone });
}

function failNoWorkspace(): never {
  throw new UsageError(NO_WORKSPACE);
}
