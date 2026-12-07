import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rules } from "../../src/core/rules/index.ts";
import { EXAMPLES, exportDiagrams, THEMES } from "../src/lib/examples.ts";
import { repoPath, VERSION } from "../src/lib/repo.ts";
import { SHOTS } from "../src/screenshots.ts";
import { sharedSite } from "./support.ts";

const file = (path: string) => join(sharedSite(), path);
const read = (path: string) => readFileSync(file(path), "utf8");

describe("the built site", () => {
  it("has a page for every rule in the registry", () => {
    for (const rule of rules) expect(existsSync(file(`docs/reference/rules/${rule.id}/index.html`)), rule.id).toBe(true);
  });

  it("shows what check prints and why on a rule's page, and groups the rule index by area", () => {
    const page = read("docs/reference/rules/unknown-element.md");
    expect(page).toContain('```text\nshop/cart.yaml:4:9  error  unknown-element  Unknown Element "chekout" in Project "shop"; did you mean "checkout"?\n```');
    expect(page).toMatch(/^## Why$/m);
    const index = read("docs/reference/rules/index.html");
    for (const area of ["workspace", "elements", "relationships", "deployments", "views", "decisions"]) expect(index).toContain(`<h2 id="${area}"`);
  });

  it("has llms.txt, llms-full.txt and llms-small.txt, the small one without the Examples and the Changelog", () => {
    const index = read("llms.txt");
    expect(index).toContain("archidocs guide");
    expect(index).toContain("get_guide");
    expect(index).toContain("https://archidocs.dev/llms-full.txt");
    const full = read("llms-full.txt");
    const small = read("llms-small.txt");
    for (const title of ["# Big Bank", "# Changelog"]) {
      expect(full).toContain(`\n${title}\n`);
      expect(small).not.toContain(`\n${title}\n`);
    }
    expect(small).toContain("\n# archidocs export\n");
    // The landing page is not a docs page, so it is in none of them.
    expect(full).not.toContain("Same answer for people and agents");
  });

  it("has a Markdown copy of each page, hand-written and generated", () => {
    expect(read("docs/start/quick-start.md")).toContain("archidocs init");
    // Sample fences are filled from their files, Diagrams become images, and MDX imports go.
    const tutorial = read("docs/start/tutorial.md");
    expect(tutorial).toContain('```yaml title="digital/project.yaml"\nid: digital\n');
    expect(tutorial).not.toContain('file="examples/');
    expect(tutorial).not.toMatch(/^import /m);
    expect(read("docs/examples/big-bank.md")).toContain("![Everything that depends on the Big Bank mainframe");
    const generated = read("docs/reference/cli/export.md");
    expect(generated).toMatch(/^# archidocs export$/m);
    expect(generated).toMatch(/^### `--all-saved`$/m);
  });

  it("shows the quick start's files and screenshots from examples/quick-start, which is no demo", () => {
    const html = read("docs/start/quick-start/index.html");
    // Its Workspace isn't deployed, so it has screenshots of the viewer but no live viewer to link, and no Examples page.
    for (const shot of ["quick-start-landscape", "quick-start-online-shop"]) {
      for (const theme of ["light", "dark"]) {
        expect(html).toContain(`src="/screenshots/${theme}/${shot}.png"`);
        expect(readFileSync(file(`screenshots/${theme}/${shot}.png`)).subarray(1, 4).toString()).toBe("PNG");
      }
    }
    expect(html).not.toContain("Open in the live viewer");
    expect(existsSync(file("docs/examples/quick-start/index.html"))).toBe(false);

    // The Markdown copy: each file in full under its path, the screenshots as images.
    const markdown = read("docs/start/quick-start.md");
    expect(markdown).toContain('```yaml title="archidocs/shop/project.yaml"\nid: shop\nname: Shop\nowner: storefront\n```');
    expect(markdown).toContain("](/screenshots/light/quick-start-landscape.png)");
    expect(markdown).not.toMatch(/<\/?Tab|<Screenshot|file="examples\/|Open in the live viewer|^import /m);
  });

  it("shows the installation page's package-manager tabs, and each tab under its label in the Markdown copy", () => {
    const html = read("docs/start/installation/index.html");
    // Install, upgrade and uninstall each have npm, pnpm and npx tabs; pinning has GitHub Actions and GitLab CI.
    expect(html.match(/<a role="tab"/g)).toHaveLength(11);
    const markdown = read("docs/start/installation.md");
    expect(markdown).toContain("**pnpm**\n\nGlobally:\n\n```bash\npnpm add --global archidocs\n```");
    expect(markdown).not.toMatch(/<\/?Tab|^import /m);
  });

  it("serves a picture for every shot in the shot list, in both themes", () => {
    for (const shot of SHOTS) for (const theme of THEMES) expect(existsSync(file(`screenshots/${theme}/${shot.id}.png`)), `${theme}/${shot.id}`).toBe(true);
  });

  it("carries the Archidocs brand: the mark beside the title, and the viewer's favicon", () => {
    const html = read("docs/index.html");
    expect(html).toMatch(/<img[^>]*src="\/_astro\/archidocs-mark-dark\.[^"]+\.svg"/);
    expect(html).toMatch(/<img[^>]*src="\/_astro\/archidocs-mark-light\.[^"]+\.svg"/);
    expect(html).toContain('href="/favicon.svg"');
    expect(read("favicon.svg")).toBe(readFileSync(repoPath("viewer/public/favicon.svg"), "utf8"));
  });

  it("preloads the two font files the page's stylesheets use, on the landing page and the docs", () => {
    for (const page of ["index.html", "docs/start/quick-start/index.html"]) {
      const html = read(page);
      const preloads = [...html.matchAll(/<link rel="preload" as="font"[^>]*href="([^"]+)"/g)].map((m) => m[1]!);
      expect(preloads, page).toHaveLength(2);
      const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => read(m[1]!)).join("");
      for (const href of preloads) {
        expect(existsSync(file(href)), href).toBe(true);
        expect(css, `${page} ${href}`).toContain(`url(${href})`);
      }
    }
  });

  it("serves the Markdown copies and llms files as UTF-8", () => {
    expect(read("_headers")).toContain("Content-Type: text/markdown; charset=utf-8");
  });

  it("has every example's Saved Views in light and dark, labelled with the example and release", async () => {
    const diagrams = await exportDiagrams();
    for (const example of EXAMPLES) {
      const keys = [...diagrams.keys()].filter((k) => k.startsWith(`${example.slug}/`));
      expect(keys.length, example.slug).toBeGreaterThan(0);
      for (const key of keys) {
        const svg = read(`diagrams/${key}.svg`);
        expect(svg).toContain(`${example.name} · v${VERSION}`);
      }
      expect(keys.filter((k) => k.includes("/light/")).length).toBe(keys.filter((k) => k.includes("/dark/")).length);
    }
  });

  it("shows a Diagram in both themes with a link to the live viewer", () => {
    const html = read("docs/examples/big-bank/index.html");
    expect(html).toContain('src="/diagrams/big-bank/light/digital_mainframe-outage.svg"');
    expect(html).toContain('src="/diagrams/big-bank/dark/digital_mainframe-outage.svg"');
    expect(html).toContain('href="https://big-bank.archidocs.dev/#/view/digital:mainframe-outage"');
  });
});
