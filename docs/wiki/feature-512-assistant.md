# Feature #512: the Assistant

The `/implement-spec 512` run. Spec: chalharb/archidocs#512; design in ADR 0017 and `GLOSSARY.md` (landed in #514).

## 2026-12-16

- Integration branch `feat/512-assistant-integration` cut from `beta` at `chalharb/archidocs@fb5ab3a`.
- Task graph: #515 (chat endpoint) had no blockers. #516 (guardrails), #517 (drawer) and #520 (`archidocs dev`) wait on #515. #518 (Place links) and #519 (`chat: false`) wait on #517. #521 (docs, and the manual check against a real provider) waits on #516, #519 and #520.
- #515 started first, on opus (its `Model` field).
- #515 merged at `chalharb/archidocs@94dac35`. As of that commit, `createChatEndpoint` (`src/chat/hosted.ts`) answers a `GET` probe `{ endpoint, provider, model }` and a `POST` of `{ messages, at? }`. The request's `at` is each tool call's default Revision, and the model can name another one, so history questions work. `@modelcontextprotocol/client` became a second optional peer beside `ai`, so a host installs both and a provider package. A provider failure arrives as an `error` chunk in a 200 stream.
- `ai` loads Node built-ins through `@vercel/oidc` unless the bundler sets the `browser` condition (Wrangler does by default). The node-free test uses that condition for the chat entry only.
- #516, #517 and #520 then started in parallel on sonnet.
