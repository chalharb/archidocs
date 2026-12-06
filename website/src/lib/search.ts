/**
 * Pagefind's ranking for the site's search, which Starlight merges over its
 * own defaults (its `pageLength` default is also 0.1, so this pins it against
 * a change there). Untuned, Pagefind's length
 * normalisation (`pageLength` 0.75) let short pages that mention a tool in
 * passing, like the agent guide's topics, outrank the long MCP tool pages
 * where the tool is a heading of its own. A low `pageLength`, with identifier
 * headings weighted (src/plugins/identifier-headings.ts), keeps a rule id, a
 * CLI flag or an MCP tool name finding its reference page first
 * (website/e2e/search.spec.ts).
 */
export const PAGEFIND_RANKING = { pageLength: 0.1 } as const;

/**
 * Pagefind's indexing. Keeping `-` in words lets a `--flag` query match the
 * flag's own heading rather than the bare word, so `--example` finds `init`
 * while `example` still finds the Examples page. Hyphenated words are still
 * indexed by their parts too, so `field` finds `unknown-field`.
 */
export const PAGEFIND_INDEX = { includeCharacters: "-" } as const;
