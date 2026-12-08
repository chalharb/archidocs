import { AdrFrontmatter } from "../../schema/adr.ts";
import { FRONTMATTER_LINE_OFFSET, qualifyAdr } from "../adr.ts";
import type { IssueDraft, Project } from "../model.ts";
import { asList, qualify } from "../refs.ts";
import { checkSchema } from "../schema-check.ts";
import { cmp } from "../sort.ts";
import { adrText, deciding } from "./examples.ts";
import { atAdr, outsideLoaded, qualifiedIds, unknownIn } from "./helpers.ts";
import type { RuleDefinition } from "./types.ts";

export const decisionsRules: RuleDefinition[] = [
  {
    id: "invalid-adr-frontmatter",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "An ADR has no frontmatter, frontmatter that isn't valid YAML, or a field that is unknown, missing (`status`, `date`) or invalid, such as a `status` outside proposed, accepted, rejected, deprecated and superseded.",
    why: "The frontmatter ties an ADR to the Model: `status` says whether the decision stands, and `elements` and `views` say what it affects. If it can't be read, a Proposed decision can't be told from an accepted one, and the ADR can't be shown on the Elements it is about.",
    fix: "Start the file with `---`, `status` and `date` (YYYY-MM-DD), then `---`; use only the MADR fields and the `elements`, `views` and `supersedes` links.",
    related: ["missing-adr-title", "hand-written-superseded", "yaml-syntax"],
    example: {
      failing: deciding({ "0001-use-kafka.md": adrText("status: approved\ndate: 2026-03-01") }),
      passing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01") }),
    },
    check: ({ ws }) =>
      ws.adrs.flatMap((a): IssueDraft[] => {
        if (!a.frontmatter) return [{ file: a.path, line: 1, message: "ADR has no frontmatter: start the file with `---`, then `status` and `date`, then `---`" }];
        const e = a.frontmatter.syntaxError;
        if (e) return [{ file: a.path, line: e.line + FRONTMATTER_LINE_OFFSET, column: e.column, message: e.message }];
        return checkSchema(AdrFrontmatter, a.frontmatter.data, a.frontmatter).map((f) => ({ file: a.path, line: f.line + FRONTMATTER_LINE_OFFSET, column: f.column, message: f.message }));
      }),
  },
  {
    id: "missing-adr-title",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "An ADR's body has no `# ` heading to take its title from.",
    why: "An ADR is listed by its title, in the viewer and in `list_adrs`. The title is the body's first `# ` heading, not a frontmatter field, so an ADR without one has no name to be listed by.",
    fix: "Start the body with a `# ` heading naming the decision.",
    related: ["invalid-adr-frontmatter", "bad-adr-filename"],
    example: {
      failing: deciding({ "0001-use-kafka.md": "---\nstatus: accepted\ndate: 2026-03-01\n---\n\nWe publish domain events on Kafka.\n" }),
      passing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01") }),
    },
    check: ({ ws }) =>
      ws.adrs.flatMap((a) => (a.title || !a.frontmatter ? [] : [{ file: a.path, line: a.bodyLine, message: "ADR has no title: start the body with a `# ` heading" }])),
  },
  {
    id: "bad-adr-filename",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "A file in a Project's `adr/` folder isn't named `NNNN-slug.md` (and isn't `template.md`).",
    why: "An ADR's id is the number in its file name: `shop/adr/0003-use-kafka.md` is `shop:0003`. A file without the four-digit number has no id, so no `supersedes` can name it.",
    fix: "Rename it to the next free four-digit number and a lowercase slug, such as `0002-use-kafka.md`.",
    related: ["duplicate-adr-number"],
    example: {
      failing: deciding({ "use-kafka.md": adrText("status: accepted\ndate: 2026-03-01") }),
      passing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01") }),
    },
    check: ({ ws }) => {
      const next = new Map<Project, number>();
      for (const a of ws.adrs) if (a.number !== undefined) next.set(a.project, Math.max(next.get(a.project) ?? 0, Number(a.number)));
      return ws.adrs.flatMap((a) => {
        if (a.number !== undefined) return [];
        const slug = a.filename.replace(/\.md$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "decision";
        const number = String((next.get(a.project) ?? 0) + 1).padStart(4, "0");
        return [{ file: a.path, line: 1, message: `ADR file "${a.filename}" must be named NNNN-slug.md, such as ${number}-${slug}.md` }];
      });
    },
  },
  {
    id: "duplicate-adr-number",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "Two ADRs in a Project share a number, as when two pull requests each take the next free one.",
    why: "An ADR's number is its id in the Project, so two files numbered `0001` would both be `shop:0001`, and a `supersedes` naming it could mean either. It happens when two pull requests each take the next free number.",
    fix: "Renumber the later ADR to the next free number, and update any `supersedes` that meant it.",
    related: ["bad-adr-filename"],
    example: {
      failing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01"), "0001-use-redis.md": adrText("status: proposed\ndate: 2026-03-02", "Use Redis for carts") }),
      passing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01"), "0002-use-redis.md": adrText("status: proposed\ndate: 2026-03-02", "Use Redis for carts") }),
    },
    check: ({ ws, adrOwners }) => {
      const first = adrOwners();
      return ws.adrs.flatMap((a) => {
        const earlier = a.number === undefined || a.project.id === undefined ? undefined : first.get(`${a.project.id}:${a.number}`);
        return earlier && earlier !== a ? [{ file: a.path, line: 1, message: `ADR number ${a.number!} is already used in Project "${a.project.id!}" by ${earlier.path}` }] : [];
      });
    },
  },
  {
    id: "unknown-adr-link",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "An ADR's `elements` names no Element or Deployment Target, its `views` no Saved View, or its `supersedes` no ADR.",
    why: "An ADR's links are how a reader gets from an Element to the decisions behind it. A link that names nothing attaches the decision to nothing, and a `supersedes` that names no ADR leaves the old decision looking current.",
    fix: "Use an id declared in the ADR's Project, or `project:id` (`project:NNNN` for an ADR) for one in another Project.",
    related: ["unknown-element"],
    example: {
      failing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nelements: [wbe]") }),
      passing: deciding({ "0001-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nelements: [web]") }),
    },
    check: ({ ws }) => {
      const projects = new Set(ws.projects.filter((p) => p.id !== undefined && !p.duplicateOf).map((p) => p.id!));
      const linkable = [...ws.elements, ...ws.targets];
      const adrIds = ws.adrs.flatMap((a) => (a.number === undefined ? [] : [{ id: a.number, project: a.project }]));
      const kinds = [
        { field: "elements", what: "Element or Deployment Target", decls: linkable, qualifyRef: qualify },
        { field: "views", what: "Saved View", decls: ws.views, qualifyRef: qualify },
        { field: "supersedes", what: "ADR", decls: adrIds, qualifyRef: qualifyAdr },
      ] as const;
      return ws.adrs.flatMap((a) =>
        kinds.flatMap(({ field, what, decls, qualifyRef }) => {
          const known = qualifiedIds(decls);
          const reported = new Set<string>();
          return asList(a.data[field]).flatMap((ref, i) => {
            const id = qualifyRef(ref, a.project);
            if (id === undefined || known.has(id) || reported.has(id) || outsideLoaded(ws, id)) return [];
            reported.add(id);
            const project = id.slice(0, id.indexOf(":"));
            return [atAdr(a, [field, i], projects.has(project) ? unknownIn(what, id, decls) : `Unknown Project "${project}"`)];
          });
        }),
      );
    },
  },
  {
    id: "hand-written-superseded",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "An ADR's `status` is written as `superseded`; that status is derived once an accepted ADR lists it in `supersedes`.",
    why: "An ADR is superseded once an accepted ADR lists it in `supersedes`; Archidocs derives it. Written by hand, the status could disagree with those lists, so deriving it keeps the record of what replaced what in one place.",
    fix: "Give the old ADR back the status it had (usually accepted), and declare `supersedes` on the new ADR instead.",
    related: ["supersedes-unaccepted", "superseded-twice"],
    example: {
      failing: deciding({ "0001-use-rabbitmq.md": adrText("status: superseded\ndate: 2025-01-10", "Use RabbitMQ"), "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01") }),
      passing: deciding({ "0001-use-rabbitmq.md": adrText("status: accepted\ndate: 2025-01-10", "Use RabbitMQ"), "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nsupersedes: [\"0001\"]") }),
    },
    check: ({ ws }) =>
      ws.adrs.flatMap((a) =>
        a.data.status === "superseded" ? [atAdr(a, ["status"], "`superseded` is derived, never written: give this ADR the status it had, and list it in the new ADR's `supersedes`")] : [],
      ),
  },
  {
    id: "supersedes-cycle",
    severity: "error",
    area: "decisions",
    since: "1.0.0",
    summary: "ADRs supersede each other in a cycle, directly or through others. Reported once, at the cycle's last file.",
    why: "`supersedes` runs from a newer decision to the older one it replaces. In a cycle every ADR is replaced by another, so none of them is the decision that stands.",
    fix: "Remove the `supersedes` entry that points back to a newer ADR.",
    related: ["superseded-twice", "supersedes-unaccepted"],
    example: {
      failing: deciding({ "0001-use-rabbitmq.md": adrText("status: accepted\ndate: 2025-01-10\nsupersedes: [\"0002\"]", "Use RabbitMQ"), "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nsupersedes: [\"0001\"]") }),
      passing: deciding({ "0001-use-rabbitmq.md": adrText("status: accepted\ndate: 2025-01-10", "Use RabbitMQ"), "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nsupersedes: [\"0001\"]") }),
    },
    check: ({ supersedesEntries }) => {
      const entries = supersedesEntries();
      const next = new Map<string, string[]>();
      for (const e of entries) {
        if (!e.target) continue;
        const list = next.get(e.id) ?? [];
        list.push(e.to);
        next.set(e.id, list);
      }
      const reach = (from: string) => {
        const seen = new Set<string>();
        const todo = [...(next.get(from) ?? [])];
        while (todo.length) {
          const id = todo.pop()!;
          if (!seen.has(id)) todo.push(...(seen.add(id), next.get(id) ?? []));
        }
        return seen;
      };
      const reachable = new Map([...next.keys()].map((id) => [id, reach(id)]));
      const done = new Set<string>();
      return [...reachable].flatMap(([id, seen]): IssueDraft[] => {
        if (!seen.has(id) || done.has(id)) return [];
        const cycle = [...seen].filter((other) => reachable.get(other)?.has(id)).sort();
        cycle.forEach((c) => done.add(c));
        const last = entries
          .filter((e) => cycle.includes(e.id) && cycle.includes(e.to))
          .sort((a, b) => cmp(b.adr.path, a.adr.path) || a.index - b.index)[0]!;
        return [atAdr(last.adr, ["supersedes", last.index], `ADRs supersede each other in a cycle: ${cycle.join(", ")}`)];
      });
    },
  },
  {
    id: "superseded-twice",
    severity: "warning",
    area: "decisions",
    since: "1.0.0",
    summary: "An ADR is superseded by more than one accepted ADR. Reported at the last of them.",
    why: "A superseded ADR should lead a reader to the one decision that replaced it. When two accepted ADRs both supersede it, the reader can't tell which of them stands now.",
    fix: "Keep `supersedes` on the one ADR that replaces it; have the later one supersede that ADR instead, if it replaces it in turn.",
    related: ["supersedes-cycle", "supersedes-unaccepted"],
    example: {
      failing: deciding({
        "0001-use-rabbitmq.md": adrText("status: accepted\ndate: 2025-01-10", "Use RabbitMQ"),
        "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nsupersedes: [\"0001\"]"),
        "0003-use-nats.md": adrText("status: accepted\ndate: 2026-04-01\nsupersedes: [\"0001\"]", "Use NATS for events"),
      }),
      passing: deciding({
        "0001-use-rabbitmq.md": adrText("status: accepted\ndate: 2025-01-10", "Use RabbitMQ"),
        "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nsupersedes: [\"0001\"]"),
        "0003-use-nats.md": adrText("status: accepted\ndate: 2026-04-01\nsupersedes: [\"0002\"]", "Use NATS for events"),
      }),
    },
    check: ({ bundle, supersedesEntries }) => {
      const entries = supersedesEntries();
      return bundle.adrs
        .filter((a) => a.supersededBy.length > 1)
        .flatMap((a) => {
          const last = entries.filter((e) => e.to === a.id && a.supersededBy.includes(e.id)).sort((x, y) => cmp(y.adr.path, x.adr.path))[0];
          return last ? [atAdr(last.adr, ["supersedes", last.index], `${a.id} is superseded by more than one accepted ADR: ${a.supersededBy.join(", ")}`)] : [];
        });
    },
  },
  {
    id: "supersedes-unaccepted",
    severity: "warning",
    area: "decisions",
    since: "1.0.0",
    summary: "An ADR supersedes one that isn't accepted or deprecated, such as a proposed or rejected ADR.",
    why: "To supersede a decision is to replace one that was in force. A proposed or rejected ADR never was, yet listing it in `supersedes` shows it as superseded, as if it had once been the architecture.",
    fix: "Remove the entry from `supersedes`, or point it at the accepted ADR this one replaces.",
    related: ["hand-written-superseded", "superseded-twice"],
    example: {
      failing: deciding({ "0001-use-rabbitmq.md": adrText("status: rejected\ndate: 2025-01-10", "Use RabbitMQ"), "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01\nsupersedes: [\"0001\"]") }),
      passing: deciding({ "0001-use-rabbitmq.md": adrText("status: rejected\ndate: 2025-01-10", "Use RabbitMQ"), "0002-use-kafka.md": adrText("status: accepted\ndate: 2026-03-01") }),
    },
    check: ({ supersedesEntries }) =>
      supersedesEntries().flatMap(({ adr, index, to, target }) => {
        const status = target?.data.status;
        if (typeof status !== "string" || ["accepted", "deprecated", "superseded"].includes(status)) return [];
        return [atAdr(adr, ["supersedes", index], `Supersedes ${to}, which is ${status}; only an accepted or deprecated ADR is superseded`)];
      }),
  },
];
