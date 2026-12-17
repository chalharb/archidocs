import type { ComponentProps, ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { PlaceLinks } from "./place-links.ts";

/**
 * Renders GitHub-flavored Markdown (tables, strikethrough, task lists,
 * autolinks, nested lists) as React elements, never as HTML strings, and
 * ignores raw HTML, so nothing in a body can run script. Headings shift down
 * by `shift` levels so they nest under the reader's own title.
 *
 * With `places`, the text is the model's (ADR 0017): each id it names that `places` knows becomes a link to its
 * Place, and any other link or image, a URL it wrote, is shown as text.
 */
export function Markdown({ source, shift = 0, places }: { source: string; shift?: number; places?: PlaceLinks }) {
  return (
    <ReactMarkdown remarkPlugins={places ? [remarkGfm, () => (tree: Node) => linkIds(tree, places)] : [remarkGfm]} components={places ? { ...components(shift), ...asText } : components(shift)}>
      {source}
    </ReactMarkdown>
  );
}

function components(shift: number): Components {
  const heading = (level: number) => {
    const Tag = `h${Math.min(6, level + shift)}` as "h1";
    return ({ children }: ComponentProps<"h1">) => <Tag>{children}</Tag>;
  };
  return {
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4),
    h5: heading(5),
    h6: heading(6),
    a: ({ href, children }) => <Link href={href}>{children}</Link>,
    // A remote image would make the viewer fetch from a third party, so an image is its alt text as a link.
    img: ({ src, alt }) => <Link href={src}>{alt || src}</Link>,
    table: ({ children }) => (
      <div className="arc-table-scroll" role="region" aria-label="Table" tabIndex={0}>
        <table>{children}</table>
      </div>
    ),
  };
}

/** A link out of the viewer; anything but http(s), mailto or a relative path is shown as text. */
function Link({ href, children }: { href: string | undefined; children: ReactNode }) {
  if (!href || !/^(https?:|mailto:|[./#]|[^:]*$)/i.test(href)) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** The model's links and images, shown as text; only the links `linkIds` made are anchors, and those are the viewer's own. */
const asText: Components = {
  a: ({ href, children, node }) => (node?.properties?.dataPlace === undefined ? <>{children}{href && href !== children ? ` (${href})` : ""}</> : <a href={href}>{children}</a>),
  img: ({ src, alt }) => <>{alt ? `${alt} (${src})` : src}</>,
};

/** The part of an mdast node that `linkIds` reads and writes. */
interface Node {
  type: string;
  value?: string;
  children?: Node[];
  url?: string;
  data?: unknown;
}

/** What an id is made of: a lowercase slug with `:`, `/` and `@` joining Projects, Views and Deployments. */
const ID = /(?<![\w@:/.-])[a-z0-9][a-z0-9:/@-]*/g;

/** Turns each id `places` knows into a link: in text, an inline code span that is only an id, or a link's target. Never inside a link, an image or a code block. */
function linkIds(parent: Node, places: PlaceLinks): void {
  parent.children = parent.children?.flatMap((node): Node[] => {
    if (node.type === "inlineCode") {
      const url = places(node.value!, true);
      return url === undefined ? [node] : [placeLink(url, [node])];
    }
    if (node.type === "link") {
      const url = places(node.url!, true);
      return url === undefined ? [node] : [placeLink(url, node.children!)];
    }
    if (node.type !== "text") {
      if (node.children && node.type !== "linkReference") linkIds(node, places);
      return [node];
    }
    const out: Node[] = [];
    let from = 0;
    for (const match of node.value!.matchAll(ID)) {
      // A closing `:` or `-` after an id is punctuation.
      const id = match[0].replace(/[:/@-]+$/, "");
      const url = places(id, false);
      if (url === undefined) continue;
      if (match.index > from) out.push({ type: "text", value: node.value!.slice(from, match.index) });
      out.push(placeLink(url, [{ type: "text", value: id }]));
      from = match.index + id.length;
    }
    if (from === 0) return [node];
    if (from < node.value!.length) out.push({ type: "text", value: node.value!.slice(from) });
    return out;
  });
}

const placeLink = (url: string, children: Node[]): Node => ({ type: "link", url, children, data: { hProperties: { dataPlace: "" } } });
