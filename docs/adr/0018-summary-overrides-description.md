# A Summary overrides the Description wherever space is short

Every kind that has a `description` (Element, Relationship, Team, Environment, Network Connection, Deployment Target, View, Step and Tour) also takes an optional `summary`: one line of plain text. The `description` is the full write-up, in Markdown. Wherever only short text fits (a box's two text lines, an edge label, a tooltip, a Step arrow, an MCP list line), the `summary` shows. Without one, the first paragraph of the `description` shows, with its Markdown removed. Wherever the full text fits, such as the side panel, both show.

For Elements this only adds a field. For Relationships and Steps it changes what `description` means: it was the short label ("Reads prices from"), and it is now the full write-up, with `summary` as the label. The fallback keeps every existing label as it was, so no Workspace has to migrate, and all nine kinds now use the same pair of fields. A Step's arrow takes the most specific text first: the Step's `summary`, then its `description`, then the event `channel`, then the Relationship's short text. So an existing Step `description` still beats a Relationship `summary`.

## Consequences

Until an author moves an old label into `summary`, the side panel shows that label as the full `description` too: the reader sees the same line on the edge and in the panel.

## Considered Options

- **Keep the Relationship `description` as the label and add a long field, such as `details`**: it keeps old meanings, but gives Elements and Relationships opposite field names for the same two roles.
- **Leave Relationships alone and add `summary` to Elements only**: authors asked for long write-ups on Relationships too, and the kinds would drift apart.
