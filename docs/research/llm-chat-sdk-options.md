# Open-source TypeScript libraries for a bring-your-own-key chat in Archidocs

Research note. No code changed. Date: 2026-12-17.

Written before the decision. ADR 0017 chose a model held on the host, not in the browser, and tools called in the same process, not through `/mcp`. It settled open questions 1, 2, 3, 5, 6, 7, 8, 9, 10 and 12; see #512 for the rest. Read the browser-only parts below as background.

## Summary

1. Archidocs is a Node 22.18+ CLI with a React 19 + Vite viewer. The viewer ships as a static Published Site. Two server paths exist: `archidocs dev` (local) and the Hosted MCP Endpoint, a `(Request) => Promise<Response>` handler that a team mounts on its own host. Archidocs itself has no server that can hold a key. (`package.json`, `README.md`, `docs/adr/0008-hosted-mcp-endpoint-follows-site-access.md`)
2. Four libraries fit the brief: the Vercel AI SDK, TanStack AI, LangChain.js and Mastra. All four are TypeScript, are on npm, and had a release in the last 30 days. Mastra is not a chat layer: it is a server framework for agents and workflows.
3. Provider coverage is wide in all four. For OpenAI, Anthropic, Gemini, Azure, Bedrock, Ollama, LM Studio and OpenRouter, switching provider means changing an adapter or a model string. It is not config-only in the Vercel AI SDK, TanStack AI or LangChain.js: each provider is its own package or import. Mastra is closest to config-only (`"provider/model"` string).
4. Tool calling and structured output (Zod schema in, typed object out) exist in all four, with one tool definition that works across providers.
5. Only two designs run with no server: the Vercel AI SDK (`DirectChatTransport` with an in-process agent) and LangChain.js (provider classes that set `dangerouslyAllowBrowser: true` themselves). TanStack AI ships a first-class BYOK store, but its BYOK sends the key to a server route on a header. TanStack AI can build a browser client, but its docs do not describe a browser-only chat. Mastra needs its server.
6. Browser-direct calls hit provider rules, not library rules. Anthropic needs the header `anthropic-dangerous-direct-browser-access: true`. The AI SDK Anthropic provider does not set it in the source I read. LangChain.js, TanStack AI and the Anthropic SDK do. Per-provider CORS behavior is `[unverified]` here (vendor docs are blocked).
7. Install size (measured, 2026-12-17, one provider): `ai` + `@ai-sdk/openai` is 31 MB on disk and 11 packages. TanStack AI core + OpenAI is 59 MB and 13. LangChain core + OpenAI is 114 MB and 25. `@mastra/core` alone is 110 MB and 145. The raw `openai` SDK is 37 MB and 1.
8. Retrieval is not required. Archidocs already has an MCP server with read tools, and every candidate can call tools or an MCP server. A model with search tools can find things in the Model without embeddings. Embedding helpers exist in all four if a team wants semantic search.
9. Mastra has telemetry on by default, with an environment variable to turn it off. Mastra also has an `ee/` directory under a source-available license, not open source. Neither fact blocks use, but both matter for a tool that holds private architecture data.
10. Limits: vendor docs sites were blocked, so I read docs from the repos. I did not run any library against a live provider. CORS behavior per provider is not verified. See "Limits".

## What Archidocs is (stack facts)

- Package `archidocs` 1.7.0-beta.16, MIT, ESM, Node >=22.18, bin `archidocs` (`package.json`).
- Runtime dependencies are few: `@modelcontextprotocol/server`, `@resvg/resvg-wasm`, `elkjs`, `yaml`, `zod` ^4.6.7 (`package.json`).
- The viewer is a Vite app in `viewer/` with React 19.3.1, `@xyflow/react`, `react-markdown` (`package.json` devDependencies). The viewer builds into `dist`.
- `archidocs dev` serves the viewer on `http://localhost:4321` (`README.md`).
- The Published Site serves each Workspace Bundle as a static file. The Hosted MCP Endpoint is a platform-agnostic fetch handler, read tools only, with no auth of its own. A team gates the whole site at its host (`docs/adr/0008-hosted-mcp-endpoint-follows-site-access.md`).
- Agents already read the Model through MCP (`README.md`: "Same answers for people and agents").
- Domain terms: Workspace, Project, Element, Model, Bundle, Published Site (`GLOSSARY.md`).

Fit rule used below: a candidate fits well if it works with React 19, Zod 4, Node 22, no required server, and it can reuse the MCP tools Archidocs already has.

## Comparison at a glance

Versions and dates come from `registry.npmjs.org` on 2026-12-17. "Last 30d" counts published versions since 2026-11-17.

| | Vercel AI SDK | TanStack AI | LangChain.js | Mastra |
|---|---|---|---|---|
| Core package | `ai` 7.1.9 | `@tanstack/ai` 1.15.0 | `langchain` 1.6.12 + `@langchain/core` 1.5.6 | `@mastra/core` 1.89.0 |
| License | Apache-2.0 | MIT | MIT | Apache-2.0, plus a separate source-available license for `ee/` |
| First release of the family | 2023 (`ai` name on npm dates from 2014, so first-publish date is not the project start) | 2025-12-04 | 2023-01-20 | 2024-10-02 |
| 1.0 / stable | `ai` 7.x, 2026-06-25 for 7.0.0 | 1.0.0 on 2026-10-22 | 1.x | 1.x |
| Releases, last 30d | 50 (`ai`) | 9 (`@tanstack/ai`) | 6 (`langchain`), 8 (`@langchain/core`) | 178 (`@mastra/core`) |
| React UI package | `@ai-sdk/react` 4.0.205 | `@tanstack/ai-react` 1.5.0 | `@langchain/react` 2.1.1 | `@mastra/react` |
| Other UI frameworks | Vue, Svelte, Angular | Vue, Solid, Svelte, Preact, Angular, Octane, Remix | not checked | not checked |
| Needs a server for chat | No (in-process transport exists) | Yes in documented flows | No (model classes run in browser); UI hook needs LangGraph server or custom transport | Yes |
| Install (one provider, measured) | 31 MB, 11 pkgs; with React hook 41 MB, 27 pkgs | 59 MB, 13 pkgs; with React hook 73 MB, 22 pkgs | 114 MB, 25 pkgs | 110 MB, 145 pkgs |

The package counts come from `npm ls --all --parseable` in an empty folder, `npm install --ignore-scripts`. The React rows add `react` and `react-dom`. Disk size is `du` of `node_modules`. These are install sizes, not browser bundle sizes. Browser bundle size is not measured.

Sources for the table: `registry.npmjs.org` (`npm view <pkg> license version time`), `vercel/ai/packages/ai/package.json@a4d3a8c`, `TanStack/ai/packages/*@648722d`, `langchain-ai/langchainjs/libs/*@978d242`, `mastra-ai/mastra/packages/core/package.json@e3c04f6`.

## Vercel AI SDK

Repo: https://github.com/vercel/ai (cloned at `a4d3a8c`, 2026-12-16).

### 1. License, maintenance, maturity

- Apache-2.0 (`vercel/ai/LICENSE@a4d3a8c`, `packages/ai/package.json`).
- Latest `ai` 7.1.9, published 2026-12-16. 50 versions in the last 30 days, 191 in 90 days (npm `time`).
- Major versions: 4.0.0 on 2024-11-18, 5.0.0 on 2025-07-31, 6.0.0 on 2025-12-22, 7.0.0 on 2026-06-25 (npm `time`). The API changes between majors. Expect migration work.
- Mature. The repo holds more than 80 packages, including 50+ provider packages (`vercel/ai/packages/`).

### 2. Provider coverage

- First-party packages: OpenAI, Azure, Anthropic, Google, Google Vertex, Amazon Bedrock, Mistral, Groq, and many more (`vercel/ai/content/providers/01-ai-sdk-providers/`).
- Local and compatible endpoints: `@ai-sdk/openai-compatible` with `createOpenAICompatible({ name, baseURL })`. LM Studio has a doc page that uses it (`content/providers/04-openai-compatible-providers/30-lmstudio.mdx`). Ollama is a community provider (`content/providers/05-community-providers/30-ollama.mdx`). OpenRouter has an npm provider `@openrouter/ai-sdk-provider` 3.1.0 (npm), which is a vendor package, not in the `vercel/ai` repo.
- Switching provider means installing another package and changing one import and model id. It is not a config file change. A plain string model id such as `'anthropic/claude-sonnet-5.5'` goes through the Vercel AI Gateway by default (`content/docs/02-getting-started/06-nodejs.mdx`). The Gateway is a hosted Vercel service. A BYOK team would import a direct provider instead.

### 3. Tools and structured output

- `tool({ inputSchema: z.object(...), execute })`. The schema is Zod or JSON Schema (`content/docs/03-ai-sdk-core/15-tools-and-tool-calling.mdx`).
- Multi-step tool loops through agents (`ToolLoopAgent`, `content/docs/03-agents/`).
- Structured output: `generateText` with `output: Output.object({ schema })` (`content/docs/03-ai-sdk-core/10-generating-structured-data.mdx`).
- A provider table in `content/providers/01-ai-sdk-providers/index.mdx` lists tool and object support per model. Support differs by model, so test the chosen models.
- MCP client: `@ai-sdk/mcp` with HTTP, SSE and stdio transports. Stdio sits in a separate entry `@ai-sdk/mcp/mcp-stdio` (`packages/mcp/package.json` exports). The package has an edge-runtime test config. This suggests the HTTP client avoids Node-only APIs. I did not run it in a browser `[unverified]`. Archidocs already exposes MCP over HTTP, so this could reuse the existing tools.

### 4. Streaming and UI

- UI hooks: `useChat`, `useCompletion`, `useObject` in `@ai-sdk/react`; packages also exist for Svelte, Vue and Angular (`packages/react`, `svelte`, `vue`, `angular`; `content/docs/04-ai-sdk-ui/01-overview.mdx`).
- The default `useChat` transport posts to `/api/chat` (`content/docs/04-ai-sdk-ui/21-transport.mdx`). That means a server route.
- No-server path: `DirectChatTransport({ agent })` calls the agent `stream()` in the same process (same doc). The doc does not say "browser". Core is documented as running in "Any JS environment (e.g. Node.js, Deno, Browser)" (`content/docs/02-getting-started/01-navigating-the-library.mdx`). Together these imply a browser-only chat is possible. I did not run it `[unverified]`.
- You can also write a custom transport. The hooks ship no styled components. UI kit "AI Elements" is a separate project (not checked).
- Peer range for `@ai-sdk/react`: React `^18 || ~19.0.1 || ~19.1.2 || ^19.2.1`. Archidocs uses 19.3.1, which fits (npm `peerDependencies`).

### 5. Key handling

- No BYOK guidance in the docs I searched (`content/docs`).
- Each provider factory takes `apiKey`, `baseURL` and `headers` (for Anthropic: `vercel/ai/packages/anthropic/src/anthropic-provider.ts@a4d3a8c`, lines 154-174). So the caller can pass a user key at runtime.
- Browser use against Anthropic: the repo contains no `anthropic-dangerous-direct-browser-access` string (grep over `packages/` and `content/`). A browser caller would have to add that header through `headers`. This is inference from source, not a tested result.
- No built-in CORS help.

### 6. Size

- Install 31 MB, 11 packages for `ai` + `@ai-sdk/openai` + `zod`. With `@ai-sdk/react` and React: 41 MB, 27 packages (measured).
- `ai` has 3 dependencies: `@ai-sdk/gateway`, `@ai-sdk/provider`, `@ai-sdk/provider-utils` (npm). Unpacked sizes: `ai` 8.8 MB, `@ai-sdk/openai` 4.6 MB, `@ai-sdk/react` 0.36 MB (npm `dist.unpackedSize`).

### 7. Retrieval

- `embed`, `embedMany`, `cosineSimilarity` in core (`content/docs/03-ai-sdk-core/30-embeddings.mdx`). `rerank` also exists (`31-reranking.mdx`). No vector store. A team picks one.
- Not needed if the chat uses tools over the Model.

### Fit for Archidocs

- Best match for the React 19 + Zod 4 viewer: `useChat` plus a custom or direct transport.
- Works in two layouts: (a) browser only, with `DirectChatTransport` and a user key kept in the tab; (b) a server route in the Hosted MCP Endpoint wrapper.
- Reuse of the existing MCP server through `@ai-sdk/mcp` is the natural way to give the model Model-search tools. Browser use of that client is untested.
- Cost: frequent major versions, and each provider is a separate package, so a "any provider" settings screen needs a provider list and dynamic imports.

## TanStack AI

Repo: https://github.com/TanStack/ai (cloned at `648722d`, 2026-12-16).

### 1. License, maintenance, maturity

- MIT (npm `license`).
- First publish 2025-12-04; 1.0.0 on 2026-10-22 (npm `time`). The youngest candidate. 9 releases of `@tanstack/ai` in the last 30 days, 30 in 90 days.
- The repo README claims a 2026 JavaScript Open Source Award (`README.md`). I did not verify that claim.
- The repo has 90+ packages (adapters, sandboxes, framework bindings). Many are niche.

### 2. Provider coverage

- Adapters: OpenAI, Anthropic, Gemini, Vertex, Bedrock, Ollama, OpenRouter, Mistral, Groq, Grok, Cohere, a Vercel Gateway adapter, and more (`TanStack/ai/docs/adapters/`).
- Azure: `createAzureOpenaiText` in `@tanstack/ai-openai` (`docs/adapters/openai-advanced.md`).
- Local and compatible: `openaiCompatible` with `baseURL` for LM Studio, vLLM, LiteLLM, DeepSeek and others (`docs/adapters/openai-compatible.md`).
- Switching is an adapter swap, one import per provider. A `runtime-adapter-switching` doc exists (`docs/advanced/runtime-adapter-switching.md`, not read in depth).

### 3. Tools and structured output

- `toolDefinition({ name, description, inputSchema, outputSchema })` then `.server()` or `.client()` (`docs/getting-started/overview.md`). Standard Schema is accepted (Zod, Valibot).
- Client tools run in the browser, so the model could call a tool that reads the Model already loaded in the viewer.
- Structured output: pass `outputSchema` to `chat()` (`docs/structured-outputs/overview.md`).
- MCP client `@tanstack/ai-mcp`. Its doc says MCP tools run on the server and "never in browser code" (`docs/tools/mcp.md`). So the MCP route needs a server.

### 4. Streaming and UI

- Server side: `chat()` returns a stream; `toServerSentEventsResponse` makes a `Response`. Client side: `useChat` with `fetchServerSentEvents('/api/chat')` (`docs/getting-started/overview.md`).
- Hooks for React, Vue, Solid, Svelte, Preact, Angular, Octane, Remix (`docs/api/`). No styled components. A "standard UI" package exists (`packages/ai-standard-ui`, not read).
- Stream protocol is AG-UI, an open protocol (`docs/comparison/vercel-ai-sdk.md`; this page is the project's own comparison, so treat its claims as the vendor's view).
- No-server path: `useChat` accepts a custom `connect` adapter or an in-process `stream()` function that returns an `AsyncIterable` (`docs/transports/custom.md`, `docs/transports/server-functions.md`). The docs frame this for server functions, not for a browser calling a provider. I found no browser-only recipe `[unverified]`.
- The adapters read keys from arguments, and the docs say not to send `OPENAI_API_KEY` to the browser (`docs/getting-started/quick-start.md`). The OpenAI base client and the Anthropic client both support `dangerouslyAllowBrowser` (`packages/openai-base/src/client/client.ts`, `packages/ai-anthropic/src/client/index.ts`). Anthropic then sends the direct-browser header.

### 5. Key handling

- The only library with a documented BYOK feature: `defineByok` in `@tanstack/ai-react/byok` (`docs/advanced/byok.md`).
  - The key lives in the browser. Storage is passkey-encrypted when the browser supports passkeys, else in tab memory (`defaultByokStorage()`, `memoryStorage()`).
  - `useChat({ byok, forwardedProps: { provider } })` sends the key on an `x-byok-<id>` header to the app's own server route.
  - The server reads it with `getByokKey` and uses it for one call. The doc says the server does not store it.
  - `keyedAdapters` lets users choose between OpenAI and Anthropic, each with their own key.
  - A server-side alternative stores keys per user in a `CredentialStore` (`docs/advanced/server-keys.md`).
- Consequence: the BYOK flow needs a server route. It protects the key from page storage better than a raw string, but the key still passes through the team's server.
- No CORS guidance, because the documented design avoids browser-direct calls.

### 6. Size

- Install 59 MB, 13 packages for `@tanstack/ai` + `@tanstack/ai-openai` + `zod`. With `@tanstack/ai-react` and React: 73 MB, 22 packages (measured).
- `@tanstack/ai` has 7 dependencies and an optional `@opentelemetry/api` peer (npm). Unpacked sizes: `@tanstack/ai` 6.7 MB, `@tanstack/ai-openai` 1.2 MB, `@tanstack/ai-react` 0.5 MB (npm). The core package has no `zod` dependency in its list; Zod is yours to install.

### 7. Retrieval

- `embed()` with OpenAI, Cohere, Gemini, Mistral, Bedrock, Ollama and gateways (`docs/embeddings.md`). A `rerank` doc and a memory package exist (`docs/rerank/`, `docs/memory/`). No vector store of its own was confirmed.

### Fit for Archidocs

- Best BYOK ergonomics of the four: a ready key store and header convention. The price is a server route per team, which Archidocs does not have. The Hosted MCP Endpoint wrapper or `archidocs dev` could host that route. It would be new surface.
- Isomorphic client tools suit a viewer that already holds the Model in memory.
- Risks: youngest project (1.0 in October 2026), large package family, and the MCP client is server-only.

## LangChain.js

Repo: https://github.com/langchain-ai/langchainjs (cloned at `978d242`, 2026-12-16). Some UI code lives in a second repo, `langchain-ai/langgraphjs`, which I did not clone.

### 1. License, maintenance, maturity

- MIT (npm `license`, `README.md`).
- `langchain` first published 2023-01-20. 6 releases in the last 30 days, 21 in 90. `@langchain/core` 8 and 26 (npm `time`).
- Mature and widely used, with a large integration set. It is a broad framework: agents (`createAgent`), LangGraph for orchestration, LangSmith for tracing (`README.md`).
- Version 1.x of `langchain` is a smaller core. The older API moved to `libs/langchain-classic`.

### 2. Provider coverage

- `initChatModel` maps provider names to packages: OpenAI, Anthropic, Azure OpenAI, Google, Ollama, Mistral, Groq, Bedrock, DeepSeek, xAI, Cerebras, Fireworks, Together, Perplexity, Cohere (`libs/langchain/src/chat_models/universal.ts`, `MODEL_PROVIDER_CONFIG`). Provider packages also exist for OpenRouter and others (`libs/providers/`).
- Compatible endpoints: `ChatOpenAI` takes `configuration` (the OpenAI client options, including `baseURL`) (`libs/providers/langchain-openai/src/chat_models/base.ts`). Use it for LM Studio.
- Switching is a model-string change with `initChatModel("provider:model")`, but each provider package must be installed. The helper loads the package by name at run time.

### 3. Tools and structured output

- `tool(fn, { name, description, schema })` in `@langchain/core/tools`. `model.bindTools` and `createAgent` use it.
- `withStructuredOutput` on chat models (`libs/langchain-core/src/language_models/chat_models.ts`).
- MCP: `@langchain/mcp-adapters` 2.0.3 turns MCP tools into LangChain tools (`libs/langchain-mcp-adapters/README.md`). It requires Node 20.10+. Browser use is not documented `[unverified]`.

### 4. Streaming and UI

- Models stream tokens. The README lists "Browser" among supported environments (`README.md`).
- React hook: `@langchain/react` `useStream` connects to an agent on a LangGraph Agent Server by `apiUrl` and `assistantId`. A custom transport can point it at your own backend (npm README of `@langchain/react` 2.1.1). So the polished hook assumes a server. A browser-only chat would call the model class directly and own its message state.
- No styled components in the hook package.

### 5. Key handling

- No BYOK guidance found in the repo docs.
- The OpenAI and Anthropic wrappers create their clients with `dangerouslyAllowBrowser: true` already set (`libs/providers/langchain-openai/src/chat_models/base.ts:635`, `libs/providers/langchain-anthropic/src/chat_models.ts:1692`). That makes browser-direct calls possible with a user key, and for Anthropic it turns on the direct-browser header through the Anthropic SDK (`anthropics/anthropic-sdk-typescript/src/client.ts:2287@968a282`). The library defaults hide the risk, so the team must warn users.
- Tracing to LangSmith is controlled by `LANGSMITH_TRACING` environment variables (`libs/langchain-core/src/utils/callbacks.ts`). A browser build has no `process.env`, so it should stay off, but I did not test it `[unverified]`. Architecture data would leave the machine if tracing were on.

### 6. Size

- Install 114 MB, 25 packages for `langchain` + `@langchain/core` + `@langchain/openai` + `zod` (measured).
- `@langchain/core` has 7 dependencies including `langsmith` and `js-tiktoken`; `langchain` adds `@langchain/langgraph` (npm). Unpacked size: `@langchain/core` 8.0 MB, `langchain` 3.5 MB, `@langchain/langgraph` 4.7 MB, `@langchain/openai` 2.3 MB (npm).

### 7. Retrieval

- Strongest: `Embeddings` and `VectorStore` base classes in core (`libs/langchain-core/src/embeddings.ts`, `vectorstores.ts`), an in-memory vector store in `langchain-classic` (`libs/langchain-classic/src/vectorstores/memory.ts`), text splitters, and many vector store packages (`libs/providers/`: pgvector, pinecone, qdrant, and others).
- Not needed for tool-based search of the Model.

### Fit for Archidocs

- Works with browser-direct calls with the least extra code, because provider wrappers allow it. Largest install of the three chat-oriented options and the heaviest concepts (runnables, graphs, tracing).
- The React hook targets a LangGraph server, so Archidocs would write its own chat UI state on top of model streaming.
- Good choice only if the team wants LangGraph or LangSmith later. It brings no extra value for a single chat with a few tools.

## Mastra

Repo: https://github.com/mastra-ai/mastra (cloned at `e3c04f6`, 2026-12-17).

### 1. License, maintenance, maturity

- Apache-2.0 for most code. Code under any `ee/` directory is under a separate "Enterprise Edition License", which is source-available and "not open source" (`mastra-ai/mastra/LICENSE.md@e3c04f6`, `ee/LICENSE`, `docs/src/content/en/docs/license.mdx`). The doc says whether you need a license depends on which features you configure, and every feature works without a license in development and testing. Features named: `@mastra/core/auth/ee`, `agent-builder/ee`, `identity/ee`, `@mastra/editor/ee`.
- First release 2024-10-02. 178 releases of `@mastra/core` in the last 30 days, 580 in 90 days (npm `time`). Very fast cadence. Core version 1.89.0.
- It is a full framework: agents, workflows, memory, storage, evals, observability, a Studio UI, deployers (`README.md`, `packages/`).

### 2. Provider coverage

- A model router with "320 providers, 9547 models", written as `"provider/model"` strings. It reads the key from an environment variable such as `ANTHROPIC_API_KEY` (`docs/src/content/en/models/index.mdx`, auto-generated page, so the counts are the project's own).
- Provider pages exist for OpenAI, Anthropic, Google, Azure, Amazon Bedrock, Ollama, LM Studio, and gateways such as OpenRouter and Azure OpenAI (`docs/src/content/en/models/providers/`, `gateways/`).
- Custom compatible endpoint: `model: { id: "custom/my-model", url: "http://.../v1" }` (same page).
- Switching is closest to config-only: change the string.

### 3. Tools and structured output

- Agents with tools (`docs/src/content/en/docs/agents/tools.mdx`) and `structuredOutput` (`agents/structured-output.mdx`). Human-in-the-loop and client tools through AI SDK `useChat` (`agents/human-in-the-loop.mdx`).
- MCP client and server packages (`packages/mcp`).

### 4. Streaming and UI

- Mastra runs as a server (Hono-based; `hono` and `ws` are core dependencies, `packages/core/package.json`). `@mastra/react` gives a provider and hooks that talk to a Mastra server by `baseUrl` (`client-sdks/react/README.md`). It needs React 19+.
- There is also an adapter for the AI SDK UI: `@mastra/ai-sdk` (`client-sdks/ai-sdk`). So Mastra is not a replacement for a chat UI hook; it sits behind one.
- The `@mastra/core/browser` export is browser automation (a `MastraBrowser` class), not a browser runtime for the framework (`packages/core/src/browser/index.ts`).
- Browser-only use is not a supported shape.

### 5. Key handling

- Keys come from environment variables on the server (`docs/src/content/en/models/index.mdx`). No BYOK guidance found `[unverified: not every docs page read]`.
- Telemetry: a PostHog client is on by default and is disabled only when `MASTRA_TELEMETRY_DISABLED` is set to a truthy value (`packages/core/src/telemetry/posthog.ts`). The usage-telemetry file reports token-count metrics by provider and model (`packages/core/src/telemetry/usage-telemetry.ts`). I did not audit every event, so I do not claim what content is or is not sent.

### 6. Size

- Install 110 MB, 145 packages for `@mastra/core` + `zod` (measured). `@mastra/core` unpacked size is 46 MB; it has 30 direct dependencies (npm). By far the heaviest.

### 7. Retrieval

- `@mastra/rag` with document, graph-RAG and rerank tools, `@mastra/fastembed` local embeddings, and a docs section called "knowledge" (`packages/rag/src`, `packages/fastembed`, `docs/src/content/en/docs/knowledge/`).

### Note on the AI SDK relationship

- Mastra core depends on AI SDK provider packages only for their types and utilities: `@ai-sdk/provider` and `@ai-sdk/provider-utils`, pinned under several major versions as aliases (`packages/core/package.json`, dependencies). It does not list the `ai` package in its dependencies or peer dependencies. The docs treat the AI SDK UI as an integration for the front end.

### Fit for Archidocs

- Poor fit for a bring-your-own-key, opt-in, mostly static feature. It wants its own long-running server, storage and deployment, and it is the heaviest install.
- Good fit only if Archidocs wants to ship a full agent server (memory, workflows, evals) as its own product surface.

## Other options

### Thin approach: provider SDKs and OpenAI-compatible endpoints

- `openai` 7.77.0, Apache-2.0, one package, no runtime dependencies besides optional peers (npm). `baseURL` points it at any OpenAI-compatible server. The README shows Azure and Bedrock entry points (`openai/openai-node/README.md@8071af7`, lines 548-607). LM Studio, Ollama and OpenRouter also speak this API (vendor claim, not checked in their repos `[unverified]`).
- Browser: off by default. Set `dangerouslyAllowBrowser: true`. The README explains the risk and lists "internal tools" as an acceptable case (`README.md` lines 881-895).
- Tools: the SDK has tool-runner helpers and Zod helpers (`src/helpers/zod.ts`, `src/lib/ChatCompletionRunner.ts`, `src/lib/RunnableFunction.ts`). Streaming is built in.
- Anthropic: its own SDK `@anthropic-ai/sdk` 1.22.0 sets `anthropic-dangerous-direct-browser-access: true` when `dangerouslyAllowBrowser` is on (`anthropic-sdk-typescript/src/client.ts:2287@968a282`). Gemini also has an OpenAI-compatible endpoint `[unverified: Google docs not in repo]`.
- Trade-offs: no chat UI, no message state, no multi-provider abstraction beyond the OpenAI wire format. Anthropic and Gemini via native APIs need extra code or a gateway. Smallest footprint, most code to write, and it ties tool calling to the OpenAI schema.
- Fit: lowest dependency cost for a minimal viewer panel that supports "OpenAI-compatible" endpoints only. It matches the Archidocs preference for few dependencies (see `package.json`). It does not meet "any provider" without a gateway such as OpenRouter.

### UI-only: assistant-ui

- `@assistant-ui/react` 0.15.40, MIT, React components for chat UX; 4 releases in 30 days (npm). It is a front-end layer that pairs with a back end. Not evaluated in depth. Worth a look only if the team wants ready-made chat components on top of one of the libraries above.

### Dropped or not evaluated

- LlamaIndex.TS: the `llamaindex` package has no release after 2025-12-31 on npm (`time`); the `@llamaindex/core` package was modified 2026-12-01. RAG-focused. Not evaluated further.
- Genkit (Google, Apache-2.0, 1.45.0, 4 releases in 30 days, npm): flow-and-plugin framework built for a server runtime. Not evaluated further.
- CopilotKit: 31 direct dependencies, includes charting and map libraries (npm `@copilotkit/react-core`). A full copilot product, not an LLM-agnostic chat layer. Not evaluated further.
- `@openrouter/sdk`: a client for one gateway, not LLM-agnostic. The OpenRouter provider for the AI SDK has had one release in 90 days (npm `time`).

## Cross-cutting facts

### Browser-direct calls and CORS

- OpenAI, Anthropic and the other SDKs block browser use by default. Each documents the override (`dangerouslyAllowBrowser`).
- Anthropic requires one extra header for browser requests. The Anthropic SDK and TanStack AI send it. The AI SDK Anthropic provider source does not mention it.
- CORS behavior of OpenAI, Gemini, Azure, Bedrock, Ollama, LM Studio and OpenRouter is `[unverified]`: the vendor docs are blocked here. Ollama and LM Studio run on `localhost` and need their own CORS or origin setting `[unverified]`. An HTTPS Published Site calling an HTTP `localhost` server also hits mixed-content rules in some browsers `[unverified]`.
- No library removes these limits. A same-origin proxy (a Worker or server route) removes CORS problems but holds the key in transit.

### Tools versus whole Model in context

- All four candidates support tool calls with Zod or JSON Schema. Archidocs already has read tools on its MCP server, so the tool list may already exist as a spec.
- The Model of a large Workspace may exceed a context window. The `examples/big-bank` Workspace is a fictional five-Team example (`README.md`); I did not measure its token size.

### Privacy

- Every chat sends tool results and prompts to the provider the team picked. In a BYOK design the team owns that choice. Mastra telemetry and LangSmith tracing are extra outbound paths to check and turn off.

## Open questions for the grilling session

Answered in the grilling session of 2026-12-17: see ADR 0017 and #512.

1. Where does the key live? Options: browser tab memory, browser storage encrypted with a passkey (TanStack AI `defineByok`), a server route, or an environment variable on the team's host. This choice decides which libraries fit.
2. Is there a server at all? A static Published Site with a browser-only chat needs the Vercel AI SDK direct transport, LangChain.js model classes or raw SDKs. A server route fits TanStack AI and the Hosted MCP Endpoint wrapper. Does the team accept a new route beside `/mcp`?
3. Do we support the "key never leaves the browser" promise? If yes, we must accept provider CORS limits and the `dangerouslyAllowBrowser` warnings, and say so in the UI.
4. Which providers must work on day one: OpenAI-compatible only, or also native Anthropic, Gemini, Azure and Bedrock? Native Bedrock and Azure browser calls need signed requests or tokens `[unverified]`.
5. Tools or context? Do we expose the existing MCP read tools, write new Model-search tools, or paste a Model summary into the prompt? How big is a typical Workspace in tokens, and what is the largest we must support?
6. Should the chat reuse the MCP client against the same-origin `/mcp`, or call Model functions directly in the viewer? The TanStack AI MCP client is server-only. The AI SDK MCP client is untested in a browser.
7. Do we need embeddings? Only if tool-based search cannot find things by meaning. If yes, where do vectors live, and which provider embeds?
8. Privacy: does the Model go to a third-party provider? Do we show a notice, allow a per-Project exclusion, or let a team point at a local model only? How do we make sure no telemetry or tracing leaves (Mastra default, LangSmith env)?
9. Write access: may the chat edit the Model, as the local MCP server can? The hosted endpoint is read-only (ADR 0008). A chat should likely start read-only.
10. Opt-in packaging: is the chat an optional install (`archidocs` extra dependency, dynamic import) or built into the viewer bundle? Install size ranged from 31 MB to 110 MB above, so this matters for `npx archidocs`.
11. Maintenance appetite: the AI SDK ships frequent majors, TanStack AI is 2 months past 1.0, LangChain.js is a large surface. How much churn will the team take on?
12. UI: build the chat panel on the viewer's own components (React, `react-markdown` already present), or adopt a component kit such as assistant-ui?
13. Evaluation: how does the team test answer quality? Several candidates ship test or eval helpers (AI SDK `55-testing.mdx`, TanStack AI `docs/evaluate`, Mastra evals). I did not compare them.

## Limits

- Vendor docs sites (`ai-sdk.dev`, `tanstack.com/ai`, `docs.langchain.com`, `mastra.ai`, `docs.anthropic.com`, provider CORS pages) are not reachable here. I read each project's docs from its own repo instead. Where a fact would only appear on a blocked site, I marked it `[unverified]`.
- `gh api` for the four repos was refused, so I cloned each with `git clone --depth 1` and read files at the commits named above. Commit counts and star counts are not in this note because the clones are shallow. Release data comes from npm `time` only.
- I did not run any library against a live provider, and I did not run any code in a browser. Statements about browser-only use are read from source and docs.
- `@langchain/react` behavior comes from its npm README. Its source lives in `langchain-ai/langgraphjs`, which I did not clone.
- Install sizes are for one provider each and include the React hook only where stated. They are install sizes, not browser bundle sizes.
- Several version numbers and model names in the repos are newer than my training data. I report them as found.
- Mastra telemetry: I read the enable check and the file header, not every event payload.
- Maintenance for LlamaIndex.TS, Genkit, CopilotKit and assistant-ui is from npm metadata only.
