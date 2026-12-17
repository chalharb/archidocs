# Feature #512: the Assistant

The `/implement-spec 512` run. Spec: chalharb/archidocs#512; design in ADR 0017 and `GLOSSARY.md` (landed in #514).

## 2026-12-16

- Integration branch `feat/512-assistant-integration` cut from `beta` at `chalharb/archidocs@fb5ab3a`.
- Task graph: #515 (chat endpoint) had no blockers. #516 (guardrails), #517 (drawer) and #520 (`archidocs dev`) wait on #515. #518 (Place links) and #519 (`chat: false`) wait on #517. #521 (docs, and the manual check against a real provider) waits on #516, #519 and #520.
- #515 started first, on opus (its `Model` field).
- #515 merged at `chalharb/archidocs@94dac35`. As of that commit, `createChatEndpoint` (`src/chat/hosted.ts`) answers a `GET` probe `{ endpoint, provider, model }` and a `POST` of `{ messages, at? }`. The request's `at` is each tool call's default Revision, and the model can name another one, so history questions work. `@modelcontextprotocol/client` became a second optional peer beside `ai`, so a host installs both and a provider package. A provider failure arrives as an `error` chunk in a 200 stream.
- `ai` loads Node built-ins through `@vercel/oidc` unless the bundler sets the `browser` condition (Wrangler does by default). The node-free test uses that condition for the chat entry only.
- #516, #517 and #520 then started in parallel on sonnet.
- #516 merged at `chalharb/archidocs@5069b95`. As of that commit, the caps are `maxQuestionChars`, `maxSteps`, `maxOutputTokens` (per answer), `maxHistoryTurns` and `maxHistoryChars`; a `guard` that throws refuses the question; the last message must be a user question, or the answer is a 400. A provider that reports no output tokens is bounded by `maxSteps` only.
- #520 merged at `chalharb/archidocs@3ced790`. As of that commit, `dev` looks up `ai`, the MCP client and the provider package from Archidocs's own folder, then from the user's folder (a `registerHooks` resolve hook limited to those three packages), which covers `npx`. `/chat` refuses a foreign `Origin`, and `--host` beyond loopback turns the Assistant off. No real provider package and no real `npx` run was tested; #521 covers the first.
- #517 merged at `chalharb/archidocs@a6372d6`. As of that commit, the drawer opens from "Ask" in the Rail or with `A`; `viewer/src/assistant.ts` probes `./chat` on load; the chat code (`AssistantChat.tsx`) is a lazy chunk that loads when the drawer first opens. A site with no endpoint makes one 404 request on load.
- #518 and #519 then started in parallel on sonnet. #518 was also told to show a URL the model writes as plain text, because ADR 0017 says the model never writes one.
- #519 merged at `chalharb/archidocs@aeab77b`. As of that commit, `viewer.chat` (default true) is in the Bundle, the latest Bundle decides even when a past Revision is shown, and the probe starts once that Bundle has loaded.
- `beta` at `chalharb/archidocs@28fc817` (#510, presenting a Tour) was merged in at `7f4e5ed`.
- #518 merged on 2026-12-16. As of that merge, `viewer/src/place-links.ts` links Elements, Views, ADRs, Tours and Deployments by id, in that order when one id names several kinds; Teams, Environments and Targets stay text, and so does any URL the model writes. `stopPlace` moved to `navigate.ts`.
- #521's docs merged on 2026-12-16: the guides "Add the Assistant" and "Ask the Assistant". Its check against a real provider stayed open, waiting for the maintainer's credential.
- `test/chat/hosted-teardown.test.ts` failed once under load in the #518 worktree and passed in 8 parallel reruns.
- The review gate ran on `chalharb/archidocs@9fb4bb0` (standards, spec, and ponytail with security, all opus). It found that `at` reached the system prompt unchecked, that tool results had no cap, and that a cap could end an answer with no message. An opus fix round closed 22 of 23 findings and part of the last at `chalharb/archidocs@f54b6e9`: as of that commit `maxToolChars` (100,000) caps tool results, a body over 1 MB is a 413, the stream's metadata carries `finishReason`, and Teams, Environments and Targets link too (this supersedes the #518 line above).
- The one-off failure of `hosted-teardown.test.ts` was probably a Node `Request` that was garbage collected and stopped passing on its abort. `whenDone` now holds the request, for `/mcp` as well. `serveHttp` in `src/mcp/http.ts` may have the same gap; it was not tested.
- Open, for the maintainer: the optional peer `ai@^7` makes `npm install archidocs` fail with ERESOLVE in a project on `ai` 5 or 6.
