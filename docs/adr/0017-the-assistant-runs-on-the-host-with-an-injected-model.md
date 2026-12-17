# The Assistant runs on the host, with a model the host injects

A Published Site is static, so it has nowhere to keep a provider credential. The Assistant therefore talks to a Hosted Chat Endpoint, not to a provider. The endpoint ships as `archidocs/chat`, a web-standard `(Request) => Promise<Response>` handler with the same shape and the same reach as the Hosted MCP Endpoint (ADR 0008): built once from the site's public URL, read tools only, a `fetch` option for gated sites, and no auth of its own. The host's wrapper mounts it, conventionally at `/chat`, and gives it a ready-made AI SDK `LanguageModel`. The host picks the provider and holds the credential. Archidocs depends on `ai` as an optional peer and ships no provider package, so a new provider never needs an Archidocs release.

The endpoint answers with the same read tools as the Hosted MCP Endpoint, from one shared registration, called in the same process. It keeps no conversation: the browser tab holds it and sends it with each question. The model names things by qualified id, and the viewer turns each id it finds in its loaded Workspace Bundle into a link to that Place, so the model never writes a URL.

## Considered Options

- **Each reader brings a key in the browser.** Rejected: every reader needs their own subscription, and browser-direct calls depend on each provider's CORS rules and special headers.
- **A provider package, or a list of providers, inside Archidocs.** Rejected: it grows `npx archidocs` for everyone and ties Archidocs releases to provider SDKs.
- **The whole Model in the prompt, or embeddings.** Rejected: the MCP read tools already find things, and one set of tools keeps the same answers for people and agents.
- **Calling `/mcp` over HTTP.** Rejected: a gated site would need a second credential path for the endpoint's own calls.
- **TanStack AI, LangChain.js or Mastra.** See `docs/research/llm-chat-sdk-options.md`. The AI SDK had the smallest install and tool calls on every provider. The cost is its frequent major releases.

## Consequences

`archidocs dev` cannot run the host's wrapper, so it builds its model from `ARCHIDOCS_CHAT_MODEL` (`provider:model-id`) and imports that provider's package only when the user installed it. Rate limits stay the host's job. The endpoint caps tool steps and question length. The viewer shows which provider receives the questions and parts of the Model.
