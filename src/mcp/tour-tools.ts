import { z } from "zod";
import { shortText, texts } from "../core/short-text.ts";
import { listViews } from "../core/views/index.ts";
import { formatPlace, parsePlace } from "../place/index.ts";
import { count, listHead } from "./format.ts";
import { notFound, ok } from "./result.ts";
import { Limit } from "./schemas.ts";
import { page } from "./shape.ts";
import { defineTool, type ToolHost } from "./tools.ts";

/** The Tours: the list and one Tour with its Stops. */
export function registerTourTools(host: ToolHost): void {
  defineTool(
    host,
    "list_tours",
    "read",
    {
      title: "List Tours",
      description: "The Tours, by id (project:tour-id): guided walks through the viewer that a Team wrote, each a list of Stops. `stops` is how many it has; `get_tour` returns them.",
      input: z.object({ limit: Limit }),
      output: z.object({ total: z.number(), truncated: z.boolean(), tours: z.array(z.object({ id: z.string(), title: z.string(), summary: z.string().optional(), description: z.string().optional(), stops: z.number() })) }),
    },
    ({ limit }, { bundle }) => {
      const { items, total, truncated } = page(
        bundle.tours.map((t) => ({ id: t.id, title: t.title, ...texts(t), stops: t.stops.length })),
        limit,
      );
      return ok({ total, truncated, tours: items }, [listHead(total, "Tour", truncated, limit), ...items.map((t) => `- ${t.id}: ${t.title} (${count(t.stops, "Stop")})`)].join("\n"));
    },
  );

  defineTool(
    host,
    "get_tour",
    "read",
    {
      title: "Get Tour",
      description:
        "One Tour by id (project:tour-id), Stop by Stop, in the order the viewer plays them. Each Stop has its number `n`, a `title` (its own, else the title of the View it opens), its `place` (the viewer link `#/view/<view-id>?…`, every id qualified; read it with get_view and the Lens tools, as the viewer would draw it), and `say`, the Markdown note the viewer shows there. With a viewer base URL configured, each Stop also has a `viewerUrl` that opens the viewer at that Stop with the Tour playing.",
      input: z.object({ id: z.string().min(1).describe("A Tour id, project:tour-id") }),
      output: z.object({
        id: z.string(),
        project: z.string(),
        title: z.string(),
        summary: z.string().optional(),
        description: z.string().optional(),
        stops: z.array(z.object({ n: z.number(), title: z.string(), place: z.string(), viewerUrl: z.string().optional(), say: z.string() })),
        source: z.object({ file: z.string(), line: z.number() }),
      }),
    },
    ({ id }, { bundle }) => {
      const tour = bundle.tours.find((t) => t.id === id);
      if (!tour) return notFound("Tour", id, bundle.tours.map((t) => t.id));
      const titles = new Map(listViews(bundle).map((v) => [v.id, v.title]));
      const stops = tour.stops.map((s, i) => {
        const place = parsePlace(s.place);
        const link = host.viewerUrl ? new URL(host.viewerUrl) : undefined;
        if (link) link.hash = formatPlace({ ...place, tour: { id, stop: i + 1 } });
        return { n: i + 1, title: s.title ?? titles.get(place.view) ?? place.view, place: s.place, ...(link ? { viewerUrl: link.href } : {}), say: s.say };
      });
      const short = shortText(tour);
      return ok(
        { id, project: tour.project, title: tour.title, ...texts(tour), stops, source: tour.source },
        [
          `${tour.title} (${id}): ${count(stops.length, "Stop")}.${short ? ` ${short}` : ""}`,
          ...stops.flatMap((s) => [`${s.n}. ${s.title}: ${s.place}`, ...s.say.trimEnd().split("\n").map((line) => `   ${line}`)]),
        ].join("\n"),
      );
    },
  );
}
