import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { HOME, parsePlace } from "../../src/place/index.ts";
import { Markdown } from "../../viewer/src/markdown.tsx";
import { placeLinks } from "../../viewer/src/place-links.ts";
import { Workspace } from "../../viewer/src/workspace.ts";
import { decisionsWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";

let workspace: Workspace;
beforeAll(async () => {
  const { bundle, issues } = await loadWorkspace({
    ...decisionsWorkspace,
    // A Network Target, a Saved View that shares its id with an Element, and a Tour.
    "shop/more.yaml": `targets:
  vpc:
    name: Shop VPC
    kind: vpc
    category: network
views:
  structural:
    cart:
      title: Cart picture
      level: c1
tours:
  intro:
    title: Intro
    stops:
      - place: c1
        say: Hello.
`,
  });
  expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  workspace = new Workspace(bundle);
});

const render = (source: string, place = HOME) => renderToStaticMarkup(createElement(Markdown, { source, places: placeLinks(workspace, place) }));
/** The hashes of the links an answer carries, with their text. */
const links = (html: string) => [...html.matchAll(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[2]!, m[1]!.replaceAll("&amp;", "&")] as const);
const target = (hash: string) => parsePlace(hash);

describe("Place links in an Assistant answer", () => {
  it("links a known Element to its Place, selected", () => {
    const [text, hash] = links(render("Owned by shop:cart."))[0]!;
    expect(text).toBe("shop:cart");
    expect(target(hash)).toMatchObject({ selected: "shop:cart" });
    expect(render("Owned by shop:cart.")).toContain("</a>.");
  });

  it("links a View of each kind", () => {
    const html = render("`c2/shop:checkout`, `shop:cart-flow`, `infrastructure/prod`, `c1`");
    expect(links(html).map(([text, hash]) => [text, target(hash).view])).toEqual([
      ["<code>c2/shop:checkout</code>", "c2/shop:checkout"],
      ["<code>shop:cart-flow</code>", "shop:cart-flow"],
      ["<code>infrastructure/prod</code>", "infrastructure/prod"],
      ["<code>c1</code>", "c1"],
    ]);
  });

  it("links an ADR, a Tour and a Deployment", () => {
    const html = render("shop:0001 then shop:intro then shop:cart@platform:eks-prod");
    const [adr, tour, deployment] = links(html).map(([, hash]) => target(hash));
    expect(adr).toMatchObject({ adr: "shop:0001" });
    expect(tour).toMatchObject({ tour: { id: "shop:intro", stop: 1 } });
    expect(deployment).toMatchObject({ view: "infrastructure/prod", selected: "shop:cart@platform:eks-prod" });
  });

  it("links a Target on an Environment's View that draws it, a Team as the Rail opens it, and an Environment", () => {
    const html = render("platform:eks-staging and shop:vpc, owned by `payments-team` in `staging`", { ...HOME, view: "c1" });
    expect(links(html).map(([text]) => text)).toEqual(["platform:eks-staging", "shop:vpc", "<code>payments-team</code>", "<code>staging</code>"]);
    const [hosting, network, team, environment] = links(html).map(([, hash]) => target(hash));
    expect(hosting).toMatchObject({ view: "infrastructure/staging", selected: "platform:eks-staging" });
    expect(network).toMatchObject({ view: "networking/prod", selected: "shop:vpc" });
    expect(team).toMatchObject({ view: "c1", lens: { team: "payments-team" } });
    expect(environment).toMatchObject({ view: "infrastructure/staging", selected: null });
    // A bare slug in prose is a word.
    expect(links(render("the payments-team works in staging"))).toEqual([]);
  });

  it("links an id written as a link's target, with the model's label, and leaves any other target as text", () => {
    const html = render("[the cart](shop:cart) and [the **landscape**](c1) and [gone](shop:nothing)");
    expect(links(html).map(([text, hash]) => [text, target(hash).selected ?? target(hash).view])).toEqual([
      ["the cart", "shop:cart"],
      ["the <strong>landscape</strong>", "c1"],
    ]);
    expect(html).toContain("gone");
  });

  it("leaves unknown ids, bare words and a bare c1 in prose as text", () => {
    const html = render("shop:nothing, cart, c1 and c2/shop:nothing");
    expect(links(html)).toEqual([]);
    expect(html).toContain("shop:nothing, cart, c1 and c2/shop:nothing");
  });

  it("links through bold, a table and before punctuation, and not in a code block or an existing link", () => {
    const html = render("**shop:cart**, (shop:cart-db)\n\n| id |\n|---|\n| shop:checkout |\n\n```\nshop:cart\n```\n\n[shop:cart](https://x.test)");
    expect(links(html).map(([text]) => text)).toEqual(["shop:cart", "shop:cart-db", "shop:checkout"]);
  });

  it("does not link the known start of a longer id", () => {
    expect(links(render("shop:cart-db-extra and shop:cart-flowers"))).toEqual([]);
  });

  it("links an id that names an Element and a View as the Element", () => {
    expect(target(links(render("shop:cart"))[0]![1]).view).not.toBe("shop:cart");
  });

  it("carries the Revision on screen into the link", () => {
    const [, hash] = links(render("shop:cart", { ...HOME, at: "v1" }))[0]!;
    expect(target(hash).at).toBe("v1");
  });

  it("shows a URL the model writes as text, an image as its alt text, and keeps ADR bodies as they were", () => {
    const html = render("[docs](https://evil.test/x) and https://evil.test/y and ![pic](https://evil.test/p.png) and [here](#/view/c2)");
    expect(links(html)).toEqual([]);
    expect(html).not.toContain("<img");
    expect(html).toContain("docs (https://evil.test/x)");
    expect(html).toContain("pic (https://evil.test/p.png)");
    expect(html).toContain("here (#/view/c2)");
    expect(renderToStaticMarkup(createElement(Markdown, { source: "[a](https://a.test)" }))).toContain('<a href="https://a.test" target="_blank"');
  });
});
