import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { search } from "../../src/core/search.ts";
import { GLYPH_ICON, Icon } from "./Icon.tsx";
import { Close } from "./Rail.tsx";
import { GLYPHS, type Workspace } from "./workspace.ts";

const LIMIT = 30;

export interface FindProps {
  workspace: Workspace;
  /** Says what a pick does, such as "Pick the node to connect Web to". */
  prompt?: string;
  onPick: (id: string) => void;
  onClose: () => void;
}

/**
 * Find (`/`): the core engine's `search` over name, id, Team, technology and
 * URL, the same function MCP's `search_elements` runs. Arrow keys move the active
 * result and Enter picks it; Escape, the close button or a click outside closes.
 */
export function Find({ workspace, prompt, onPick, onClose }: FindProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // The active result is tinted only once the arrow keys move it, so a mouse user sees no change.
  const [keyed, setKeyed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => (query.trim() ? search(workspace.bundle, query, { fields: ["team", "technology"] }).slice(0, LIMIT) : []), [workspace, query]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className="arc-scrim" onClick={onClose} />
      <section className="arc-flyout arc-find" role="dialog" aria-label="Find">
        <header className="arc-flyout-head">
          <h2>Find</h2>
          {prompt && <p className="arc-muted">{prompt}</p>}
          <Close onClose={onClose} />
        </header>
        <input
          ref={input}
          type="search"
          className="arc-find-input"
          placeholder="Name, id, Team, technology or URL"
          aria-label="Find"
          aria-controls="arc-find-results"
          value={query}
          aria-activedescendant={results[active] ? `arc-find-opt-${active}` : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[active]) onPick(results[active].element.id);
            else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setKeyed(true);
              setActive((i) => Math.max(0, Math.min(results.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
            }
          }}
        />
        <ul className="arc-results" id="arc-find-results" role="listbox" aria-label="Results" data-keyed={keyed || undefined}>
          {results.map(({ element, deployment }, i) => {
            const team = workspace.teams.get(element.owner);
            return (
              <li key={element.id} id={`arc-find-opt-${i}`} role="option" aria-selected={i === active} tabIndex={-1} onClick={() => onPick(element.id)} onKeyDown={(e) => e.key === "Enter" && onPick(element.id)}>
                <span className="arc-result-name">
                  <Icon name={GLYPH_ICON[GLYPHS[element.kind]]!} className="arc-row-icon" />
                  {element.name}
                </span>
                <code className="arc-muted">{element.id}</code>
                {team && (
                  <span className="arc-row-team" style={{ "--team": team.color } as CSSProperties}>
                    {team.code}
                  </span>
                )}
                {deployment && (
                  <span className="arc-result-url">
                    {workspace.name(deployment.environment)} · {deployment.url}
                  </span>
                )}
              </li>
            );
          })}
          {!query.trim() && <li className="arc-empty">Start typing to see matching elements.</li>}
          {query.trim() && results.length === 0 && <li className="arc-empty">No matches</li>}
        </ul>
      </section>
    </>
  );
}
