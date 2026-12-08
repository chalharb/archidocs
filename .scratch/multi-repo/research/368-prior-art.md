# Research: how other tools combine models across repos

Research for [#368](https://github.com/chalharb/archidocs/issues/368), on the map [#367](https://github.com/chalharb/archidocs/issues/367). Sources were read on 2026-12-08. Docs pages come from each tool's own site; where a page was silent, the tool's source code was read. "Not documented" means the page and, where noted, the source did not say; it is not a claim about behaviour. Archidocs terms follow [GLOSSARY.md](../../../GLOSSARY.md) (Workspace, Project, Qualified id, Workspace Bundle, Revision).

## Short answer

- **No tool surveyed lets a main model pull other repos' model files by URL, check cross-repo references, and pin them, all in one place.** Each does one or two of the three. Structurizr fetches over HTTPS but has no pin and no auth. LikeC4 checks cross-project imports but only inside one checked-out folder tree. Backstage fetches from git hosts with credentials but checks references only after ingestion, and never pins. IcePanel keeps landscapes apart. Lockfiles (Go, npm) pin and verify well, but they pin code, not a model.
- **Namespacing splits two ways.** Structurizr and LikeC4 give a base-model element a bare identifier and rely on the author to avoid collisions. Backstage puts `kind:namespace/name` on every entity, with a default namespace. Archidocs' `project:id` is closest to Backstage's `namespace/name`.
- **Pinning is only strong in the package managers.** Go and npm record an exact version plus a content hash in a committed file and fail on mismatch. Backstage reads whatever the URL points to now. Structurizr's URL include has no pin and no hash.
- **Missing or private sources fail in three ways.** Structurizr aborts the parse. Backstage keeps the last good data and shows an error on the entity. LikeC4 and IcePanel never reach the case (sources are local, or not linked at all).

## Structurizr

### How the main model names its sources

- `workspace extends <file|url>` names one base workspace, as a local DSL/JSON file or an HTTPS DSL/JSON URL ([DSL language reference, workspace](https://docs.structurizr.com/dsl/language#workspace)). A URL can be a plain public URL ([workspace extension cookbook](https://docs.structurizr.com/dsl/cookbook/workspace-extension/)). There is only one base per workspace.
- `!include <file|directory|url>` inlines DSL text from a file, a directory, or an HTTPS URL to one DSL file ([includes](https://docs.structurizr.com/dsl/includes)). Local paths must be in the including file's directory or below it (same page).
- Neither takes a version or ref argument. A git ref can only be part of the URL the author writes. This is an inference from the grammar, which the parser source confirms is just `!include <file|directory|url>` ([IncludeParser.java](https://github.com/structurizr/structurizr/blob/b536882/structurizr-dsl/src/main/java/com/structurizr/dsl/IncludeParser.java)).

### Id namespacing

- An extended workspace's elements keep the identifiers they had in the base: the cookbook says base elements are referenced by their parent identifiers and used "as if it was defined locally" ([cookbook](https://docs.structurizr.com/dsl/cookbook/workspace-extension/)). The example's base uses `!identifiers hierarchical`, so the base's identifier scheme leaks into the extension.
- `!include` is plain text insertion, so there is no namespace at all; included text shares the including file's identifier space.
- Registering an identifier that is already used throws "The identifier ... is already in use" ([IdentifiersRegister.java](https://github.com/structurizr/structurizr/blob/b536882/structurizr-dsl/src/main/java/com/structurizr/dsl/IdentifiersRegister.java)). Collisions are caught, but only as a failed parse, with no way to rename.

### Cross-source references and checking

- An extension adds to a base element with `!element` or `!relationship`, which "finds a previously defined element" ([language reference](https://docs.structurizr.com/dsl/language#extend)). `!ref` and `!extend` are deprecated in favour of these (same page).
- Checking is the parser resolving the identifier at parse time; an unknown identifier fails the parse. The docs say nothing more about it.

### Pinned or latest

Always latest. The URL is fetched on each parse. The HTTP client caches responses in memory for one run ([HttpClient.java](https://github.com/structurizr/structurizr/blob/b536882/structurizr-dsl/src/main/java/com/structurizr/http/HttpClient.java)); the docs describe no lockfile, hash or version.

### Missing or private source

- A missing local file throws "`<path>` could not be found" and the parse stops ([IncludeParser.java](https://github.com/structurizr/structurizr/blob/b536882/structurizr-dsl/src/main/java/com/structurizr/dsl/IncludeParser.java); [WorkspaceParser.java](https://github.com/structurizr/structurizr/blob/b536882/structurizr-dsl/src/main/java/com/structurizr/dsl/WorkspaceParser.java)). The docs pages do not describe this.
- A non-200 response throws "The content from `<url>` could not be loaded: HTTP status=..." (HttpClient.java). Nothing is partially loaded.
- The HTTP client sends no credentials: its source has no `Authorization` handling. So a private repo cannot be an include target, short of a URL that carries its own token. This is an inference from reading the source, not a documented limit.
- Remote and local access are feature flags; "restricted mode" turns off `!include` of files and other features, and an allowed-URL regex list gates every fetch ("Access to `<url>` is not permitted"). So an operator can forbid remote includes outright ([StructurizrDslParser.java](https://github.com/structurizr/structurizr/blob/b536882/structurizr-dsl/src/main/java/com/structurizr/dsl/StructurizrDslParser.java)).
- Using a local file marks the DSL non-portable ([language reference](https://docs.structurizr.com/dsl/language#include-1)).

## LikeC4

### How the main model names its sources

- A workspace is a folder tree. Any folder holding a `likec4.config.json` is a Project, named by its `name` field ([multi-projects](https://likec4.dev/config/multi-projects/); source of that page: [multi-projects.mdx](https://github.com/likec4/likec4/blob/main/apps/docs/src/content/docs/config/multi-projects.mdx)). A file belongs to the nearest project folder; nested projects are excluded from their parent. Files in no project fall in a project called `default`.
- Sharing files between projects uses a project's `include.paths`, relative to the project folder and allowed to reach outside it, or symlinks (same page). The page calls `include` the more portable of the two.
- There is no URL, git ref or registry. Every source must already be on disk in the workspace.

### Id namespacing

- Inside one project, element names must be unique within their parent, and the full name is the dotted path, such as `service1.backend.api` ([model docs](https://likec4.dev/dsl/model/)).
- Across projects there is no prefix. An imported element comes into the importing file under its own name: `import { serviceA } from 'projectA'` then `-> serviceA.api` ([multi-projects](https://likec4.dev/config/multi-projects/)). The project name is in the `import` line, not in the reference. How two imports with the same name resolve is not documented.

### Cross-source references and checking

- `import { x } from 'projectName'` brings a top-level model element into a file. Stated limits: the referenced project must be loaded in the same workspace, and only top-level model elements can be imported (same page).
- Checking is by the language server and CLI, which load all projects in the workspace; the page does not describe the error for a bad import.

### Pinned or latest

Not applicable: sources are files on disk, so the version is whatever the folder holds. Pinning would be the folder's own git state.

### Missing or private source

Not documented. The page says only that referenced projects "must be loaded in the same workspace". Private access is the user's own filesystem and git permissions.

## Backstage

### How the main model names its sources

- The catalog is configured with `catalog.locations`: a list of `type` (`url` or `file`) and `target`; `file` is described as for local development, tests and example data ([catalog configuration](https://backstage.io/docs/features/software-catalog/configuration)).
- A `Location` entity has `spec.target` or `spec.targets`, and `spec.type`; relative targets resolve against the Location itself. `spec.presence` is `required` (default) or `optional`, "whether the target of a location is required to exist" ([descriptor format](https://backstage.io/docs/features/software-catalog/descriptor-format)). Each repo ships a `catalog-info.yaml`; a location can point to it, or to other locations.
- `catalog.rules` limits which kinds may be ingested, globally or per location (default: `Component`, `API`, `Location`) ([configuration](https://backstage.io/docs/features/software-catalog/configuration)).
- Providers and processors can also discover entities (for example by scanning a GitHub org), but those pages were not read for this note.
- The ref is part of the URL. Backstage's own annotation example is `url:http://github.com/backstage/backstage/blob/master/catalog-info.yaml` ([well-known annotations](https://backstage.io/docs/features/software-catalog/well-known-annotations)), which uses a branch name. The docs read do not state whether a tag or commit SHA is accepted there.

### Id namespacing

- Every entity is identified by kind, namespace and name. Names must be unique "per kind, within a given namespace" and case-insensitive; the namespace defaults to `default` ([descriptor format](https://backstage.io/docs/features/software-catalog/descriptor-format)).
- Names are 1 to 63 characters; namespaces follow similar rules (same page).
- Namespace is a property the author writes into each entity. It is not derived from which repo or location the entity came from.

### Cross-source references and checking

- A reference string is `[<kind>:][<namespace>/]<name>`; the name is required, kind and namespace optional with context-dependent defaults. In protocols and storage the full triple should be used ([references](https://backstage.io/docs/features/software-catalog/references)).
- Relations such as `ownedBy` and `dependsOn` are derived from `spec.owner`, `spec.dependsOn`, and so on; descriptors must not contain the relation field ([descriptor format](https://backstage.io/docs/features/software-catalog/descriptor-format)).
- The references page says the catalog "is expected to contain an entity" for each reference but does not describe when it is checked; the "life of an entity" page does not describe dangling relations either ([life of an entity](https://backstage.io/docs/features/software-catalog/life-of-an-entity)). Not documented.

### Pinned or latest

Latest. Locations are re-read on `catalog.processingInterval`, a suggested minimum interval that is randomized and may be longer ([configuration](https://backstage.io/docs/features/software-catalog/configuration)). No lockfile or hash is described.

### Missing or private source

- An unreachable or unreadable remote is recorded on the entity's `status` field and processing continues. A new version with errors does not replace the last error-free one: the entity "should not replace whatever previously error-free version we had" ([life of an entity](https://backstage.io/docs/features/software-catalog/life-of-an-entity)). So a failing source keeps the last good data and shows the error.
- Entities that stop being emitted by any parent become orphans and are removed by default; `orphanStrategy: keep` disables removal (configuration and life-of-an-entity pages). A location that is deleted outright loses its entities.
- Private repos are read through the integration for the host. For GitHub, `integrations.github` takes a `host` and an optional `token`; without a token access is anonymous. A GitHub App is offered for higher rate limits ([GitHub locations](https://backstage.io/docs/integrations/github/locations)). Credentials are held by the Backstage backend, so one instance reads private repos for everyone who can reach it.

## IcePanel

### How the main model names its sources

It does not. A landscape is the parent of one shared model: Domains, objects, connections, diagrams, tags and flows ([landscapes](https://docs.icepanel.io/core-features/landscape.md)). The docs recommend keeping everything in one landscape and splitting by **Domain** inside it rather than by separate landscapes ([domains](https://docs.icepanel.io/core-features/domains.md)).

### Id namespacing

A domain groups systems, actors and areas inside one model; objects from other domains are shown with their domain name as a label ([domains](https://docs.icepanel.io/core-features/domains.md)). How object ids are formed is not documented in the pages read; the REST API page shows only the organization in the path ([REST API](https://docs.icepanel.io/integrations/rest-api.md)).

### Cross-source references and checking

- "Objects in separate landscapes are not linked in any way." To show another landscape's system, add an **External system** as a stand-in; edits to the original do not carry over ([landscapes](https://docs.icepanel.io/core-features/landscape.md)).
- Copying a landscape into another adds it as a Domain, "a copy, not a live link" (same page). Single-object copy between landscapes is not supported.
- So there is no cross-source reference to check.

### Pinned or latest

Within a landscape, **versions** are static snapshots, created by an admin by hand or weekly by "Auto version"; they cannot be edited ([versioning](https://docs.icepanel.io/future-state-design/versioning.md)). They snapshot one landscape's own content, not other sources. The page does not describe branches or merges.

### Missing or private source

Not applicable, since there are no source links. Domain-level permissions are not described in the domains page.

## Lockfile-style pinning

### Go modules

- **Naming:** `go.mod` `require` lines give a module path and a minimum version; `go get path@version` pins one ([Go modules reference](https://go.dev/ref/mod)). A commit with no tag is written as a pseudo-version: base version, UTC timestamp and 12-character commit prefix. The `go` command checks the revision is reachable from a branch or tag (same page).
- **Namespacing:** the module path is the id, and it is the repo's own URL-shaped path, so global uniqueness comes from the host and path.
- **Choosing a version:** minimal version selection picks the lowest versions that satisfy all requirements; the result is deterministic and "does not change when new versions of dependencies are released" (same page).
- **Verification:** `go.sum` has one line per module version: path, version, and an `h1:` SHA-256 hash. A downloaded file whose hash differs "reports a security error and deletes the downloaded file" ([Authenticating modules](https://go.dev/ref/mod#authenticating)). Unknown modules are checked against the public checksum database.
- **Private:** `GOPRIVATE` patterns skip both the proxy and the checksum database, and the hash is then accepted and recorded without outside verification. With the default proxy, the full module path of a requested module is sent to it, which `GOPRIVATE` avoids ([private module privacy](https://go.dev/ref/mod#private-module-privacy)). The checksum database "cannot compute checksums for non-public modules" (same page).
- **Local checkouts:** `replace path => ../dir` points a module at a local directory, only in the main module's `go.mod` or `go.work` ([replace directive](https://go.dev/ref/mod#go-mod-file-replace)). This is the sibling-checkout model.
- **Missing:** the proxy returns 404 or 410 and `go` tries the next proxy, else errors; the default `-mod=readonly` errors instead of rewriting `go.mod` ([same reference](https://go.dev/ref/mod)). `go mod vendor` copies sources into the repo, and `-mod=vendor` then builds with no network.

### npm

- **Naming:** `package.json` holds ranges; `package-lock.json` records, per package, `version`, `resolved` (tarball URL, or for git deps "the full git url with commit sha") and `integrity` (sha512 or sha1) ([package-lock.json](https://docs.npmjs.com/cli/v10/configuring-npm/package-lock-json)).
- **Pin:** the lockfile "describes the exact tree that was generated" and is meant to be committed; installs from it are identical "regardless of intermediate dependency updates" (same page). Git dependencies are pinned to a commit.
- **Strict install:** `npm ci` requires a lockfile and "will exit with an error, instead of updating the package lock" when it and `package.json` disagree ([npm ci](https://docs.npmjs.com/cli/v10/commands/npm-ci)).
- **Not documented in the pages read:** what happens on an integrity mismatch, or when the registry or a private source is down.

### What the two share

A human-written file lists what you want, loosely; a generated file beside it records exactly what you got, plus a content hash. Updating the generated file is a named command, and a strict mode refuses to update it silently.

## Side by side

| | Names its sources | Id namespacing | Cross-source reference check | Pin | Missing source | Private source |
| - | - | - | - | - | - | - |
| Structurizr | `extends` / `!include` with file or HTTPS URL | none; base ids reused, duplicates fail the parse | parse-time identifier lookup | no (latest per run) | parse aborts | no credentials sent |
| LikeC4 | folder with `likec4.config.json`; `include.paths` | project name only in the `import` line | loader resolves `import`, project must be in the workspace | n/a (disk) | not documented | n/a (disk) |
| Backstage | `catalog.locations`, Location entities, URL | `kind:namespace/name`, author-written | not documented | no (re-read on interval) | last good kept, error on status | integration token per host |
| IcePanel | none (one landscape, Domains) | not documented | none; External system stand-in | static versions of one landscape | n/a | n/a |
| Go | `require` path + version; `replace` for local | module path (host + path) | import graph resolved at build | exact version + `go.sum` hash | error, or vendored copy | `GOPRIVATE` |
| npm | dependency name + range; git URL | package name | n/a | `package-lock.json`, commit SHA for git | not documented here | not documented here |

## What this means for Archidocs

Options and trade-offs only. Decisions are for the grilling.

**1. How the main Workspace names a contributing repo.**

- *URL plus ref in `workspace.yaml`* (Structurizr, Backstage, Go `require`). Works for GitHub and, with a path form, for local checkouts. Cost: the tool must fetch, which brings in caching and credentials.
- *Folder on disk only* (LikeC4, Go `replace`). Smallest build: `load()` already walks a `FileSystem`. Cost: CI and the Hosted MCP Endpoint must first check the repos out themselves.
- *Both*, with the local path overriding the URL as Go's `replace` does, so local dev uses sibling checkouts and CI uses pins.

**2. Id namespacing.** Today a Qualified id is `project:id`. Two ways to extend it:

- *Keep `project:id`* and require Project names to be unique across all repos. This is the v1 note that moving to multi-repo would be "a matter of moving folders". Collisions are caught at load, as Structurizr does, but there is no rename path.
- *Add a repo level*, as Backstage and Go use (`namespace/name`, host plus path). Ids stay unambiguous without a global Project-name rule, at the cost of longer ids in every reference and every Workspace Bundle.
- Backstage shows a hazard to avoid: if the namespace is written by the author rather than set by the source, nothing ties it to the repo.

**3. Pinning.**

- *Latest, no pin* (Structurizr, Backstage). Simple, always current. Cost: the same Workspace commit builds different Models on different days, which fights the Workspace Bundle ("the Model at one commit") and the Revision index.
- *A lock file beside `workspace.yaml`*, written by a named command and read strictly in CI (Go `go.sum`, npm `package-lock.json` and `npm ci`). It holds each repo's commit, optionally a content hash. A Bundle header could then record one commit per repo, not one in total. Cost: an update step and a bot or habit to run it.
- *A ref written by hand in `workspace.yaml`* (a tag or SHA, as a pseudo-version does). No second file, but easy to forget to bump.
- Either pinned form lets a Revision be rebuilt exactly; latest does not. This is what the open question on history across repos hangs on.

**4. Checking a cross-repo reference.**

- *At load*, like Structurizr's identifier lookup and LikeC4's import: a bad reference fails the Workspace. Needs every repo present, so `archidocs check` in a lone contributing repo cannot fully pass.
- *Tolerated and flagged*, like Backstage: a missing target is kept as an error on the item and the last good data stays. Lets a repo check alone, but the Model can contain dangling edges.
- *A stand-in*, like IcePanel's External system: a contributing repo declares a local placeholder for what it needs. No fetch needed to check alone, but placeholders can drift from the real Element and nothing checks them.

**5. Missing or private repos.**

- Backstage's rule (keep the last good result, show the error) suits a long-lived host; a one-shot `build` has no last good result unless a cache is kept.
- Structurizr's rule (abort) is the easiest to reason about and fits CI.
- Private repos need credentials in whatever fetches. Structurizr sends none; Backstage and Go do, through a per-host token or `GOPRIVATE`. Either way, per the glossary a Published Site shows the whole Model to anyone who can reach it, so a private repo's Elements become as public as the site. No tool surveyed has per-source visibility in the combined output; IcePanel says domain permissions are not in the page read.

**6. What a contributing repo holds.** Backstage and Go both let each repo describe itself (`catalog-info.yaml`, `go.mod`) and let the consumer decide what to pull. LikeC4's rule that a Project is a folder with its own config file is the closest match to "a repo holds Projects". Structurizr's `extends` wants a whole standalone workspace as the base. These are the two shapes the map leaves open.

## Gaps in this note

- Backstage URL forms (whether a tag or SHA works in a location URL), dangling-relation handling, and GitHub org discovery were not found in the pages read.
- LikeC4's error text for a bad import, and its handling of two imports with the same name, are not documented in the pages read.
- IcePanel object ids and domain permissions are not documented in the pages read.
- Structurizr findings about credentials and missing files come from source at commit `b536882` of `structurizr/structurizr`, not from its docs.
- npm's behaviour on an integrity mismatch was not on the pages read.
