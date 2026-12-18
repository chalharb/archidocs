import { drawnEnds, type ViewEdge } from "../../src/core/views/index.ts";
import type { BundleRelationship } from "../../src/schema/bundle.ts";
import { Markdown } from "./markdown.tsx";
import { Icon } from "./Icon.tsx";
import type { PanelContent, PanelLinks } from "./Panel.tsx";
import type { Workspace } from "./workspace.ts";

export interface RelationshipPanelProps {
  workspace: Workspace;
  edge: ViewEdge;
  /** The name of a box on the canvas, for the edge's two ends. */
  nodeName: (id: string) => string;
  /** Selects one of the edge's end nodes on the canvas. */
  onSelectNode: (id: string) => void;
  links: PanelLinks;
}

const CHANGE_LABEL = { added: "Added in this comparison", removed: "Removed in this comparison", changed: "Changed in this comparison" } as const;

/**
 * The selected edge in the Panel: the Relationships declared beneath it. An edge between
 * collapsed boxes stands for every Relationship between what they hold, so each is listed with its own ends.
 */
export function relationshipContent({ workspace, edge, nodeName, onSelectNode, links: { onFocus } }: RelationshipPanelProps): PanelContent {
  const ends = drawnEnds(edge);
  const [fromName, toName] = [nodeName(ends.from), nodeName(ends.to)];
  const count = edge.relationships.length;
  // A single Relationship drawn between its own two Elements needs no ends of its own: the title already names them.
  const direct = count === 1 && edge.relationships[0]!.from === edge.from && edge.relationships[0]!.to === edge.to;
  return {
    name: `${fromName} to ${toName}`,
    heading: (
      <span className="arc-rel-title">
        <button type="button" className="arc-rel-end" title={`Select ${fromName}`} onClick={() => onSelectNode(ends.from)}>
          {fromName}
        </button>
        <Icon name="arrow" className="arc-rel-arrow" />
        <button type="button" className="arc-rel-end" title={`Select ${toName}`} onClick={() => onSelectNode(ends.to)}>
          {toName}
        </button>
      </span>
    ),
    kind: `Relationship${count === 1 ? "" : ` · ${count} declared`}`,
    // One Relationship's Summary heads the Panel; several keep theirs in the list.
    summary: count === 1 ? edge.relationships[0]!.summary : null,
    body: (
      <div className="arc-panel-body">
        {edge.change && edge.change !== "unchanged" && <p className={`arc-rel-change arc-${edge.change}`}>{CHANGE_LABEL[edge.change]}</p>}
        {!direct && count > 0 && <p className="arc-muted arc-rel-note">This edge stands for every Relationship between what these two boxes hold.</p>}
        {count === 0 && <p className="arc-empty">No Relationships are declared beneath this edge.</p>}
        <ul className="arc-rel-list">
          {edge.relationships.map((r, i) => (
            <li key={r.id ?? `${r.source.file}:${r.source.line}:${i}`}>
              <Relationship workspace={workspace} relationship={r} showEnds={!direct} showSummary={count > 1} onFocus={onFocus} />
            </li>
          ))}
        </ul>
      </div>
    ),
  };
}

function Relationship({ workspace, relationship: r, showEnds, showSummary, onFocus }: { workspace: Workspace; relationship: BundleRelationship; showEnds: boolean; showSummary: boolean; onFocus: (id: string) => void }) {
  const link = (id: string) => (
    <button type="button" className="arc-link" onClick={() => onFocus(id)}>
      {workspace.name(id)}
    </button>
  );
  return (
    <section className="arc-rel" role="region" aria-label={`${workspace.name(r.from)} to ${workspace.name(r.to)}`}>
      {showEnds && (
        <h3 className="arc-rel-ends">
          {link(r.from)}
          <span aria-label="to">→</span>
          {link(r.to)}
        </h3>
      )}
      {showSummary && r.summary && <p className="arc-summary">{r.summary}</p>}
      {r.description ? (
        <section className="arc-markdown arc-description" role="region" aria-label="Description">
          <Markdown source={r.description} shift={3} />
        </section>
      ) : (
        !r.summary && <p className="arc-empty">No description.</p>
      )}
      <dl className="arc-facts">
        {r.technology && <Fact term="Technology">{r.technology}</Fact>}
        <Fact term="Interaction">{INTERACTION_NAME[r.interaction]}</Fact>
        {r.via && <Fact term="Via">{link(r.via)}</Fact>}
        {r.channel && (
          <Fact term="Channel">
            <code>{r.channel}</code>
          </Fact>
        )}
        {r.tags.length > 0 && (
          <Fact term="Tags">
            <span className="arc-rel-tags">
              {r.tags.map((t) => (
                <span key={t} className="arc-rel-tag">
                  {t}
                </span>
              ))}
            </span>
          </Fact>
        )}
        {r.id && (
          <Fact term="Id">
            <code className="arc-panel-id">{r.id}</code>
          </Fact>
        )}
        <Fact term="Declared in">
          <code className="arc-panel-id">
            {r.source.file}:{r.source.line}
          </code>
        </Fact>
      </dl>
    </section>
  );
}

const INTERACTION_NAME: Record<BundleRelationship["interaction"], string> = { sync: "Synchronous", async: "Asynchronous", bidirectional: "Bidirectional" };

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </>
  );
}
