# The Assistant runs on the host, with a model the host injects

A Published Site is static, so it has nowhere to keep a provider credential. The Assistant therefore talks to a Hosted Chat Endpoint, not to a provider. The endpoint ships as `archidocs/chat`, a web-standard `(Request) => Promise<Response>` handler with the same shape and the same reach as the Hosted MCP Endpoint (ADR 0008): built once from the site's public URL, read tools only, a `fetch` option for gated sites, and no auth of its own. The host's wrapper mounts it, conventionally at `/chat`, and gives it a ready-made AI SDK `LanguageModel`. The host picks the provider and holds the credential. Archidocs depends on `ai` and the MCP client as optional peers and ships no provider package, so a new provider never needs an Archidocs release.

The endpoint answers with the same read tools as the Hosted MCP Endpoint, from one shared registration, called in the same process. It keeps no conversation: the browser tab holds it and sends it with each question. The model names things by qualified id, and the viewer turns each id it finds in its loaded Workspace Bundle into a link to that Place, so the model never writes a URL.

**Guardrails bound cost, not topic.** No prompt stops a determined user, so the hard limits are caps: tool steps, question length, output tokens per answer, tool results read per question (100,000 characters), and history read (the last 10 turns, 20,000 characters). The host can change each. The system prompt keeps the model to this Workspace and refuses anything else with one fixed sentence. The handler takes an optional `guard(question)` hook for a host's own moderation or on-topic check, and ships none by default. Building the handler requires `access: 'gated' | 'public'`, as `mcp --http` requires `--public`, so nobody opens a public chat on their bill by mistake. The choice changes nothing at run time, because the handler cannot see the host's gate: it only makes the host state the site's reach. `archidocs dev` passes `'gated'`, because only the local machine reaches it. Because the tab holds the conversation, a client can send an invented history; the caps bound the harm, and signing each answer is the next step if misuse appears.

## Considered Options

- **Each reader brings a key in the browser.** Rejected: every reader needs their own subscription, and browser-direct calls depend on each provider's CORS rules and special headers.
- **A provider package, or a list of providers, inside Archidocs.** Rejected: it grows `npx archidocs` for everyone and ties Archidocs releases to provider SDKs.
- **The whole Model in the prompt, or embeddings.** Rejected: the MCP read tools already find things, and one set of tools keeps the same answers for people and agents.
- **Calling `/mcp` over HTTP.** Rejected: a gated site would need a second credential path for the endpoint's own calls.
- **Signed answers, or dropping earlier answers from the history.** Deferred: signing needs a second secret from the host, and dropping answers weakens follow-up questions. The caps limit what an invented history can buy.
- **Rejecting answers that made no tool call.** Rejected: "what can you do?" would fail, and a jailbreak can make one useless call.
- **TanStack AI, LangChain.js or Mastra.** See `docs/research/llm-chat-sdk-options.md`. All four call tools, and tool support differs by model in each. The AI SDK had the smallest install, takes a ready-made model object that keeps provider packages out of Archidocs, and has a React hook that fits the viewer. The cost is its frequent major releases.

## Consequences

`archidocs dev` cannot run the host's wrapper, so it builds its model from `ARCHIDOCS_CHAT_MODEL` (`provider:model-id`) and imports that provider's package only when the user installed it. Rate limits stay the host's job. The endpoint caps tool steps and question length. The viewer shows which provider receives the questions and parts of the Model.
