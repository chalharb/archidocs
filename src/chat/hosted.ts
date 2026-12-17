import { Client } from "@modelcontextprotocol/client";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/client/validators/cf-worker";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  dynamicTool,
  isStepCount,
  isToolUIPart,
  jsonSchema,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
  type JSONSchema7,
  type LanguageModel,
  type ToolSet,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { readerSource } from "../mcp/bundle-source.ts";
import { createReadServer } from "../mcp/read-server.ts";
import { At } from "../mcp/schemas.ts";
import type { BundleSource } from "../mcp/source.ts";
import { whenDone } from "../mcp/when-done.ts";
import { fetchReader } from "../revisions/index.ts";

export interface ChatEndpointOptions {
  /** The Published Site's public URL: the only location answers name. */
  url: string;
  /** Reads the site's files, such as a Worker's assets binding; the global `fetch` unless given, which works only for an ungated site. */
  fetch?: typeof globalThis.fetch;
  /** The AI SDK model that answers, built by the host with its own credential. */
  model: LanguageModel;
  /** Who can reach the site. It changes nothing at run time: it makes the host state that a public site's chat is open to everyone, on the host's bill (ADR 0017). */
  access: "gated" | "public";
  /** The names the viewer shows its readers; read from `model` unless given. */
  names?: { provider: string; model: string };
}

/** What a `GET` answers, so the viewer can tell the endpoint from a static host's fallback page. */
export interface ChatProbe {
  endpoint: "archidocs/chat";
  provider: string;
  model: string;
}

const Question = z.object({ messages: z.array(z.unknown()).min(1), at: At.optional() });

/** The most model calls one question can make, the last of them an answer or cut off. */
const MAX_STEPS = 10;

const refuse = (status: number, error: string, headers?: HeadersInit) => Response.json({ error }, { status, headers });

/** Keeps the parts a conversation here is made of. A file part is a URL the SDK would fetch from inside the host's network. */
const textAndTools = (message: UIMessage): UIMessage => ({
  ...message,
  parts: message.parts.filter((part) => part.type === "text" || part.type === "reasoning" || part.type === "step-start" || isToolUIPart(part)),
});

/** A client of a read server over `source`, in this process, until `signal` aborts. */
async function connectReadServer(source: BundleSource, signal: AbortSignal) {
  // The default validator compiles schemas with `new Function`, which some hosts forbid.
  const client = new Client({ name: "archidocs-chat", version: "0.0.0" }, { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() });
  signal.addEventListener("abort", () => void client.close(), { once: true });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await createReadServer({ source }).connect(serverSide);
  await client.connect(clientSide);
  return client;
}

/** The read server's tools as the model calls them, answering with each result's Markdown text, at `at` unless a call names its own point. */
async function readTools(client: Client, at: string | undefined): Promise<ToolSet> {
  const { tools } = await client.listTools();
  return Object.fromEntries(
    tools.map(({ name, description, inputSchema }) => [
      name,
      dynamicTool({
        description,
        inputSchema: jsonSchema(inputSchema as JSONSchema7),
        execute: async (input) => {
          const { content } = await client.callTool({ name, arguments: { at, ...(input as object) } });
          return content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
        },
      }),
    ]),
  );
}

/**
 * The Hosted Chat Endpoint: answers the Assistant's questions over the site at
 * `url` with the host's `model` and the read tools of the Hosted MCP Endpoint.
 * A `GET` answers a {@link ChatProbe}; a `POST` of `{ messages, at? }`, AI SDK
 * UI messages and the Revision the viewer shows, streams a UI message stream.
 * Build it once and reuse it, so the site's Bundles stay cached. It ignores the
 * request path, keeps no conversation and makes no Host or Origin checks:
 * access is the host's job (ADR 0008, ADR 0017).
 */
export function createChatEndpoint({ url, fetch, model, access, names }: ChatEndpointOptions): (request: Request) => Promise<Response> {
  if (access !== "gated" && access !== "public") throw new TypeError('createChatEndpoint needs `access`: "gated" or "public", whichever the site is.');
  const source = readerSource(fetchReader(url, fetch));
  const shown = names ?? (typeof model === "string" ? { provider: "gateway", model } : { provider: model.provider, model: model.modelId });
  const probe: ChatProbe = { endpoint: "archidocs/chat", ...shown };

  return async (request) => {
    if (request.method === "GET") return Response.json(probe);
    if (request.method !== "POST") return refuse(405, "Send a question with POST.", { allow: "GET, POST" });
    const body = Question.safeParse(await request.json().catch(() => undefined));
    if (!body.success) return refuse(400, z.prettifyError(body.error));
    const checked = await safeValidateUIMessages({ messages: body.data.messages });
    if (!checked.success) return refuse(400, "`messages` are not AI SDK UI messages.");
    if (checked.data.some((message) => message.role === "system")) return refuse(400, "`messages` can't hold a system message.");

    // A platform's Request may never abort, so the request's server is also torn down once the response is done.
    const done = new AbortController();
    const finish = () => done.abort();
    const signal = AbortSignal.any([request.signal, done.signal]);
    try {
      const tools = await readTools(await connectReadServer(source, signal), body.data.at);
      const messages = await convertToModelMessages(checked.data.map(textAndTools), { tools, ignoreIncompleteToolCalls: true });
      const { stream } = streamText({ model, tools, messages, stopWhen: isStepCount(MAX_STEPS), abortSignal: signal });
      return whenDone(createUIMessageStreamResponse({ stream: toUIMessageStream({ stream }) }), finish);
    } catch (error) {
      finish();
      throw error;
    }
  };
}
