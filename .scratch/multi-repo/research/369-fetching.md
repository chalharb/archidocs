# Fetching Archidocs folders from several GitHub repos

Research for [#369](https://github.com/chalharb/archidocs/issues/369), on the map [#367](https://github.com/chalharb/archidocs/issues/367). Sources were read on 2026-12-08. Docs pages that did not state a fact are marked "not stated"; where a claim comes from a run, the run is described.

## Short answer

- **A cone-mode sparse, partial clone by URL and ref is the best fit for "just the Archidocs folder".** It needs only `git`, pins to a commit SHA, and in a run took about 1 s and 0.7 MB of pack for one folder of a 73 MB repo (see [What I ran](#what-i-ran)).
- **Submodules pin best but carry the whole repo by default.** The pin is the commit recorded in the parent repo. They can be shallow, but there is no sparse option in `.gitmodules`.
- **Tarball/contents API is simple but fetches the whole repo (tarball) or one directory level per call (contents).** At ~50 repos, the Actions `GITHUB_TOKEN` budget is 1,000 requests/hour/repo, so the contents API is the one to avoid for walking trees.
- **npm, release assets and Actions artifacts need each repo to publish something.** They fetch the least bytes and pin by version, but they add a publish step to every repo and, for private repos, a second auth system.
- **Local sibling checkouts need no fetch and no auth.** `load()` already reads a path through a `FileSystem`, so this is nearly free; the open question is what pins them.
- **Auth is the real constraint.** The default `GITHUB_TOKEN` is scoped to the current repo, so any private cross-repo read in Actions needs a GitHub App installation token, a fine-grained PAT or a deploy key per repo. A GitHub App token is the only one of those that is short-lived, can span many repos in an owner, and is not tied to a person.

## What Archidocs reads today

- `LoadOptions` takes `{ fs, root, repoRoot?, commit?, builtAt?, parses? }`: one `FileSystem`, one Workspace root, one repo root, one `commit` ([src/core/load.ts](../../../src/core/load.ts)).
- `FileSystem` is `readFile`, `readDir`, `exists` over absolute paths; its doc comment says swapping it lets Load read "a git commit instead of the working tree" ([src/core/fs.ts](../../../src/core/fs.ts)). So a fetch strategy only has to produce something readable through that interface: a folder on disk, or a git-backed `FileSystem`.
- `action.yml` is a composite action. It requires `fetch-depth: 0` of the calling repo, never fetches other repos, and caches past Bundles under `.archidocs/cache` ([action.yml](../../../action.yml)).
- [GLOSSARY.md](../../../GLOSSARY.md) calls a Workspace root on disk a **Checkout**, and a built single-file Model a **Workspace Bundle**. This note calls a repo that contributes Projects a "contributing repo", an informal term; the map leaves the real name open.

## What I ran

All against public `facebook/react` (a 73 MB shallow clone), on this Mac, git 2.50.1, `gh` 2.103.3, unauthenticated unless noted. One run each, so read them as order of magnitude.

| Command | Time | Size |
| - | - | - |
| `git clone --depth 1` (full tree) | 2.9 s | 73 MB |
| `git clone --depth 1 --filter=blob:none --sparse`, then `sparse-checkout set --cone fixtures/art` | 1.1 s | 3.2 MB total, 670 KiB pack |
| `curl -L https://api.github.com/repos/facebook/react/tarball/main` | 1.5 s | 10.3 MB |
| `git ls-remote <url> refs/heads/main` | 0.5 s | a SHA |
| `git init` + `git remote add` + `sparse-checkout set --cone` + `git fetch --depth 1 --filter=blob:none origin <sha>` + `checkout FETCH_HEAD` | 1.0 s | resolved to the pinned SHA |
| `git archive --remote=<https url> HEAD <path>` | failed, HTTP 422 | |
| Same sparse clone of `chalharb/archidocs` through `credential.helper=!gh auth git-credential` | 1.0 s | 560 KB |

Notes:

- The pinned fetch shows GitHub serves a fetch of an arbitrary reachable commit SHA, so a pin can be a SHA, not only a branch or tag. This is a server behaviour I observed on github.com; I did not find it documented on a first-party page, so treat it as observed, not promised.
- `git archive --remote` does not work against github.com over HTTPS, so there is no "ask the server for one folder as a tarball" shortcut.
- The tarball is the whole repo, but compressed; it is smaller on the wire than the working tree (10 MB vs 73 MB) and has no `.git`.
- `chalharb/archidocs` is public, so the last row proves the credential-helper path works but not that a private read does.
- Extrapolation, not measured: ~50 repos at ~1 s each is about a minute sequentially, less in parallel. A repo whose history or tree is bigger than react's will cost more in the tree-and-commit part of the fetch, which `--filter=blob:none` does not trim.

## The options

### 1. Git submodules

- **How it works.** `.gitmodules` holds `path` and `url` per submodule, plus optional `branch`, `update` and `shallow` ([gitmodules](https://git-scm.com/docs/gitmodules)). `shallow = true` clones at depth 1.
- **Pin.** The pin is the commit stored as a gitlink (mode `160000`) in the parent repo's tree; `branch` is only a hint for `git submodule update --remote` ([gitmodules](https://git-scm.com/docs/gitmodules)). Changing a pin is a commit in the main repo, which fits "the Workspace says which version of each repo it uses".
- **Speed and size.** Whole repo per submodule, one clone each. `.gitmodules` has no sparse key, so you get the full working tree even if you only want the Archidocs folder. In Actions, `actions/checkout` takes `submodules: true | recursive` ([actions/checkout](https://github.com/actions/checkout)).
- **Auth.** Same URL-based auth as any clone. `actions/checkout` converts `git@github.com:` URLs to HTTPS when no `ssh-key` is given, and the one `token` it is passed is used for the submodules too ([actions/checkout](https://github.com/actions/checkout)); the page does not say whether that token reaches private submodules in other repos, so a token that can read every submodule repo is the safe assumption.
- **Fit.** Good pinning story, poor fetch story at 50 repos, and it makes the main repo's git history the pin ledger. It also forces every Workspace consumer into git; a local-path source cannot be a submodule of nothing.

### 2. Shallow or sparse clone by URL + ref

- **How it works.** `git clone --filter=blob:none --sparse` then `git sparse-checkout set <dir>` downloads commits and trees but only the blobs of the chosen directory ([git-sparse-checkout](https://git-scm.com/docs/git-sparse-checkout), which describes cone mode and `set`; the `--filter` and `--sparse` clone flags are in [git-clone](https://git-scm.com/docs/git-clone)). Cone mode also keeps top-level files, so a root `README` or `package.json` comes along; I observed 3.2 MB for one small folder.
- **Pin.** A ref in the config: branch, tag, or a full SHA (observed above). Resolve a branch to a SHA first with `git ls-remote` (0.5 s) and record the SHA.
- **Speed and size.** Fastest of the git-based options in my run: 1.1 s and 0.7 MB pack versus 2.9 s and 73 MB. The cost is not linear in file size but in the tree: `blob:none` still downloads every commit and tree reachable from the fetch, so use `--depth 1`.
- **Auth.** Any git credential: an HTTPS token (`https://x-access-token:<token>@github.com/...`, or a credential helper) or an SSH key. In Actions, `actions/checkout` has `repository`, `ref`, `token`, `ssh-key`, `sparse-checkout`, `sparse-checkout-cone-mode` (default true), `fetch-depth` (default 1) and `path` ([actions/checkout](https://github.com/actions/checkout)). One caveat on that page: `filter`, if set, overrides `sparse-checkout`, so the Action's inputs cannot do both a blobless filter and sparse in one step; Archidocs would run the git commands itself.
- **Other hosts.** It is the only option here that works unchanged on GitLab, Bitbucket and self-hosted git, because it needs only a git remote. The tarball and contents APIs, npm packages, release assets and artifacts are all GitHub-specific.
- **Fit.** Best bytes-per-pin for "only the Archidocs folder" with no per-repo publish step. Archidocs would shell out to `git` (or use a git library); it also leaves a `.git` directory per repo, which is useful for history (#371) and is a cache the CLI can reuse by fetching the next SHA into it.

### 3. GitHub tarball or contents API

- **Tarball.** `GET /repos/{owner}/{repo}/tarball/{ref}` returns a 302 to a tar archive; for private repos "the download links expire after five minutes" ([REST: contents](https://docs.github.com/en/rest/repos/contents)). It is the whole repo: 10.3 MB for react in my run, and there is no path filter on the endpoint. The `ref` can be a branch, tag or SHA.
- **Contents.** `GET /repos/{owner}/{repo}/contents/{path}` lists one directory (capped at 1,000 files, with the Git Trees API for more) and returns files up to 1 MB with all features, 1 to 100 MB only as raw ([REST: contents](https://docs.github.com/en/rest/repos/contents)). Walking a folder is one call per directory plus one per file unless you use `application/vnd.github.raw+json` per file. In my run the endpoint also answered `301 Moved Permanently` for a renamed repo, so a client must follow redirects.
- **Git Trees and Blobs.** Mentioned by the contents page as the route past 1,000 files; they let you list a whole tree in one call and fetch blobs by SHA, which is a content-addressed pin. I did not time them.
- **Rate limits.** Unauthenticated: 60 requests/hour per IP. Authenticated user: 5,000/hour. `GITHUB_TOKEN` in Actions: 1,000/hour per repository (15,000 on Enterprise Cloud). A GitHub App installation starts at 5,000/hour, scaling up to 12,500 ([REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). An unauthenticated local `archidocs dev` against 50 repos using the contents API would exhaust 60 requests almost at once (I saw `x-ratelimit-limit: 60`); tarballs are one request per repo.
- **Fit.** The tarball is the simplest GitHub-only fetch (no git binary, one request per repo, pin by SHA) but it moves the whole repo. The contents API is the wrong tool for 50 repos' worth of files.

### 4. An npm package or release asset per repo

- **How it works.** Each repo's CI publishes its Archidocs folder (or its built per-repo Bundle, see option 5) as an npm package or as a release asset; the Workspace lists package names or tags.
- **Pin.** A version (npm) or tag (release). Immutable only by convention: release assets can be edited or replaced by anyone with push access ([REST: release assets](https://docs.github.com/en/rest/releases/assets) lists an Update endpoint), and an npm version is immutable on the public registry once published, but pins are to a name and version, not to a repo commit, so the link to the source commit lives in your publish step.
- **Speed and size.** Smallest bytes: only the folder. One HTTP request per package or asset. This is the one option where fetching 50 repos is cheap by construction.
- **Auth, npm.** On the public npm registry a private package needs a token, as with any registry; the primary source here is GitHub Packages. GitHub Packages npm supports only a classic PAT with `read:packages`; fine-grained PATs are not supported. `GITHUB_TOKEN` works for packages linked to the workflow's own repo, and cannot reach packages in other private repos, so cross-repo reads need a classic PAT ([working with the npm registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry), [permissions for packages](https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages)). For the container, npm, NuGet and RubyGems registries you must also grant Actions access to each repo that reads the package.
- **Auth, release assets.** `GET /repos/{owner}/{repo}/releases/assets/{asset_id}` with `Accept: application/octet-stream` returns 200 or 302; the page does not state what permission it needs, only that the usual `Authorization: Bearer` header applies ([REST: release assets](https://docs.github.com/en/rest/releases/assets)). Assets are fetched by numeric `asset_id`, so a client lists a tag's assets first; "download by tag" is not described on that page.
- **Fit.** Cheapest to consume and the best match for publish-then-consume pinning, but every contributing repo must run a publish workflow, and "an author edits `archidocs/` and sees it in the Workspace" now waits on a release.

### 5. A per-repo Bundle pushed as an Actions artifact

- **How it works.** Each repo builds its own Bundle and uploads it with `actions/upload-artifact`; the main Workspace downloads it with `actions/download-artifact`.
- **Pin.** A workflow `run-id` (and artifact name). `download-artifact` needs `github-token`, `repository` and `run-id` to read another repo's or run's artifacts ([actions/download-artifact](https://github.com/actions/download-artifact)). A run id is not a commit; you would also record the commit the run built.
- **Speed and size.** One download per repo, bundle-sized. The REST download URL "expires after 1 minute" and the format is `zip` ([REST: artifacts](https://docs.github.com/en/rest/actions/artifacts)).
- **Retention.** Artifacts expire: the page says `retention-days` cannot exceed the repo, org or enterprise limit, and artifact objects carry `expires_at` ([storing workflow data](https://docs.github.com/en/actions/using-workflows/storing-workflow-data-as-artifacts), [REST: artifacts](https://docs.github.com/en/rest/actions/artifacts)). A pin to a run id stops working when the artifact expires; the default retention period is not stated on those pages.
- **Auth.** `download-artifact` states that by default a workflow downloads only artifacts from its own run; any other repo or run needs a token with `actions:read` on the target repo ([actions/download-artifact](https://github.com/actions/download-artifact)). REST download needs the `repo` scope for classic PATs and OAuth tokens ([REST: artifacts](https://docs.github.com/en/rest/actions/artifacts)).
- **Fit.** Bundles are derived data. Combining Bundles instead of Projects means the main Workspace never runs `load()` over the contributing repo's source, so cross-repo `check` (dangling references, qualified ids across repos) has nothing to check against. It fits only if the Bundle schema grows a "merge Bundles" operation, which is the open question in #372. It also ties pins to a short-lived store.

### 6. Local sibling checkouts on disk

- **How it works.** The Workspace config points at relative paths (`../orders`, `../billing`); `load()` already takes a `root` and an `fs`, so a path on disk needs no fetch.
- **Pin.** None by itself: the working tree is whatever is checked out, including uncommitted changes. A pin can be a recorded SHA that `archidocs check` compares against `git rev-parse HEAD` in each sibling, or a git-backed `FileSystem` that reads that commit regardless of the working tree (the `FileSystem` doc comment already names this use).
- **Speed and size.** Zero. This is also how an author edits two repos at once.
- **Auth.** None beyond whatever cloned the repos. In CI it is not a source at all, unless an earlier step checked the repos out as siblings (`actions/checkout` with `repository` and `path`, [actions/checkout](https://github.com/actions/checkout)).
- **Fit.** The `archidocs dev` and MCP-checkout case. It should be one of the source kinds, not the only one, since no one has 50 siblings checked out on every machine.

### Side-by-side

| | Bytes for 50 repos | Pin | Needs per-repo publish | Auth for private | Non-GitHub hosts |
| - | - | - | - | - | - |
| Submodules | Whole repos | Commit in the parent repo | No | Same as git | Yes |
| Sparse partial clone | Folder + trees (~1 s, ~0.7 MB each here) | Branch, tag or SHA | No | Any git credential | Yes |
| Tarball | Whole repo, compressed (10 MB here) | Ref or SHA | No | Token, 5-minute redirect | No |
| Contents API | Folder, but many calls | Ref or SHA | No | Token, rate limits bite | No |
| npm / release asset | Folder only | Version or tag | Yes | PAT; `GITHUB_TOKEN` is same-repo only | No |
| Actions artifact | Bundle only | Run id (expires) | Yes | Token with `actions:read` | No |
| Sibling on disk | None | None, or a recorded SHA | No | None | Yes |

## Authentication

### What `GITHUB_TOKEN` can and cannot read across repos

- **It is scoped to the current repo.** The `actions/checkout` README says the default token is "scoped to the current repository", so a second private repo needs your own `token` ([actions/checkout](https://github.com/actions/checkout)). Public repos in the same or another org are readable (and unauthenticated reads work too, within the 60/hour IP limit).
- **Its permissions are set per workflow or job** with the `permissions` key ([automatic token authentication](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication)). `actions/checkout` recommends `contents: read`. Raising them does not widen which repos it reaches.
- **The same page's remedy** when the token lacks something: "a GitHub App installation access token or a personal access token stored as a secret".
- **It cannot read other repos' packages or artifacts** either (packages: [permissions for packages](https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages); artifacts: only the current run by default, [actions/download-artifact](https://github.com/actions/download-artifact)).
- **Rate limit:** 1,000 requests/hour per repository ([REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)); fine for ~50 clones, not for walking trees with the contents API.
- **"Same repo" is the only case that works with no setup.** That is the case where a Workspace repo reads its own folders, which is the single-repo behaviour today.

### GitHub App installation tokens (`actions/create-github-app-token`)

- **What it does.** Mints an installation token from the app's client ID and private key. Inputs: `client-id` (or legacy `app-id`), `private-key`, `owner`, `repositories`, `permission-<name>`, `enterprise`, `skip-token-revoke`, `github-api-url` ([create-github-app-token](https://github.com/actions/create-github-app-token)).
- **Scope.** With neither `owner` nor `repositories`, only the current repo; with `owner` and no `repositories`, every repo in that owner's installation; with `repositories`, only those. Permissions default to everything the installation has, so set `permission-contents: read` explicitly ([create-github-app-token](https://github.com/actions/create-github-app-token)).
- **Lifetime.** One hour; the Action revokes it in its post step, so it cannot be handed to another job ([create-github-app-token](https://github.com/actions/create-github-app-token)). A build that runs longer than an hour needs a fresh token.
- **Count.** GitHub's REST docs allow limiting a token to up to 500 repositories ([generating an installation access token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)). The Action's README states no maximum.
- **Rate limit.** Starts at 5,000/hour and rises by 50 per repository beyond 20 (max 12,500) ([REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)).
- **Cross-owner.** One token is for one `owner`; repos in several orgs need one token each.
- **Setup cost.** Someone registers the app, installs it on each owning org or user (a person with the right to install apps), and stores the client ID as a variable and the private key as a secret ([create-github-app-token](https://github.com/actions/create-github-app-token)). It is the setup that the same docs recommend over deploy keys.
- **Checkout use.** Pass `steps.<id>.outputs.token` as `token:` to `actions/checkout`, with `persist-credentials: false` ([create-github-app-token](https://github.com/actions/create-github-app-token)).

### Fine-grained PATs

- **One owner per token.** "Each token is limited to access resources owned by a single user or organization"; it cannot span organizations ([managing PATs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)).
- **Repo selection.** Choose selected repositories; every token also reads all public repos. The page states no per-token repo cap, only that you can create up to 50 fine-grained PATs.
- **Expiry and approval.** Default 30 days; an organization may cap the lifetime or require approval, and until approved the token reads only public data ([managing PATs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)).
- **Gaps.** Not usable on repos where you are an outside collaborator (classic PATs only), and not supported for GitHub Packages ([managing PATs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), [permissions for packages](https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages)).
- **Tied to a person.** It acts as the user who made it. The checkout README advises a least-privilege service account ([actions/checkout](https://github.com/actions/checkout)). It expires, so someone rotates it.
- **Fit.** Fine for a single org's Workspace where one maintainer owns the token; it is a rotation chore and a person-dependency that a GitHub App avoids.

### Deploy keys

- **One repo each, not reusable.** "Deploy keys only grant access to a single repository"; reusing a key across repos is not allowed, so 50 repos means 50 keys and an SSH host alias per key in `~/.ssh/config` ([managing deploy keys](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys)). Read-only by default.
- **Drawbacks the page names.** Often no passphrase, no expiry, not tied to org membership. The same page recommends GitHub Apps over deploy keys for access to several repos.
- **Fit.** Not viable at ~50 repos except per-repo as a fallback. Works only over SSH, and `actions/checkout` takes one `ssh-key` per step ([actions/checkout](https://github.com/actions/checkout)).

### `actions/checkout` options that matter

From [actions/checkout](https://github.com/actions/checkout): `repository`, `ref` (branch, tag or SHA), `token` (default `github.token`), `ssh-key`, `sparse-checkout` and `sparse-checkout-cone-mode`, `fetch-depth` (default 1; 0 is full history), `filter` (overrides `sparse-checkout` when set), `path`, `submodules`, `persist-credentials` (default true; set false to avoid leaving the token in git config).

- A multi-repo checkout is one step per repo, each with its own `repository`, `ref`, `path`, `sparse-checkout`.
- `persist-credentials: false` matters here: the token for repo B should not sit in a config another step can read. The README is inconsistent on where credentials are stored (git config in the input table, a file under `RUNNER_TEMP` in the v6 notes), so do not rely on either.
- The repo's own `action.yml` today requires full history of the calling repo; a contributing repo fetched for its current folders needs only depth 1, and history across repos (#371) is where depth matters again.

### Locally: `gh auth` and git credential helpers

- **`gh auth setup-git`** configures git to use `gh` as the credential helper for all hosts you are authenticated with (or one, with `--hostname`) ([gh auth setup-git](https://cli.github.com/manual/gh_auth_setup-git)). I ran the equivalent per-command (`-c credential.helper='!gh auth git-credential'`) without changing any config, against a public repo: it worked. I did not run a private read.
- **`GH_TOKEN`, then `GITHUB_TOKEN`** override stored credentials for `github.com` calls from `gh` ([gh environment](https://cli.github.com/manual/gh_help_environment)). So a CI step that sets `GH_TOKEN` to an installation token makes `gh` calls use it. That page does not say these variables are read by plain `git`; for git, use a credential helper or a token in the URL.
- **Other helpers.** This machine's git config has `credential.helper = osxkeychain`, which is what a developer's own `git clone` of a private HTTPS URL would use. Whatever the dev's git already authenticates to is what a git-based fetch gets for free; that is an argument for shelling out to `git` instead of reimplementing auth with a token.
- **The local gap.** In CI there is a mint-a-token step. Locally there is the developer's own identity, which sees exactly the repos that developer can see; a Published Site built in CI sees whatever the CI token sees. Those can differ, so `archidocs dev` may show a repo the Action cannot read, or the reverse. This is the seam #373 (access) will meet.

## What this means for Archidocs

No decision here; these are the shapes the choice can take.

**The fetch.** Four things Archidocs could do, and what each costs.

1. **Shell out to `git`, sparse and partial, by URL + SHA.** Fewest bytes without per-repo work, works on non-GitHub hosts, uses whatever git credentials the machine or CI step already has, and leaves a reusable `.git` for history. Costs: needs a `git` binary (the Action and CLI already assume one: `action.yml` calls git), the first fetch of a large-history repo is slower than the numbers above, and `actions/checkout`'s `filter` overrides `sparse-checkout`, so Archidocs must run git itself, not through that action.
2. **Tarball by SHA.** No git needed and one request per repo, but whole repo bytes, no path filter, and GitHub-only. Plausible as a fallback for environments without git, such as an MCP server hosted somewhere git is unavailable (the Hosted MCP Endpoint).
3. **Contributing repos publish something** (npm package, release asset, or Bundle artifact). Smallest to consume and the cleanest pins, but every repo needs a publish workflow, private reads need a second credential (a classic PAT for GitHub Packages, an `actions:read` token for artifacts), and artifacts expire. It also changes what a "pin" means (a published version, not a source commit), which bears on #370 and #371.
4. **Submodules.** The main repo's git history becomes the pin ledger with no new file. Costs: whole-repo clones, no sparse, and a Workspace that is not a git repo cannot use it.

Mixed is also possible: a source kind per repo, such as `github`, `path` and a later `git`, all resolving to a folder or `FileSystem` that `load()` already reads.

**The pin.** What each option can pin to, so #370 and #372 have a menu: a commit SHA (sparse clone, tarball, submodules), a tag or version (release, npm), a workflow run id (artifact, expires), nothing (sibling on disk, unless Archidocs records a SHA and compares). A branch name alone is not a pin; resolving it to a SHA at fetch time (0.5 s with `ls-remote`) and recording the SHA is how a build becomes reproducible.

**The auth.** Three plausible private-repo setups, none obviously right:

- **GitHub App token in Actions** (`create-github-app-token`): the only option that is short-lived, repo-scoped, not person-bound and can cover many repos of one owner; costs an app registration and install, one token per owning org, and a one-hour limit.
- **Fine-grained PAT**: simple, one owner and one person; expires (default 30 days) and needs rotation.
- **Deploy keys**: one per repo, so 50 for 50 repos; the page itself points to Apps instead.

`GITHUB_TOKEN` alone covers only the same-repo case and public repos, so any Workspace with a private contributing repo needs one of the above in CI. For the public-repos-only Workspace, no credentials are needed and the 60 requests/hour unauthenticated limit applies only to the REST API, not to `git` fetches (the REST limit page describes the API; I saw git work unauthenticated against github.com).

**The local case.** For `archidocs dev`, `check` and the MCP checkout mode, the developer's own git credentials (credential helper, `gh auth setup-git`, SSH agent) already work for a git-based fetch with no extra config. Sibling checkouts avoid fetching at all, and make the pin an assertion (a recorded SHA) instead of a fetch.

**Open edges for the other questions on the map.**

- **#371 history across repos.** A sparse blobless clone keeps commits and trees, which is what a per-repo Revision index needs; a tarball, npm package or artifact carries no history. Contributing repos fetched at depth 1 have no past commits to rebuild Bundles from, and `action.yml` today refuses a shallow repo.
- **#372 output and tools.** Option 3 (published Bundles) is the only one where the main Workspace never loads contributing source, and so cannot `check` across repos from source.
- **#373 access.** Whatever token fetches a private repo is the token that lets a Published Site contain it. The site is wider than the repo; the fetch option does not change that, but a per-user local credential and a per-app CI credential can disagree about what is in the Model.

## Not checked

- No private-repo read was run; every auth claim for private repos comes from docs, not a run. The only repo I could read with a credential helper was public.
- Timings are one run each from one residential connection; the 50-repo figures are extrapolation.
- I did not time the Git Trees/Blobs API, `git submodule update --depth 1`, or a GitHub Packages download.
- GitLab, Bitbucket and self-hosted hosts were not researched; the claim that sparse partial clone works there rests on it being plain git (partial clone needs server support, which I did not check on those hosts).
