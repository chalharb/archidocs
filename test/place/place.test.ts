import { afterEach, describe, expect, it, vi } from "vitest";
import { backPlace, elementPlace, isBase, findEdge, formatPlace, HOME, panelStack, parsePlace, URL_PARAMETERS, VIEW_ROUTE, viewPlace } from "../../src/place/index.ts";
import { elementTreeWorkspace, validWorkspace } from "../support/fixtures.ts";
import { loadWorkspace } from "../support/workspace.ts";

/**
 * One hash per listed parameter, with what it needs beside it (`way` reads
 * only with `impact`). Each must parse to a place that formats back to it.
 */
const samples: Record<string, string> = {
  open: "open=shop:checkout,payments:payments",
  closed: "closed=shop:checkout,payments:payments",
  sel: "sel=shop:cart",
  rel: "rel=shop:web,payments:payments",
  dir: "dir=LR",
  impact: "impact=shop:cart&way=both",
  way: "impact=shop:cart&way=upstream",
  team: "team=payments-team",
  from: "from=shop:web&to=payments:payments",
  to: "from=shop:web&to=payments:payments",
  paths: "from=shop:web&to=payments:payments&paths=4",
  picks: "picks=shop:cart,shop:web",
  step: "step=3",
  mode: "mode=graph",
  brokers: "brokers=1",
  at: "at=v1",
  vs: "vs=2025-07-21",
  adr: "adr=shop:0002",
  tour: "tour=shop:first-day&stop=2",
  stop: "tour=shop:first-day&stop=3",
};

const names = URL_PARAMETERS.map((p) => p.name);
const hash = (view: string, query = "") => `${VIEW_ROUTE.prefix}${view}${query ? `?${query}` : ""}`;

/** The query parameters `parsePlace` reads while parsing `h`. */
function keysRead(h: string): Set<string> {
  const read = new Set<string>();
  for (const method of ["get", "getAll", "has"] as const) {
    const original = URLSearchParams.prototype[method] as (this: URLSearchParams, name: string) => unknown;
    vi.spyOn(URLSearchParams.prototype, method).mockImplementation(function (this: URLSearchParams, name: string) {
      read.add(name);
      return original.call(this, name);
    } as never);
  }
  parsePlace(h);
  vi.restoreAllMocks();
  return read;
}

afterEach(() => vi.restoreAllMocks());

describe("the parameter list", () => {
  it("names each parameter once, with its values and what it does", () => {
    expect(new Set(names).size).toBe(names.length);
    for (const p of URL_PARAMETERS) {
      expect(p.values.trim(), p.name).not.toBe("");
      expect(p.does.trim(), p.name).not.toBe("");
    }
  });

  it("has a sample here for every listed parameter", () => {
    expect(Object.keys(samples).sort()).toEqual([...names].sort());
  });

  it("holds every parameter the parser reads", () => {
    const every = hash("c2", Object.values(samples).join("&"));
    const queries = [every, ...Object.values(samples).map((q) => hash("c2", q)), hash("c2"), "#/nowhere"];
    for (const h of queries) for (const key of keysRead(h)) expect(names, `parsePlace reads "${key}"`).toContain(key);
  });

  it("is read in full by the parser", () => {
    const read = new Set(Object.values(samples).flatMap((q) => [...keysRead(hash("c2", q))]));
    for (const name of names) expect(read, name).toContain(name);
  });
});

describe("parsing and formatting", () => {
  it.each(Object.entries(samples))("%s round-trips", (name, query) => {
    const h = hash("c2", query);
    expect(formatPlace(parsePlace(h))).toBe(h);
    expect(parsePlace(h), `${name} changes nothing`).not.toEqual(parsePlace(hash("c2", query.replace(new RegExp(`(^|&)${name}=[^&]*`), ""))));
  });

  it("writes parameters in the list's order, whatever order they were read in", () => {
    // One Lens at a time: the Connect to… Lens, whose three parameters can all be present; and `sel`, which `rel` gives way to.
    const pairs = Object.values(samples).flatMap((q) => q.split("&"));
    const value = (name: string) => pairs.find((p) => p.startsWith(`${name}=`))!;
    const present = names.filter((n) => !["impact", "way", "team", "rel"].includes(n));
    const query = (order: readonly string[]) => order.map(value).join("&");
    expect(formatPlace(parsePlace(hash("c2", query([...present].reverse()))))).toBe(hash("c2", query(present)));
  });

  it("formats the route from VIEW_ROUTE, keeping `/`, `:` and `@` in ids", () => {
    expect(formatPlace({ ...HOME, view: "c2/shop:checkout" })).toBe(`${VIEW_ROUTE.prefix}c2/shop:checkout`);
    expect(formatPlace({ ...HOME, view: "infrastructure/prod", picks: ["shop:cart@platform:eks-prod"] })).toBe(`${VIEW_ROUTE.prefix}infrastructure/prod?picks=shop:cart@platform:eks-prod`);
    expect(VIEW_ROUTE.syntax).toBe(`${VIEW_ROUTE.prefix}<view-id>`);
  });
});

describe("a Tour in the URL", () => {
  it("starts at its first Stop when the link names none, and is dropped without a Tour", () => {
    expect(parsePlace(hash("c1", "tour=shop:first-day")).tour).toEqual({ id: "shop:first-day", stop: 1 });
    expect(parsePlace(hash("c1", "stop=2")).tour).toBeNull();
  });

  it("stays on as the reader opens another View", () => {
    const touring = parsePlace(hash("c1", "tour=shop:first-day&stop=2"));
    expect(viewPlace("c2", null, null, touring).tour).toEqual({ id: "shop:first-day", stop: 2 });
  });
});

describe("what existing URLs mean", () => {
  it("lands an empty or foreign hash on the C1 Landscape", () => {
    expect(parsePlace("")).toEqual(HOME);
    expect(parsePlace("#/elsewhere/c3")).toEqual(HOME);
    expect(parsePlace("#/view/")).toEqual(HOME);
  });

  it("lands a View id cut off mid-escape on the C1 Landscape, and still reads the query", () => {
    expect(parsePlace("#/view/c2%").view).toBe(HOME.view);
    expect(parsePlace("#/view/%E0%A4%A").view).toBe(HOME.view);
    expect(parsePlace("#/view/c2%?open=a").open).toEqual(["a"]);
    expect(parsePlace("#/view/c2%2Fshop%3Acheckout").view).toBe("c2/shop:checkout");
  });

  it("reads an Impact Lens with no way as both ways, and an unknown way as both", () => {
    expect(parsePlace("#/view/c2?impact=shop:cart").lens).toEqual({ impact: "shop:cart", direction: "both" });
    expect(parsePlace("#/view/c2?impact=shop:cart&way=sideways").lens).toEqual({ impact: "shop:cart", direction: "both" });
  });

  it("prefers impact over team over a path, and needs both ends of a path", () => {
    expect(parsePlace("#/view/c2?team=t&impact=a").lens).toEqual({ impact: "a", direction: "both" });
    expect(parsePlace("#/view/c2?from=a&to=b&team=t").lens).toEqual({ team: "t" });
    expect(parsePlace("#/view/c2?from=a").lens).toBeNull();
    expect(parsePlace("#/view/c2?from=a&to=b").lens).toEqual({ path: { from: "a", to: "b", paths: "shortest" } });
    expect(formatPlace(parsePlace("#/view/c2?from=a&to=b&paths=shortest"))).toBe("#/view/c2?from=a&to=b");
  });

  it("ignores an unknown direction, a step that isn't a positive whole number, and other mode and brokers values", () => {
    const place = parsePlace("#/view/c2?dir=UP&step=0&mode=sequence&brokers=yes");
    expect(place).toEqual({ ...HOME, view: "c2" });
    expect(parsePlace("#/view/c2?step=2.5").step).toBeNull();
  });

  it("reads brokers=1 as on, brokers=0 as off, and anything else or nothing as the Workspace's default", () => {
    expect(parsePlace("#/view/c2?brokers=1").brokers).toBe(true);
    expect(parsePlace("#/view/c2?brokers=0").brokers).toBe(false);
    expect(parsePlace("#/view/c2").brokers).toBeNull();
    expect(formatPlace(parsePlace("#/view/c2?brokers=0"))).toBe("#/view/c2?brokers=0");
    expect(formatPlace(parsePlace("#/view/c2"))).toBe("#/view/c2");
  });

  it("round-trips closed Systems beside open boxes, and keeps them apart", () => {
    const h = "#/view/c2?open=shop:cart&closed=payments:payments,shop:legacy&sel=shop:cart";
    const place = parsePlace(h);
    expect(place).toMatchObject({ open: ["shop:cart"], closed: ["payments:payments", "shop:legacy"] });
    expect(formatPlace(place)).toBe(h);
    expect(parsePlace("#/view/c2?closed=a,,a").closed).toEqual(["a"]);
  });

  it("drops repeated and empty ids from lists, and decodes the View id", () => {
    expect(parsePlace("#/view/c2?open=a,,a,b&picks=").open).toEqual(["a", "b"]);
    expect(parsePlace("#/view/c2%2Fshop%3Acheckout").view).toBe("c2/shop:checkout");
  });
});

describe("the selected edge", () => {
  it("reads and writes rel as the edge's two nodes", () => {
    const place = parsePlace(hash("c2", "rel=shop:web,payments:payments"));
    expect(place.edge).toEqual({ from: "shop:web", to: "payments:payments" });
    expect(formatPlace(place)).toBe(hash("c2", "rel=shop:web,payments:payments"));
  });

  it("reads and writes a dotted event edge as a third value", () => {
    const place = parsePlace(hash("c2", "rel=shop:web,payments:payments,event"));
    expect(place.edge).toEqual({ from: "shop:web", to: "payments:payments", kind: "event" });
    expect(formatPlace(place)).toBe(hash("c2", "rel=shop:web,payments:payments,event"));
  });

  it("reads a call edge's kind and writes it back without one", () => {
    const place = parsePlace(hash("c2", "rel=a,b,call"));
    expect(place.edge).toEqual({ from: "a", to: "b", kind: "call" });
    expect(formatPlace(place)).toBe(hash("c2", "rel=a,b"));
  });

  it("reads and writes a bidirectional edge as a third value", () => {
    const place = parsePlace(hash("c2", "rel=shop:web,payments:payments,bidirectional"));
    expect(place.edge).toEqual({ from: "shop:web", to: "payments:payments", kind: "bidirectional" });
    expect(formatPlace(place)).toBe(hash("c2", "rel=shop:web,payments:payments,bidirectional"));
  });

  it("gives way to a selected node", () => {
    expect(parsePlace(hash("c2", "sel=shop:cart&rel=shop:web,payments:payments")).edge).toBeNull();
    expect(formatPlace({ ...HOME, view: "c2", selected: "shop:cart", edge: { from: "a", to: "b" } })).toBe(hash("c2", "sel=shop:cart"));
  });

  it("finds the edge of the kind written, a call when none is", () => {
    const edges = [
      { from: "a", to: "b", kind: "call" as const },
      { from: "a", to: "b", kind: "event" as const },
    ];
    expect(findEdge(edges, { from: "a", to: "b" })).toBe(edges[0]);
    expect(findEdge(edges, { from: "a", to: "b", kind: "event" })).toBe(edges[1]);
    expect(findEdge(edges, { from: "a", to: "b", kind: "bidirectional" })).toBeUndefined();
  });

  it("finds the only edge on a pair with no call when the kind isn't written, as older links have it", () => {
    const edges = [{ from: "a", to: "b", kind: "event" as const }];
    expect(findEdge(edges, { from: "a", to: "b" })).toBe(edges[0]);
    expect(findEdge([...edges, { from: "a", to: "b", kind: "bidirectional" as const }], { from: "a", to: "b" })).toBeUndefined();
  });

  it("ignores a rel that isn't exactly two nodes", () => {
    expect(parsePlace(hash("c2", "rel=shop:web")).edge).toBeNull();
    expect(parsePlace(hash("c2", "rel=a,b,c")).edge).toBeNull();
  });
});

describe("elementPlace", () => {
  const cases: [string, string, string][] = [
    ["a Component, on its Service's View", "shop:cart-api", "#/view/c3/shop:cart?sel=shop:cart-api"],
    ["a Service with Components, on its own View", "shop:cart", "#/view/c3/shop:cart?sel=shop:cart"],
    ["a Service in a System, on the System's View", "shop:payments", "#/view/c2/shop:checkout?sel=shop:payments"],
    ["a Person, on the C1 Landscape", "shop:shopper", "#/view/c1?sel=shop:shopper"],
  ];
  it.each(cases)("puts %s", async (_, id, hash) => {
    const { bundle } = await loadWorkspace(elementTreeWorkspace);
    const place = elementPlace(bundle, id);
    expect(formatPlace(place)).toBe(hash);
    expect(parsePlace(formatPlace(place))).toEqual(place);
  });

  it("puts an Element outside any System on the C2 Landscape", async () => {
    const { bundle } = await loadWorkspace(validWorkspace);
    const place = elementPlace(bundle, "shop:web");
    expect(formatPlace(place)).toBe("#/view/c2?sel=shop:web");
    expect(parsePlace(formatPlace(place))).toEqual(place);
  });
});

describe("the Panel stack", () => {
  const at = (query: string) => parsePlace(hash("c2", query));

  it.each([
    ["nothing on a Structural View", "", false, []],
    ["nothing but the walkthrough on a Dynamic View", "", true, ["walkthrough"]],
    ["Changes while Comparing", "vs=v1", false, ["changes"]],
    ["the walkthrough, not Changes, on a Dynamic View with vs", "vs=v1", true, ["walkthrough"]],
    ["the Element", "sel=shop:cart", false, ["element"]],
    ["the edge", "rel=shop:web,shop:cart", false, ["edge"]],
    ["the ADR alone", "adr=shop:0002", false, ["adr"]],
    ["Changes, the Element and its ADR", "sel=shop:cart&vs=v1&adr=shop:0002", false, ["changes", "element", "adr"]],
    ["the walkthrough, the Step, the Element and its ADR", "sel=shop:cart&step=2&adr=shop:0002", true, ["walkthrough", "step", "element", "adr"]],
    ["the walkthrough, the Step and the edge", "rel=shop:web,shop:cart&step=2", true, ["walkthrough", "step", "edge"]],
  ] as const)("holds %s", (_, query, dynamic, stack) => {
    expect(panelStack(at(query), dynamic)).toEqual(stack);
  });

  it.each([
    ["the ADR before the Element", "sel=shop:cart&step=2&adr=shop:0002", "sel=shop:cart&step=2"],
    ["the Element before the Step", "sel=shop:cart&step=2", "step=2"],
    ["the edge before the Step", "rel=shop:web,shop:cart&step=2&vs=v1", "step=2&vs=v1"],
    ["the Step", "step=2&vs=v1", "vs=v1"],
  ])("Back clears %s", (_, query, back) => {
    expect(backPlace(at(query))).toEqual(at(back));
  });

  it("counts only the walkthrough and Changes as base content", () => {
    expect(["walkthrough", "changes", "step", "element", "edge", "adr", "Walkthrough", 1, null].filter(isBase)).toEqual(["walkthrough", "changes"]);
  });

  it("has no Back from the base content or an empty stack", () => {
    expect(backPlace(at("vs=v1"))).toBeNull();
    expect(backPlace(at(""))).toBeNull();
  });

  // Every combination of step, selected, edge, adr and vs, on both kinds of View.
  const combinations = ["", "step=2"].flatMap((step) =>
    ["", "sel=shop:cart", "rel=shop:web,shop:cart"].flatMap((selection) =>
      ["", "adr=shop:0002"].flatMap((adr) => ["", "vs=v1"].flatMap((vs) => [true, false].map((dynamic) => ({ query: [step, selection, adr, vs].filter(Boolean).join("&"), dynamic })))),
    ),
  );
  const ORDER = ["walkthrough", "changes", "step", "element", "edge", "adr"];

  it.each(combinations)("Back from $query (dynamic: $dynamic) leaves the stack one level shallower, its order kept", ({ query, dynamic }) => {
    const place = at(query);
    const stack = panelStack(place, dynamic);
    expect([...stack].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))).toEqual(stack);
    const back = backPlace(place);
    const base = stack.filter((l) => l === "walkthrough" || l === "changes");
    if (stack.length === base.length) expect(back).toBeNull();
    else expect(panelStack(back!, dynamic)).toEqual(stack.slice(0, -1));
  });
});
