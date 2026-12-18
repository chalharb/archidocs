/** A thing in the Model that has a Summary and a Description (ADR 0018). */
export interface Described {
  summary?: string | null;
  description?: string | null;
}

/** Markdown syntax to drop from a paragraph, in order. */
const MARKDOWN: [RegExp, string][] = [
  [/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/gm, ""], // a table's separator row
  [/^\s{0,3}(?:#{1,6}\s+|>\s?)/gm, ""], // heading or blockquote marker
  [/^\s*(?:[-*+]|\d+[.)])\s+(?:[-*+]\s+)?/gm, ""], // list marker, a nested one on the same line too
  [/!?\[([^\]]*)\]\([^)]*\)/g, "$1"], // link or image: keep its text
  [/`([^`]*)`/g, "$1"], // inline code
  [/(\*\*|__|~~)(.+?)\1/g, "$2"], // strong or strikethrough
  [/(?<![\w*])[*_](?=\S)(.+?)(?<=\S)[*_](?![\w*])/g, "$1"], // emphasis
  [/\|/g, " "], // table cell walls
];

/** A Markdown paragraph as one line of plain text. */
function plain(paragraph: string): string {
  let s = paragraph;
  for (const [re, to] of MARKDOWN) s = s.replace(re, to);
  return s.replace(/\s+/g, " ").trim();
}

/**
 * The short text of a thing, for wherever only one line fits: its `summary`,
 * else the first paragraph of its `description` as plain text, else undefined.
 * A missing thing has none.
 */
export function shortText({ summary, description }: Described = {}): string | undefined {
  const s = summary?.trim();
  if (s) return s;
  const first = description?.trim().split(/\n\s*\n/)[0];
  return (first && plain(first)) || undefined;
}

/** A thing's `summary` and `description`, each left out when it has none. */
export const texts = ({ summary, description }: { summary: string | null; description: string | null }) => ({
  ...(summary === null ? {} : { summary }),
  ...(description === null ? {} : { description }),
});
