import type { CSSProperties } from "react";
import { drawnEnds, type ResolvedStep, type ResolvedView, type ViewEdge } from "../../src/core/views/index.ts";
import { Markdown } from "./markdown.tsx";
import { keepSpace } from "./PresentControls.tsx";
import { useNoteFocus } from "./PresentNote.tsx";
import type { PresentTour } from "./PresentTour.ts";
import type { Workspace } from "./workspace.ts";

/** What the caption says about the selection: the Element, edge or Step the Panel would describe. */
export interface CaptionModel {
  name: string;
  kind: string;
  technology?: string;
  owner?: { code: string | undefined; name: string; color: string | undefined };
  /** A Step's or edge's two ends, "A → B". */
  ends?: string;
  /** Compare's mark, when the thing changed. */
  change?: string;
  description?: string;
  /** What an edge carries, one a line. */
  carries?: string[];
  calls?: string[];
  usedBy?: string[];
}

const KIND = { call: "Call", return: "Return", event: "Event" } as const;
const CHANGE = { added: "Added in this comparison", removed: "Removed in this comparison", changed: "Changed in this comparison" } as const;
/** The most names a "Calls" or "Used by" line lists before it says how many more. */
const NAMES = 4;
/** The most lines an edge's caption lists of what it carries before it says how many more. */
const CARRIES = 3;

const firstParagraph = (s: string | null | undefined) => s?.split(/\n\s*\n/)[0]?.trim() || undefined;
const unique = (xs: string[]) => [...new Set(xs)];

interface Source {
  workspace: Workspace;
  /** The Structural View on screen, whose drawn edges name what an Element calls and is used by. */
  view: ResolvedView | undefined;
  /** Where the selection comes from: the selected node, then its Element, edge and Step. */
  selected: string | null;
  element: string | undefined;
  edge: ViewEdge | undefined;
  step: ResolvedStep | undefined;
  nodeName: (id: string) => string;
  /** How many Steps the Dynamic View on screen has, for "Step 2 of 9". */
  steps?: number;
}

/** The names at the far end of the edges `self` is one end of, by the ends they are drawn between. */
function connections(edges: Pick<ViewEdge, "from" | "to" | "drawn">[], self: string, nameOf: (id: string) => string) {
  const [calls, usedBy] = [[] as string[], [] as string[]];
  for (const e of edges) {
    const { from, to } = drawnEnds(e);
    if (from === self && to !== self) calls.push(nameOf(to));
    if (to === self && from !== self) usedBy.push(nameOf(from));
  }
  return { calls: unique(calls), usedBy: unique(usedBy) };
}

/** The deepest of the Place's Element, edge or Step, as the caption shows it; undefined when there is none. */
export function captionFor({ workspace, view, selected, element, edge, step, nodeName, steps }: Source): CaptionModel | undefined {
  if (element !== undefined && selected !== null) {
    const target = workspace.targets.get(element);
    if (target) return { name: target.name, kind: "Deployment Target", description: firstParagraph(target.description) };
    const el = workspace.byId.get(element);
    if (el) {
      const node = view?.nodes.find((n) => n.id === selected);
      // The drawn edges include those made by the parts inside the Element; a Dynamic View draws none, so its Elements list the declared ones.
      const { calls, usedBy } = view ? connections(view.edges, selected, nodeName) : connections(workspace.bundle.relationships, el.id, nodeName);
      const kind = el.kind[0]!.toUpperCase() + el.kind.slice(1);
      const team = el.owner ? workspace.teams.get(el.owner) : undefined;
      return {
        name: el.name,
        kind: (el.kind === "system" || el.kind === "service") && (el.external || node?.external) ? `External ${el.kind}` : kind,
        technology: "technology" in el ? (el.technology ?? undefined) : undefined,
        owner: el.owner ? { code: team?.code, name: workspace.name(el.owner), color: team?.color } : undefined,
        change: node?.change && node.change !== "unchanged" ? CHANGE[node.change] : undefined,
        description: firstParagraph(el.description),
        calls,
        usedBy,
      };
    }
  }
  if (edge) {
    const { from, to } = drawnEnds(edge);
    // Each line is its own React key, so a repeated one would outlive its edge.
    const carries = unique(edge.relationships.map((r) => [r.description, r.technology && `[${r.technology}]`].filter(Boolean).join(" ")).filter(Boolean));
    return {
      name: `${nodeName(from)} → ${nodeName(to)}`,
      kind: edge.relationships.length > 1 ? `Relationship · ${edge.relationships.length} declared` : "Relationship",
      change: edge.change && edge.change !== "unchanged" ? CHANGE[edge.change] : undefined,
      carries,
    };
  }
  if (step) {
    const team = workspace.byId.get(step.from)?.owner;
    const style = team ? workspace.teams.get(team) : undefined;
    return {
      name: steps ? `Step ${step.n} of ${steps}` : `Step ${step.n}`,
      kind: KIND[step.kind],
      owner: team ? { code: style?.code, name: workspace.name(team), color: style?.color } : undefined,
      ends: `${workspace.name(step.from)} → ${workspace.name(step.to)}`,
      description: step.description,
    };
  }
  return undefined;
}

/** "A, B, C and 2 more": the first few names, then how many are left. */
const list = (names: string[] | undefined) => (names?.length ? (names.length > NAMES ? `${names.slice(0, NAMES).join(", ")} and ${names.length - NAMES} more` : names.join(", ")) : undefined);

interface CaptionProps {
  model: CaptionModel | undefined;
  /** The Stop a Tour is at, with its note; both show beside whatever is selected, or alone when nothing is. */
  tour?: PresentTour;
  /** Whether Details has something to open; its button shows only then. */
  canDetails: boolean;
  /** Whether the shortcut I is on, for the button to name it. */
  shortcut: boolean;
  onDetails: () => void;
}

/**
 * The strip along the foot of the diagram, over it: the diagram never moves for it. The live region is always in the page, so a
 * screen reader hears its text when it changes; the strip folds to nothing when there is none.
 */
export function Caption({ model, tour, canDetails, shortcut, onDetails }: CaptionProps) {
  const [calls, usedBy] = [list(model?.calls), list(model?.usedBy)];
  const noteBox = useNoteFocus();
  const stop = tour?.stop;
  const note = tour?.note?.shown ? tour.note.text : undefined;
  return (
    <section className="arc-caption" aria-label="Caption" data-empty={model || stop ? undefined : ""}>
      <div className="arc-caption-body">
        <div role="status" className="arc-caption-text">
          {stop && (
            <p className="arc-caption-stop">
              <span className="arc-visually-hidden">
                Stop {stop.n} of {stop.total}:{" "}
              </span>
              <span className="arc-caption-stopn" aria-hidden="true">
                Stop {stop.n} / {stop.total}
              </span>
              <span className="arc-caption-stoptitle">{stop.title}</span>
            </p>
          )}
          {model && (
            <>
              <h2 className="arc-caption-name">{model.name}</h2>
              <p className="arc-caption-facts">
                <span>{model.kind}</span>
                {model.technology && <span>{model.technology}</span>}
                {model.ends && <span>{model.ends}</span>}
                {model.owner && (
                  <span className="arc-caption-owner">
                    {model.owner.code && (
                      <span className="arc-owner-code" style={{ "--team": model.owner.color } as CSSProperties}>
                        {model.owner.code}
                      </span>
                    )}{" "}
                    {model.owner.name}
                  </span>
                )}
                {model.change && <span className="arc-caption-change">{model.change}</span>}
              </p>
              {model.description && (
                <div className="arc-caption-description arc-markdown">
                  <Markdown source={model.description} shift={2} />
                </div>
              )}
              {model.carries?.slice(0, CARRIES).map((line) => (
                <p key={line} className="arc-caption-line">
                  {line}
                </p>
              ))}
              {model.carries && model.carries.length > CARRIES && <p className="arc-caption-line">and {model.carries.length - CARRIES} more</p>}
              {calls && (
                <p className="arc-caption-line">
                  <b>Calls</b> {calls}
                </p>
              )}
              {usedBy && (
                <p className="arc-caption-line">
                  <b>Used by</b> {usedBy}
                </p>
              )}
            </>
          )}
        </div>
        {note !== undefined && (
          // Focusable so the keyboard scrolls it: ↑ and ↓ do; → ← and the page keys still move the Stop.
          <div ref={noteBox} className="arc-caption-note arc-markdown" role="region" aria-label="Note" tabIndex={0} data-scrolls>
            <Markdown source={note} shift={2} />
          </div>
        )}
      </div>
      {model && canDetails && (
        <button type="button" className="arc-tool arc-caption-details" aria-keyshortcuts={shortcut ? "I" : undefined} onClick={onDetails} onKeyDown={keepSpace}>
          Details
          {shortcut && <kbd aria-hidden="true">I</kbd>}
        </button>
      )}
    </section>
  );
}
