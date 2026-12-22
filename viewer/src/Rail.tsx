import { Fragment, useEffect, useMemo, useState, type CSSProperties } from "react";
import { shortText } from "../../src/core/short-text.ts";
import { parseViewId } from "../../src/core/views/index.ts";
import { isEnvironmentLevel } from "../../src/schema/workspace.ts";
import { ReturnFocus } from "./dismiss.ts";
import { GLYPH_ICON, Icon, type IconName } from "./Icon.tsx";
import { FlyoutResizer } from "./panel-width.tsx";
import { toggleAssistant, useAssistant } from "./assistant.ts";
import { setPreferences, usePreferences } from "./preferences.ts";
import { focusOf, type TreeRow, type Workspace } from "./workspace.ts";
import { Steady } from "./steady.tsx";

type Panel = "Model" | "Views" | "Teams" | "Agent" | "Prefs";

const ICONS: Record<Panel, IconName> = { Model: "model", Teams: "teams", Views: "views", Agent: "agent", Prefs: "prefs" };
const LABELS: Record<Panel, string> = { Model: "Model", Teams: "Teams", Views: "Views", Agent: "Connect an agent", Prefs: "Preferences" };

const THEMES = { system: "System", light: "Light", dark: "Dark" } as const;

const GUIDE_URL = "https://archidocs.dev/docs/guides/agents/connect-mcp/";
type Grouping = "kind" | "team";

export interface RailProps {
  workspace: Workspace;
  view: string;
  selected: string | null;
  /** Where the logo leads: the C1 Landscape, keeping the Revision and any Compare being looked at. */
  home: string;
  /** The Hosted MCP Endpoint `site.json` names: a site-relative path or an https URL; none when the site has none. */
  mcp?: string | undefined;
  onPickElement: (id: string) => void;
  onPickView: (id: string) => void;
  onPickTeam: (id: string) => void;
  /** Starts a Tour, by its qualified id, at its first Stop. */
  onPickTour: (id: string) => void;
  /** Whether Find is open; only one of Find, Model, Views and Teams is open at a time. */
  finding: boolean;
  onFind: () => void;
  /** Called when Model, Views or Teams opens, so Find closes. */
  onOpenPanel: () => void;
}

/** The rail: Find, then Model, Views and Teams open as a flyout over the canvas, and close on a pick or Escape; Prefs sits at the foot. */
export function Rail({ workspace, view, selected, home, mcp, onPickElement, onPickView, onPickTeam, onPickTour, finding, onFind, onOpenPanel }: RailProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const { shortcuts } = usePreferences();
  const assistant = useAssistant();
  const [grouping, setGrouping] = useState<Record<"Model" | "Views", Grouping>>({ Model: "kind", Views: "kind" });

  // Find opened (from its button or the / key) closes any flyout.
  const [wasFinding, setWasFinding] = useState(finding);
  if (finding !== wasFinding) {
    setWasFinding(finding);
    if (finding) setPanel(null);
  }

  useEffect(() => {
    if (!panel) return;
    // In the capture phase, so the Flyout closes before App's Escape handler, which then skips it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setPanel(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panel]);

  const rows = useMemo(() => {
    if (panel === "Model") return grouping.Model === "kind" ? workspace.modelByKind() : workspace.modelByTeam();
    if (panel === "Views") return grouping.Views === "kind" ? workspace.viewsByKind() : workspace.viewsByTeam();
    return [];
  }, [panel, grouping, workspace]);

  const current = (row: TreeRow) => (panel === "Views" ? row.view === view : row.element !== undefined && row.element === (selected ?? focusOf(view)));

  const flyout = (open: Panel) => {
    switch (open) {
      case "Teams":
        return (
          <section className="arc-flyout" role="dialog" aria-label="Teams">
            <header className="arc-flyout-head">
              <h2>Teams</h2>
              <Close onClose={() => setPanel(null)} />
            </header>
            <ul className="arc-team-list">
              {[...workspace.bundle.teams]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((team) => {
                  const style = workspace.teams.get(team.id);
                  return (
                    <li key={team.id}>
                      <button
                        type="button"
                        className="arc-row-label"
                        title={team.name}
                        onClick={() => {
                          setPanel(null);
                          onPickTeam(team.id);
                        }}
                      >
                        <span className="arc-row-team" style={{ "--team": style?.color } as CSSProperties}>
                          {style?.code}
                        </span>{" "}
                        <span className="arc-row-text">{team.name}</span>
                      </button>
                    </li>
                  );
                })}
            </ul>
          </section>
        );
      case "Agent":
        return <ConnectAnAgent mcp={mcp} onClose={() => setPanel(null)} />;
      case "Prefs":
        return <PreferencesFlyout onClose={() => setPanel(null)} />;
      case "Model":
      case "Views":
        return (
          <section className="arc-flyout" role="dialog" aria-label={open}>
            <FlyoutResizer />
            <header className="arc-flyout-head">
              <h2>{open}</h2>
              <Close onClose={() => setPanel(null)} />
            </header>
            <div className="arc-flyout-by">
              <div className="arc-segmented" role="radiogroup" aria-label="Group">
                {(["kind", "team"] as const).map((g) => (
                  <label key={g}>
                    <input type="radio" name={`group-${open}`} checked={grouping[open] === g} onChange={() => setGrouping({ ...grouping, [open]: g })} />
                    <span>{g === "kind" ? "By kind" : "By Team"}</span>
                  </label>
                ))}
              </div>
            </div>
            {open === "Views" && workspace.bundle.tours.length > 0 && (
              <section className="arc-tour-list" aria-labelledby="arc-tours">
                <h3 id="arc-tours">Tours</h3>
                <ul>
                  {workspace.bundle.tours.map((tour) => {
                    const say = shortText(tour);
                    return (
                      <li key={tour.id}>
                        <button
                          type="button"
                          className="arc-tour-pick"
                          aria-describedby={say ? `arc-tour-say-${tour.id}` : undefined}
                          onClick={() => {
                            setPanel(null);
                            onPickTour(tour.id);
                          }}
                        >
                          <span className="arc-tour-pick-name">{tour.title}</span>
                          <span className="arc-count">
                            {tour.stops.length} {tour.stops.length === 1 ? "stop" : "stops"}
                          </span>
                          {say && (
                            <span id={`arc-tour-say-${tour.id}`} className="arc-tour-pick-say" aria-hidden="true">
                              {say}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <Tree
              key={`${open}:${grouping[open]}`}
              label={open}
              rows={rows}
              isCurrent={current}
              onPick={(row) => {
                setPanel(null);
                if (row.view !== undefined) onPickView(row.view);
                else if (row.element !== undefined) onPickElement(row.element);
              }}
            />
          </section>
        );
    }
  };

  return (
    <>
      <nav className="arc-rail" aria-label="Rail">
        {/* The Archidocs mark, "Doorway tile": the tile takes the rail's ink, so it follows light and dark mode. */}
        {/* It goes home: the C1 Landscape with nothing selected, opened or filtered, as an ordinary link. */}
        <a className="arc-logo-link" href={home} aria-label="Archidocs home" title="Archidocs home">
          <svg className="arc-logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <path className="arc-logo-tile" d="M17 4H47A13 13 0 0 1 60 17V47A13 13 0 0 1 47 60H42V38A10 10 0 0 0 22 38V60H17A13 13 0 0 1 4 47V17A13 13 0 0 1 17 4Z" />
            <path className="arc-logo-key" d="M26.5 12.5H37.5L35.5 21H28.5Z" />
          </svg>
        </a>
        <button type="button" className="arc-rail-button" title={shortcuts ? "Find ( / )" : "Find"} aria-label="Find" aria-keyshortcuts={shortcuts ? "/" : undefined} aria-pressed={finding} onClick={() => (setPanel(null), onFind())}>
          <Icon name="find" />
          <span className="arc-rail-label" aria-hidden="true">
            Find
          </span>
        </button>
        {assistant.probe && (
          <button
            type="button"
            className="arc-rail-button"
            data-assistant-toggle
            title={shortcuts ? "Assistant ( A )" : "Assistant"}
            aria-label="Assistant"
            aria-keyshortcuts={shortcuts ? "A" : undefined}
            aria-pressed={assistant.open}
            onClick={toggleAssistant}
          >
            <Icon name="assistant" />
            <span className="arc-rail-label" aria-hidden="true">
              Ask
            </span>
          </button>
        )}
        {(["Model", "Teams", "Views", "Agent", "Prefs"] as const).map((name) => (
          <button
            key={name}
            type="button"
            className={name === "Prefs" ? "arc-rail-button arc-rail-foot" : "arc-rail-button"}
            title={LABELS[name]}
            aria-label={LABELS[name]}
            aria-expanded={panel === name}
            onClick={() => {
              if (panel !== name) onOpenPanel();
              setPanel(panel === name ? null : name);
            }}
          >
            <Icon name={ICONS[name]} />
            <span className="arc-rail-label" aria-hidden="true">
              {name}
            </span>
          </button>
        ))}
      </nav>
      {panel && (
        <ReturnFocus key={panel}>
          <div className="arc-scrim" onClick={() => setPanel(null)} />
          {flyout(panel)}
        </ReturnFocus>
      )}
    </>
  );
}

/** The "Connect an agent" flyout: the command to run the MCP server, and the Hosted MCP Endpoint when the site has one. */
function ConnectAnAgent({ mcp, onClose }: { mcp: string | undefined; onClose: () => void }) {
  const site = new URL("./", window.location.href).href;
  const endpoint = mcp !== undefined && URL.canParse(mcp, site) ? new URL(mcp, site).href : undefined;
  return (
    <section className="arc-flyout" role="dialog" aria-label="Connect an agent">
      <header className="arc-flyout-head">
        <h2>Connect an agent</h2>
        <Close onClose={onClose} />
      </header>
      <div className="arc-agent">
        {window.__archidocsDev ? (
          <>
            <p>Run this in the repo, so your agent reads and edits this Workspace.</p>
            <Copyable label="command" text="npx archidocs mcp" />
          </>
        ) : (
          <>
            <p>Run this to query this site from your agent.</p>
            <Copyable label="command" text={`npx archidocs mcp --bundle ${site}`} />
            {endpoint !== undefined && (
              <>
                <p>Or point an agent that speaks MCP over HTTP at this site's endpoint.</p>
                <Copyable label="endpoint" text={endpoint} />
              </>
            )}
          </>
        )}
        <p>
          <a href={GUIDE_URL} target="_blank" rel="noreferrer">
            How to connect an agent
          </a>
        </p>
      </div>
    </section>
  );
}

function Copyable({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="arc-url">
      <code>{text}</code>
      <button type="button" className="arc-copy" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
        <Steady text={copied ? "Copied" : "Copy"} forms={["Copy", "Copied"]} />
      </button>
    </div>
  );
}

const singleKeyHint = (assistant: boolean) =>
  `Lets /, J and K work anywhere on the page, and F, I, N, R and D while presenting.${assistant ? " A opens and closes the Assistant." : ""} Turn off if they fire by accident, for example with speech input.`;

/** The keys the Single-key shortcuts switch turns off (WCAG 2.2 SC 2.1.4); the others always work. */
const SINGLE_KEYS = new Set(["/", "J", "K", "F", "I", "N", "R", "D", "A"]);

/** Every key the viewer answers to, for the Preferences list; keep in step with the handlers in App, Canvas, DynamicScreen, PresentTour, PointingTools, Find and panel-width. */
const SHORTCUTS = [
  {
    where: "Anywhere",
    rows: [
      { keys: ["/"], what: "Open Find" },
      { keys: ["A"], what: "Open or close the Assistant", assistant: true },
      { keys: ["Esc"], what: "Close a flyout, menu or Find; cancel Connect to…; else go back one level in the Panel; else clear the Lens" },
    ],
  },
  {
    where: "In Find",
    rows: [
      { keys: ["↑", "↓"], what: "Move through results" },
      { keys: ["Enter"], what: "Open the result" },
    ],
  },
  {
    where: "On a box or an edge",
    rows: [
      { keys: ["Enter", "Space"], what: "Select it" },
      { keys: ["Shift+Enter", "Shift+Space"], what: "Pick the box for export, or drop it" },
    ],
  },
  {
    where: "On a Dynamic View",
    rows: [
      { keys: ["Space"], what: "Play or pause" },
      { keys: ["J", "↓"], what: "Next Step" },
      { keys: ["K", "↑"], what: "Previous Step" },
      { keys: ["Esc"], what: "Clear the Step" },
    ],
  },
  {
    where: "In a Tour's card",
    rows: [
      { keys: ["←", "→"], what: "Previous or next Stop" },
    ],
  },
  {
    where: "On a panel's edge",
    rows: [
      { keys: ["←", "→"], what: "Resize the panel" },
      { keys: ["Home", "End"], what: "Narrowest or widest" },
    ],
  },
  {
    where: "While presenting",
    rows: [
      { keys: ["F"], what: "Switch between fullscreen and the window" },
      { keys: ["I"], what: "Open or close Details" },
      { keys: ["R"], what: "Hold to show a ring around the pointer" },
      { keys: ["D"], what: "Hold to draw; the line fades after about 3 seconds" },
      { keys: ["→", "Page Down"], what: "Next Stop, or Step on a Dynamic View with no Tour" },
      { keys: ["←", "Page Up"], what: "Previous Stop, or Step" },
      { keys: ["N"], what: "Show or hide the Stop's note" },
    ],
  },
];

/** The reader's Preferences: they change only how the viewer looks and responds, never what a Place shows (ADR 0013). */
function PreferencesFlyout({ onClose }: { onClose: () => void }) {
  const { theme, shortcuts } = usePreferences();
  const assistant = useAssistant().probe !== undefined;
  const hint = singleKeyHint(assistant);
  return (
    <section className="arc-flyout" role="dialog" aria-label="Preferences">
      <header className="arc-flyout-head">
        <h2>Preferences</h2>
        <Close onClose={onClose} />
      </header>
      <div className="arc-prefs">
        <div className="arc-segmented" role="radiogroup" aria-label="Theme">
          {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((t) => (
            <label key={t}>
              <input type="radio" name="theme" checked={theme === t} onChange={() => setPreferences({ theme: t })} />
              <span>{THEMES[t]}</span>
            </label>
          ))}
        </div>
        <label className="arc-check" title={hint}>
          <input type="checkbox" role="switch" title={hint} checked={shortcuts} onChange={(e) => setPreferences({ shortcuts: e.target.checked })} />
          Single-key shortcuts
        </label>
        <section className="arc-shortcuts" aria-labelledby="arc-shortcuts">
          <h3 id="arc-shortcuts">Keyboard shortcuts</h3>
          {SHORTCUTS.map(({ where, rows }) => (
            <Fragment key={where}>
              <h4 className="arc-shortcuts-where">{where}</h4>
              <dl aria-label={where}>
              {rows.filter((row) => assistant || !("assistant" in row)).map(({ keys, what }) => {
                const shown = keys.filter((k) => shortcuts || !SINGLE_KEYS.has(k));
                return (
                  <div key={what}>
                    <dt>{shown.length ? shown.map((k) => <kbd key={k}>{k}</kbd>) : <span className="arc-muted">Off</span>}</dt>
                    <dd>{what}</dd>
                  </div>
                );
              })}
              </dl>
            </Fragment>
          ))}
        </section>
      </div>
    </section>
  );
}

/** A flyout's close button, at the end of its head. */
export function Close({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className="arc-flyout-close" aria-label="Close" onClick={onClose}>
      <Icon name="close" />
    </button>
  );
}

/** A collapsible tree; the current row's branch starts open. */
function Tree({ label, rows, isCurrent, onPick }: { label: string; rows: TreeRow[]; isCurrent: (row: TreeRow) => boolean; onPick: (row: TreeRow) => void }) {
  const [openKeys, setOpenKeys] = useState(() => new Set(pathToCurrent(rows, isCurrent)));
  const toggle = (key: string) =>
    setOpenKeys((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const item = (row: TreeRow, level: number) => {
    const expanded = row.children.length > 0 ? openKeys.has(row.key) : undefined;
    const pickable = row.view !== undefined || row.element !== undefined;
    return (
      <li key={row.key} role="treeitem" aria-level={level} aria-expanded={expanded} aria-label={row.label} aria-selected={isCurrent(row)}>
        <div className={isCurrent(row) ? "arc-row arc-current" : "arc-row"} style={{ paddingLeft: 8 + (level - 1) * 14 }}>
          {row.children.length > 0 ? (
            <button type="button" className={expanded ? "arc-disclosure arc-open" : "arc-disclosure"} aria-label={`${expanded ? "Collapse" : "Expand"} ${row.label}`} onClick={() => toggle(row.key)} />
          ) : (
            <span className="arc-disclosure-space" />
          )}
          {viewTag(row) && <span className={`arc-vtag arc-vtag-${viewTag(row)!.toLowerCase()}`}>{viewTag(row)}</span>}
          <button
            type="button"
            className={pickable ? "arc-row-label" : "arc-row-label arc-group"}
            aria-current={isCurrent(row) ? "page" : undefined}
            title={row.label}
            onClick={() => (pickable ? onPick(row) : toggle(row.key))}
          >
            {row.view === undefined && row.glyph && GLYPH_ICON[row.glyph] && <Icon name={GLYPH_ICON[row.glyph]!} className="arc-row-icon" />}
            <span className="arc-row-text">{row.label}</span>
          </button>
          {row.children.length > 0 && <span className="arc-count">{row.children.length}</span>}
          {row.team && (
            <span className="arc-row-team" style={{ "--team": row.team.color } as CSSProperties}>
              {row.team.code}
            </span>
          )}
        </div>
        {expanded && <ul role="group">{row.children.map((c) => item(c, level + 1))}</ul>}
      </li>
    );
  };

  return (
    <ul className="arc-tree" role="tree" aria-label={label}>
      {rows.map((r) => item(r, 1))}
    </ul>
  );
}

/** A View row's tag, as the scope ladder names it: C1, C2, C3, Env, Saved or Dyn. */
function viewTag(row: TreeRow): string | undefined {
  if (row.view === undefined) return undefined;
  if (row.glyph === "▶") return "Dyn";
  if (row.glyph === "◇") return "Saved";
  const ref = parseViewId(row.view);
  if (row.glyph === "⛁" || isEnvironmentLevel(ref?.form)) return "Env";
  if (ref?.form === "landscape" || ref?.form === "focused") return ref.level.toUpperCase();
  return undefined;
}

/** The keys of the rows above the current one, so its branch opens. */
function pathToCurrent(rows: TreeRow[], isCurrent: (row: TreeRow) => boolean, trail: string[] = []): string[] {
  for (const row of rows) {
    if (isCurrent(row)) return trail;
    const found = pathToCurrent(row.children, isCurrent, [...trail, row.key]);
    if (found.length > 0) return found;
  }
  return [];
}
