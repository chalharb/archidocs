import type { ComponentProps, ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Renders GitHub-flavored Markdown (tables, strikethrough, task lists,
 * autolinks, nested lists) as React elements, never as HTML strings, and
 * ignores raw HTML, so nothing in a body can run script. Headings shift down
 * by `shift` levels so they nest under the reader's own title.
 */
export function Markdown({ source, shift = 0 }: { source: string; shift?: number }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components(shift)}>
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
