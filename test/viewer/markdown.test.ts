import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "../../viewer/src/markdown.tsx";

const render = (source: string, shift?: number) => renderToStaticMarkup(createElement(Markdown, { source, shift }));

describe("Markdown", () => {
  it("renders the MADR basics", () => {
    const html = render("## Context\n\nA *b* **c** `d`\n\n- one\n- two\n\n1. x\n\n> q\n\n```sh\nls\n```");
    expect(html).toContain("<h2>Context</h2>");
    expect(html).toContain("<em>b</em> <strong>c</strong> <code>d</code>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<pre><code");
  });

  it("renders a table with column alignment inside a scrolling region", () => {
    const html = render("| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |");
    expect(html).toMatch(/<div class="arc-table-scroll"[^>]*tabindex="0"><table>/);
    expect(html).toContain('<th style="text-align:left">a</th>');
    expect(html).toContain('<th style="text-align:center">b</th>');
    expect(html).toContain('<td style="text-align:right">3</td>');
  });

  it("renders strikethrough, task lists, autolinks and nested lists", () => {
    const html = render("~~gone~~\n\n- [x] done\n- [ ] todo\n  - nested\n\nsee https://example.com");
    expect(html).toContain("<del>gone</del>");
    expect(html).toContain('<input type="checkbox" disabled="" checked=""/>');
    expect(html).toMatch(/<ul>\s*<li>nested<\/li>\s*<\/ul>/);
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noreferrer">https://example.com</a>');
  });

  it("shifts headings down and stops at h6", () => {
    expect(render("# a\n\n### b\n\n###### c", 2)).toBe("<h3>a</h3>\n<h5>b</h5>\n<h6>c</h6>");
  });

  it("opens http, mailto and relative links in a new tab", () => {
    for (const href of ["https://a.test/x", "mailto:a@b.test", "./x.md", "#top", "/p"]) {
      expect(render(`[t](${href})`)).toContain(`<a href="${href}" target="_blank" rel="noreferrer">t</a>`);
    }
  });

  it("shows any other link as text", () => {
    for (const href of ["javascript:alert(1)", "data:text/html,x", "vbscript:x"]) {
      expect(render(`[t](${href})`)).toBe("<p>t</p>");
    }
  });

  it("never fetches an image, and renders no raw HTML", () => {
    expect(render("![logo](https://a.test/l.png)")).toBe('<p><a href="https://a.test/l.png" target="_blank" rel="noreferrer">logo</a></p>');
    expect(render("![x](javascript:alert(1))")).toBe("<p>x</p>");
    const html = render('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
  });
});
