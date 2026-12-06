<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/archidocs-mark-light.svg">
    <img src="assets/brand/archidocs-mark-dark.svg" alt="Archidocs" width="72">
  </picture>
</p>

<h1 align="center">Archidocs</h1>

<p align="center">Git-native architecture as code. Each Team declares its slice of the architecture as YAML; Archidocs validates it, combines it into one Model, and publishes a diagram viewer for people and an MCP server for agents.</p>

<p align="center"><a href="https://archidocs.dev/docs/">Read the docs at archidocs.dev</a></p>

<p align="center"><a href="https://github.com/chalharb/archidocs/actions/workflows/ci.yml?query=branch%3Abeta"><img src="https://github.com/chalharb/archidocs/actions/workflows/ci.yml/badge.svg?branch=beta" alt="CI"></a></p>

---

## Why

- **Diagrams that don't go stale.** Every diagram is generated from the validated Model at a commit, never drawn by hand.
- **Ownership is first-class.** Every Element has exactly one Owner Team, shown on every node.
- **One answer, many Teams.** Each Team keeps its own Project folder in one Workspace repo. Archidocs merges them, so nobody has to ask around.
- **Every screen is a link.** Any view in the viewer can be shared by URL and saved as View YAML.
- **Same answers for people and agents.** What the viewer shows, the MCP server can answer, and agents can edit the Model through it.

## Quick start

Archidocs needs Node.js 22.18 or later. There is nothing to install: `npx` runs the CLI.

**1. Create a Workspace.**

```bash
npx archidocs init   # writes a starter archidocs/workspace.yaml
```

**2. Fetch the example.** Replace the starter files with the three files in [examples/quick-start/archidocs](examples/quick-start/archidocs):

```bash
base=https://raw.githubusercontent.com/chalharb/archidocs/v1/examples/quick-start/archidocs
curl -fsSL --create-dirs \
  -o archidocs/workspace.yaml "$base/workspace.yaml" \
  -o archidocs/shop/project.yaml "$base/shop/project.yaml" \
  -o archidocs/shop/model.yaml "$base/shop/model.yaml"
```

Its `archidocs/shop/model.yaml` declares, among other things, a System that holds two Services:

```yaml
systems:
  online-shop:
    name: Online Shop
    services:
      web:
        name: Web
        technology: TypeScript, React
        relationships:
          - to: api
            description: Places orders through
            technology: JSON/HTTPS
      api:
        name: API
        technology: Node.js
```

**3. Check it.**

```bash
npx archidocs check   # prints: 0 errors, 0 warnings
```

**4. Open the viewer.**

```bash
npx archidocs dev
```

Open <http://localhost:4321>. The [quick start](https://archidocs.dev/docs/start/quick-start/) walks through each file and the viewer.

## More

Read the [docs](https://archidocs.dev/docs/): the [CLI reference](https://archidocs.dev/docs/reference/cli/), [Agents and MCP](https://archidocs.dev/docs/concepts/agents-and-mcp/), [publishing](https://archidocs.dev/docs/guides/publish/github-pages/) and the [Glossary](https://archidocs.dev/docs/reference/glossary/).

## Examples

| Example | What it shows | Source | Demo |
| --- | --- | --- | --- |
| Big Bank plc | A fictional bank with five Teams, two Environments and a history of Revisions to browse and compare. | [examples/big-bank](examples/big-bank) | [big-bank.archidocs.dev](https://big-bank.archidocs.dev) |
| Kitchen sink | Every feature of the Model in one Workspace. | [examples/kitchen-sink](examples/kitchen-sink) | [kitchen-sink.archidocs.dev](https://kitchen-sink.archidocs.dev) |

## Development

Run `pnpm install`, then `pnpm dev` to serve the viewer and `pnpm test` to run the tests. See [CONTRIBUTING.md](CONTRIBUTING.md) for the rest.

## License

[MIT](LICENSE)
