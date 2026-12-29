# Implementer traps

Traps an implementer hits again unless the brief names them. Each is the thing to do. Briefs point here for the areas a ticket touches.

## Running checks

- Run `pnpm test` and `pnpm docs:test` one after the other; together they produce spurious failures in `pnpm test`.
- After a merge or rebase that changes `pnpm-lock.yaml`, run `pnpm install --frozen-lockfile` before reading a failure as a regression.
- Write a full test run to a file and grep it, rather than piping it to `tail`, which loses the names of the failures. When failures are timeouts that change from run to run, check `uptime`: on a busy machine run `pnpm vitest run --maxWorkers=2`, and Playwright with `--workers=1`.
- `e2e/serve.ts` builds the viewer and the fixture sites once, at start-up. Restart it after a CSS or TSX edit, or screenshots and e2e show the old build. Run it on your own `E2E_PORT`, so Playwright does not reuse another session's server.
- On macOS, `sed -i` needs an empty suffix (`sed -i ''`); without it the edit fails and a `&&` chain skips the rest. Use the Edit tool for multi-line changes.
- Stop a server by the pid you started, never with `pkill -f`: every worktree's server has the same command line, so the pattern also ends another session's test run.

- Commit edits to `examples/` before `pnpm docs:test`: a `dry_run` test in `test/reference.test.ts` asserts a clean `git status` there.
- YAML typed inline on a docs page fails `website/test/samples.test.ts` when it has a top-level Model key (`teams:`, `services:`). Use `file=`, or a fragment without that key.
- Docs screenshots are shot at docs-build time from the example Workspaces (`website/src/screenshots.ts`) and never committed. To change one, change the example it shoots.

## Changing the schema

- A new required Target field breaks inline YAML in tests, the failing and passing example Workspaces each rule in `src/core/rules/` carries, and `website/samples/`, not only `*.yaml`. A new Bundle field breaks every test asserting a whole target, deployment or Element object, or a Bundle's key order (`test/core/load.test.ts`, `test/core/elements.test.ts`, `test/mcp/server.test.ts`). A new Target field shown in `get_deployments` changes `TargetStep` and `chain()` in `src/core/deployments.ts`, the `targetPath` pick in `src/mcp/schemas.ts` and the whole-object `targetPath` expectations together, or MCP output validation fails. Grep `kind:` and a known Bundle field (`address: null`, `instances: 1`) across `test/`, `examples/`, `website/samples/` and `src/core/rules/`.
- Adding a line to a fixture, example or sample shifts the hard-coded `line:` numbers in test expectations and docs pages (`test/`, `examples/`, `website/samples/`, `website/src/content/docs/`). Search for them before reading a failure as a regression.
- A new Service `type` goes in `SERVICE_TYPES` in `src/schema/workspace.ts` (the one list; `bundle.ts`, `load.ts` and the viewer Key read it), then `typeLabel` in `src/render/structural.ts` if its label isn't the capitalised type, `KIND_ICON` in `viewer/src/Canvas.tsx`, and the predicates under `ownType` in `src/core/gaps.ts`. Prose copies go stale silently: the `listGaps` docblock in `src/core/gaps.ts`, the gap table in `guide/fill-gaps/SKILL.md` (`test/core/gaps.test.ts` fails when its fields and `gapNames` differ, but not on a changed condition), the `list_gaps` description in `src/mcp/model-tools.ts`, the `invalid-value` rule text, type lists under `guide/` (then `pnpm guide`), and the website concept pages. Grep `"datastore"` and `type: app` across `src/`, `viewer/`, `guide/` and `website/`.
- A new `.regex()` in `src/schema/` needs its pattern named in `PATTERNS` (`website/src/reference/model.ts`), or validate with `.refine()`. A `summary` on any kind reuses the shared `Summary` schema in `src/schema/workspace.ts`, whose pattern is already named. The reference renders an unnamed pattern as "Must match pattern" and `website/test/model-reference.test.ts` fails.

## Views

- View node id formats (`<service>@<target>@<network>`) are hard-coded in `e2e/`, `test/mcp/` and the description in `src/mcp/view-tools.ts`. Grep all three when an id format changes.
- Fixtures hold a call and an event between the same two Elements (`relationshipWorkspace`, the landscape and checkout fixtures), so edge counts and goldens over them change whenever edges split or merge by kind. For a View with no event, use `infrastructure/prod` on the landscape e2e site, not `c1`.
- An event edge is drawn against its stored direction. Layout and geometry checks use the drawn ends, not `from` and `to`: `drawnEnds(e)` in `src/render/layout.ts` and `test/render/geometry.ts`, `data-drawn-from`/`data-drawn-to` in `e2e/support.ts`. An arrow-direction change re-routes every golden whose fixture has an event, not only the ticket's own.
- Layout route pieces carry the edge kind in their id, or two edges between one pair share a route. Ports are still shared per container, direction and branch, so twin edges overlap for about 36px at the port.
- elkjs silently drops an edge label whose `text` is empty, so it reserves no room; `toElk` passes a placeholder text with the measured size. A label goes on a route piece only its own edge uses (`toElk` makes every edge's last piece its own), or ELK stacks several labels beside one line.
- Don't reuse an edge's state classes (`arc-edge-picked`, `arc-faded`, `arc-hovered`) on anything else drawn with it: e2e counts them to find the picked or faded edge. Edge labels have their own (`arc-label-faded`, `arc-label-held`).
- Time a change to an ELK layout option on a generated View of about 100 boxes and 200 labelled edges, not only on the examples: the guard test in `test/render/layout.test.ts` ("lays out a generated View of 100 boxes and 200 labelled edges in seconds") fails past 10s. `NETWORK_SIMPLEX` node placement looked better on the examples and took 40s there.
- A new arrow style in `src/render/svg.ts` gets its own marker ids, emitted only when an edge of that kind is drawn. Changing the shared `marker()` or its `orient` rewrites every golden.
- Box text and Key wording live once, in `src/render/structural.ts`, but a change there reaches every Structural golden: a longer Key label widens the picture and moves every position. Regenerate with `pnpm vitest run test/render -u` and read the text diff, not the coordinates.
- A new Dynamic View message style in `MESSAGE_STYLES` (`src/render/sequence.ts`) adds a Key entry to every sequence golden: regenerate them with `pnpm vitest run test/render/sequence-svg.test.ts -u`.
- The SVG export embeds only the 400 and 700 weights of Overpass, so a viewer weight of 800 is measured and drawn at 700 in the export. Leave slack in a box's name room (`HEAD_CHROME`). Every `fill` and `stroke` in the export must be a palette token, a flattened wash or stripe, or a Team colour (`test/render/tokens.test.ts`); a new derived colour joins that test's allowed set.

## Viewer

- `shortText()` (`src/core/short-text.ts`) returns plain text by design: never pass it to `<Markdown>`. Only a `description` is Markdown.
- The Panel moves focus to its heading whenever its content changes. A control that must keep focus while the place changes (the Tour card) sits inside an element with `data-keeps-focus`.
- App's `Screen` returns a different tree for a Dynamic View than for a Structural one. Anything that must survive a move between them, with its focus, sits at the same child index in both (as `tourCard` does), or it remounts.
- Something that changes the canvas's height in place (the Tour board) needs a refit: add its flag to both `fitKey`s, the Structural one in `App.tsx` and the Dynamic one in `DynamicScreen.tsx`. React Flow's stored height lags a frame behind such a change, so `Fitter` measures `[data-canvas]` when it fits.
- While presenting, the Place can hold what isn't drawn: an ADR, or on a Dynamic View an Element or a Lens. A key handler acts on what is on screen, not on what the Place holds.
- A pointer handler reads whether a tool is on from its store (`isOn` in `viewer/src/pointing.ts`), not from a ref an effect sets: the ref lags a render behind the key press.
- Fullscreen (`viewer/src/present.ts`): `requestFullscreen` must run inside the click or key press. A `fullscreenchange` to windowed ends the mode unless the viewer asked for it (`quiet`), so any new code that leaves fullscreen goes through `leaveFullscreen`. Playwright can't send the browser's Esc: call `document.exitFullscreen()` in the page instead, and use the Window button before `setViewportSize`, which fails in fullscreen. A refit that must not follow every resize hangs on `fitted`, which counts settled fullscreen changes.
- Playwright's WebKit can send a mouse click to the wrong point on a recent macOS. Click a button on an empty page first; if that misses, drive the viewer by keyboard (`focus()`, then Enter), which also counts as the user's gesture.
- Clearing the Step during playback restarts it from Step 1, unless playback stops too.
- A length inside an element with CSS `zoom` is zoomed as well, viewport units included: divide `100vh` or `100vw` by the zoom.
  A percentage is already in the element's own units, so don't divide `100%`. Dragging inside a zoomed box does the pointer maths wrong.
- While presenting, what sits below the controls starts at `--controls-end` (`viewer/src/styles/present-tour.css`), never at a fixed offset. A new row of controls adds its height there.
- React Flow cancels Space for any focused control in a canvas except a button, a link or a field. A `<summary>` or a custom control there stops the key from propagating (`viewer/src/KeyFrame.tsx`).
- To give the focus back when something closes, use a layout effect's cleanup in a component that unmounts with it (`ReturnFocus` in `viewer/src/dismiss.ts`): a parent's cleanup runs after the focused node is gone. If a `keydown` closes it, call `preventDefault`, or the same Enter also presses the button that gets the focus.
- Never change a hovered or pressed element's place in a keyed list, such as to draw it on top: React moves its DOM node, and a node moved between a press and its release gets no click. Use `zIndex`.
- Presentation mode lives in session storage, so a second `page.goto` in one test is still presenting and has no Present button. Split the test.
- A Saved View's own Lens is turned on by the Views tree (`viewFromRail`), not by its bare link `#/view/<project>:<id>`. A link that must show the Lens, such as a Tour Stop's `place`, writes it in the query.
- The dynamic step graph's `.arc-graph-node` reuses `.arc-box` and `.arc-name`. Style Structural cards under `.arc-card`, or the step graph changes too.
- A shared class name crosses between the Panel and the canvas: a card carries `arc-<kind>` (`arc-target`, `arc-system`). Scope a Panel rule to its section (`.arc-env .arc-target`), or it restyles the cards too.
- A card has no border, so a card a Lens steps back to the ground draws a 1.5px inset `box-shadow` in `line`, or it vanishes; an open box under the same rule sets `box-shadow: none`.
- A card's height is fixed (`NODE_SIZES`), so a two-line name is read from `namesTwoLines`, not from the box height.
- A state class that sets the `background` shorthand (Compare's `.arc-removed`) wipes a card type's background image, such as the broker stripes. Set `background-color`.
- Lens rings and the selection ring are all box-shadows on the card. Keep Lens selectors at low specificity (`:where()` inside `:not()`) and the selected rule higher, or a Lens hides the selection.
- `website/src/lib/landing.ts` reads a card's geometry from the export SVG. Read the card's clip path, not every path in its group: Lens rings sit outside the card.
- A change to card size moves the landing page's map: `website/src/pages/index.astro` shows the export at `MAP_SCALE`, and `website/e2e/landing.spec.ts` needs the first upstream ring to fit beside the origin in the pane without scrolling. Run the website e2e (`E2E_PROJECT=website`) after a card size change; it needs a full clone (`git fetch --unshallow`).
- A touch can end with `pointercancel`, and a hovering pen with only `pointerleave`: never wait for `pointerup` alone.
- The viewer may import only node-free modules from `src/`, `import type` included: its tsconfig has no Node types. Put a shared type in a small node-free file, such as `src/chat/probe.ts`.
- The AI SDK's `Chat` instance lives outside React (`viewer/src/AssistantChat.tsx`), or a swap between a Structural and a Dynamic View drops the conversation. React can batch `submitted`, `streaming` and `ready`, so an effect on `status` must not rely on seeing `streaming`.
- A module a `test/viewer/` unit test imports must not reach `viewer/src/Rail.tsx` (it touches `document` at load): shared navigation helpers live in `viewer/src/navigate.ts`, not in a component file such as `Tour.tsx`.
- An Assistant answer's text is the model's: `Markdown` takes `places` for it, which turns known ids into Place links and shows every other link and image as text (ADR 0017). Never pass `places` for an ADR body or any text a Team wrote.
- A new single-key shortcut goes in `SINGLE_KEYS`, `SHORTCUTS` and the switch's hint text (`viewer/src/Rail.tsx`). List it only when the thing it opens exists.
- A viewer feature that a `viewer:` setting turns off starts from the latest Bundle, in an effect in `App`, as `setAssistantAllowed` does. Not at module load, and not from the Revision on screen. A setting that changes how a diagram is drawn (`brokers`, `owners`) is the opposite: it comes from the Bundle of the Revision on screen, so the viewer and an export of that commit match.

## Rules

- A rule example that needs another Service passes its YAML as the second argument of `scenario(views, extra)` (`src/core/rules/examples.ts`).

## Guide

- Regenerate `src/guide/text.ts` with `pnpm guide` after editing a topic in `guide/`; `test/mcp/guide.test.ts` fails on a stale copy. When two branches both edit topics, resolve the topic files, take either side of `text.ts`, then run `pnpm guide`.

## e2e

- Playwright's `focus()` scrolls even an `overflow: hidden` box, so it hides cut-off text. Test that text can be reached with `page.mouse.wheel`.
- Playwright reads a computed `strokeDasharray` as `"2px, 4px"`, not the `"2 4"` written in CSS or SVG. Assert the computed form.
- An edge's state classes (`arc-faded`, `arc-edge-picked`) sit on its wrapper `<g>`, not on `path[data-edge-from]`. Select `.arc-faded:has(path[…])`.
- `open(page, hash)` resolves against the project's `baseURL`, the landscape site. For another site call `test.use({ baseURL })` in a describe block.
- `browser.newPage()` makes a new context with its own storage, so it can't show state leaking between tabs. Use `context.newPage()`.
- `startPresenting` returns while the refit is still moving the diagram. Wait until the viewport's `transform` holds still before you compare geometry (`still` in `e2e/present-pointing.spec.ts`).
- After `page.clock.pauseAt()`, `settled()` never returns, and timers started before `page.clock.install()` still run on the real clock. Present and settle first, then freeze the clock and start what you time.
- A Playwright file filter matches the whole path, the worktree's name included: in `fix-553-viewer-keyboard`, `playwright test keyboard` runs every spec. Pass `e2e/keyboard.spec.ts`.
- Playwright counts an element at `opacity: 0` as visible. Assert what fades, such as the presenting controls, with `toHaveCSS("opacity", …)`.
- After Present the camera moves twice: the fit, then a refit 250ms after fullscreen settles. Before a click at measured coordinates, check they hold still for 400ms, not for two reads.
- The presenting controls hide after 3 seconds and then take no click. Click one with `press(page, button)` (`e2e/support.ts`), which brings them back first.
- The viewer's probe for `chat` gets a 404 on every site with no chat endpoint. A check that all requests succeed must allow that one URL.
- An Assistant answer is also in the drawer's hidden `role="status"` region. Scope `getByText` to the `Conversation` list.

## Viewer plate

- A Dynamic View's mode tools (`modeTools` in `viewer/src/DynamicScreen.tsx`) make the plate much wider than a Structural View's. Check every plate layout change on the checkout site's `#/view/shop:full-checkout` too; `e2e/plate.spec.ts` loops over both. A new tool on the plate moves the width where that plate needs two rows (959px): update it in `plate.css`, the spec's widths and `.impeccable/design-full.md`.
- In `viewer/src/styles/plate.css`, `@container where` rules stop at 767px and below, where `.arc-where` is `display: contents` and so is no container. Repeat what they set, such as crumb min-widths, in the phone block.
- A `min-width` on a crumb inside a `min-width: 0` nav overflows the nav and draws over its neighbours. The nav clips its overflow; keep it that way.
- Put a non-menu row, such as an Options sub-menu's Back row, outside the `role="menu"` element. Inside it, e2e `getByRole("menuitem")` counts include it.

## Chat endpoint

- `ai` loads Node built-ins through `@vercel/oidc` unless the bundler sets the `browser` condition. Keep that condition on the chat entry of `test/mcp/node-free.test.ts`.
- The AI SDK fetches the URL of a `file` part on the server. Keep an allowlist of part types on every message that comes from the browser (`textAndTools` in `src/chat/hosted.ts`).
- The MCP `Client` in Node validates with ajv, which compiles with `new Function`. Pass `CfWorkerJsonSchemaValidator`, because some hosts forbid that.
- `streamText`'s `maxOutputTokens` caps each model call, not the answer. `createChatEndpoint` sets it per step in `prepareStep` from the tokens the earlier steps used, and adds a stop condition for the total; keep both when touching the loop.
- History from the browser is trimmed by whole turns (a user message and the replies after it), never by message or part, so a tool result keeps its call. Count the JSON of every part, tool and reasoning included.
- Load `src/chat/hosted.ts` in the CLI only through the dynamic import in `src/cli/chat-model.ts`. `ai` is an optional peer, so a static import breaks every plain install.
- A page in another origin can POST to `archidocs dev` without a preflight. A new POST route there needs the Origin check that `/chat` has, not only the Host check.
- `readerSource` trusts the latest Bundle for 60 seconds. A live source such as `dev` builds the endpoint again when the Bundle changes.
- In Node, a `Request` that is garbage collected, or an SDK's clone of one, stops passing on its client's abort. Send each streamed response through `whenDone(request, …)` (`src/mcp/when-done.ts`).
- `onError` on `toUIMessageStream` also replaces the texts of tool errors, unless `redactToolErrors: false` is set.
- An MCP tool refuses with an `isError` result, which the AI SDK streams as a success. `readTools` throws on it, so the stream carries `tool-output-error`; a new way to call the read tools must do the same.
- Vitest loads modules itself, so a `registerHooks` resolve hook never runs in-process. Only a spawned CLI tests it (`test/cli/dev-chat.test.ts`).
- react-markdown blanks a link whose target looks like an unknown protocol (`core:atm`). Handle ids in the Markdown tree (`linkIds`), before the `a` component.
- Build an e2e chat stream with `streamed(…)` in `e2e/assistant.spec.ts`, which runs the real endpoint over a mock model. A hand-written stream hid a wrong error text.
- `examples/*/wrangler.jsonc`: named environments and Previews inherit no bindings. Put a new binding in `env.staging` too, and keep `ai` out of `previews`.
- `examples/mcp-worker.ts` keeps an endpoint per origin in module state, and calls the model only as the answer is read. In a test, use a new origin each time and read the body before asserting on model calls.
- Before changing the demo's model, ask it real questions with `wrangler dev` (it bills Workers AI) and check that answers name qualified ids: a model that calls tools well can still leave them out, and then nothing links.
