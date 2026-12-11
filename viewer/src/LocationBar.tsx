import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { describeLens } from "../../src/core/views/index.ts";
import { save, type ExportFormat } from "./export.ts";
import { directions, formatPlace, viewPlace, type Direction, type Lens, type Place } from "../../src/place/index.ts";
import { readRecent, type RecentPlace } from "./recent.ts";
import type { Workspace } from "./workspace.ts";
import { Icon } from "./Icon.tsx";
import { useMediaQuery } from "./motion.ts";
import { VIEW_SWITCHES, switchOf, switchTo, type ViewSwitch } from "./navigate.ts";
import { RevisionsMenu } from "./History.tsx";
import { pointLabel, type Timeline } from "./revisions.ts";

export interface LocationBarProps {
  workspace: Workspace;
  place: Place;
  /** The layout direction; a Dynamic View has none, so its plate shows no direction toggle. */
  direction?: Direction;
  onCollapse: (ids: string[]) => void;
  onDirection: (direction: Direction) => void;
  onLens: (lens: Lens | null) => void;
  onPicks: (picks: string[]) => void;
  /** While Comparing, what with what: "v1 → latest". */
  compare: string | undefined;
  timeline: Timeline;
  /** Moves to another `at` or `vs`; null clears it. */
  onTime: (time: Partial<Pick<Place, "at" | "vs">>) => void;
  /** Exports the whole View, or only the picks, as SVG or PNG. */
  onExport: (what: "view" | "picks", format: ExportFormat) => void;
  /** Absent on a Dynamic View, which can't be saved yet (#466). */
  onSaveAsView?: () => void;
  /** The Environment the View on screen is of, and the last one any View was of. */
  environment: string | undefined;
  lastEnvironment: string | undefined;
  /** The canvas mode's own tools, beside the direction toggle: a Dynamic View's Show brokers and Sequence/Graph. */
  modeTools?: ReactNode;
  /** The canvas mode's controls at the front of the state strip, which then shows: a Dynamic View's Step controls. */
  strip?: ReactNode;
}

/** Where am I: breadcrumbs up the scope ladder, chips for open boxes, the Lens and picks, then direction, Recent and Copy link. */
export function LocationBar({ workspace, place, direction, compare, timeline, onCollapse, onDirection, onLens, onPicks, onTime, onExport, onSaveAsView, environment, lastEnvironment, modeTools, strip }: LocationBarProps) {
  const crumbs = workspace.crumbs(place.view);
  const compact = useMediaQuery(COMPACT_TOOLS);
  const name = (id: string) => workspace.byId.get(id)?.name ?? id;
  return (
    <header className="arc-location arc-plate">
      <div className="arc-where">
      <span className="arc-history-buttons">
        <button type="button" className="arc-tool arc-step" aria-label="Back" title="Back" onClick={() => window.history.back()}>
          <Icon name="back" />
        </button>
        <button type="button" className="arc-tool arc-step" aria-label="Forward" title="Forward" onClick={() => window.history.forward()}>
          <Icon name="forward" />
        </button>
      </span>
      <nav aria-label="Breadcrumbs">
        <ol className="arc-crumbs">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <li key={`${i}:${c.label}`} aria-current={last ? "page" : undefined}>
                {last || c.view === undefined ? (
                  <span title={c.label}>{c.label}</span>
                ) : (
                  <a href={formatPlace(viewPlace(c.view, null, place.lens, place))} title={`Up to ${c.label}`}>
                    {c.label}
                  </a>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <DeeperMenu workspace={workspace} place={place} />
      <ViewSwitchMenu workspace={workspace} place={place} environment={environment} lastEnvironment={lastEnvironment} />
      </div>
      <div className="arc-tools">
        <RevisionsMenu timeline={timeline} onAt={(r) => onTime({ at: timeline.isLatest(r) ? null : pointLabel(r) })} onVs={(r) => onTime({ vs: pointLabel(r) })} />
        <RecentMenu />
        {modeTools}
        {direction && <DirectionMenu direction={direction} compact={compact} onDirection={onDirection} />}
        <CopyLink />
        <ExportMenu picks={place.picks.length} onExport={onExport} />
        {onSaveAsView && (
          <button type="button" className="arc-tool arc-primary" onClick={onSaveAsView}>
            Save as View
          </button>
        )}
      </div>
      {(strip || place.open.length > 0 || compare || place.lens || place.picks.length > 0) && (
        <div className="arc-state">
      {strip}
      {place.open.length > 0 && (
        <section className="arc-chips" role="region" aria-label="Open boxes">
          {place.open.map((id) => (
            <button key={id} type="button" className="arc-chip" aria-label={`Close ${name(id)}`} onClick={() => onCollapse([id])}>
              {name(id)}
              <span className="arc-chip-x" aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="arc-chip arc-chip-all" onClick={() => onCollapse(place.open)}>
            Collapse all
          </button>
        </section>
      )}
      {compare && (
        <section className="arc-chips" role="region" aria-label="Compare">
          <span className="arc-chip arc-chip-lens">
            <span className="arc-lens-kind">Compare</span> {compare}
            <button type="button" className="arc-chip-clear" aria-label="Clear compare" onClick={() => onTime({ vs: null })}>
              <span className="arc-chip-x" aria-hidden="true" />
            </button>
          </span>
        </section>
      )}
      {place.lens && <LensChip workspace={workspace} lens={place.lens} onLens={onLens} />}
      {place.picks.length > 0 && (
        <section className="arc-chips" role="region" aria-label="Picks">
          <button type="button" className="arc-chip arc-chip-picks" aria-label={`Clear ${place.picks.length} picked`} onClick={() => onPicks([])}>
            {place.picks.length} picked
            <span className="arc-chip-x" aria-hidden="true" />
          </button>
        </section>
      )}
        </div>
      )}
    </header>
  );
}

/** Each layout direction in words, so the control reads without a legend. */
const DIRECTION_LABEL: Record<Direction, string> = { LR: "Left → right", RL: "Right → left", TB: "Top → bottom", BT: "Bottom → top" };
/** The same, as one arrow, where the plate is short of room. */
const DIRECTION_SHORT: Record<Direction, string> = { LR: "→", RL: "←", TB: "↓", BT: "↑" };
/** Below this width the plate's secondary tools drop their words and keep their pictograms. */
export const COMPACT_TOOLS = "(max-width: 1279px)";

export function useExport(view: string) {
  const [failure, setFailure] = useState<{ view: string; message: string }>();
  if (failure && failure.view !== view) setFailure(undefined);
  const run = useCallback(
    (picture: Promise<Blob>, name: string) => {
      setFailure(undefined);
      picture.then((blob) => save(blob, name)).catch((e: unknown) => setFailure({ view, message: e instanceof Error ? e.message : String(e) }));
    },
    [view],
  );
  const alert = failure && (
    <p className="arc-banner" role="alert">
      Export failed: {failure.message}
    </p>
  );
  return [alert, run] as const;
}

/** Export: the whole View, or the picks once there are any, as SVG or PNG. */
export function ExportMenu({ picks, onExport }: { picks: number; onExport: LocationBarProps["onExport"] }) {
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const items: (readonly [string, "view" | "picks", ExportFormat])[] = [
    ["View as SVG", "view", "svg"],
    ["View as PNG", "view", "png"],
    ...(picks > 0
      ? ([
          ["Picks as SVG", "picks", "svg"],
          ["Picks as PNG", "picks", "png"],
        ] as const)
      : []),
  ];
  return (
    <div className="arc-menu-root" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={open} title="Export" onClick={() => setOpen(!open)}>
        <Icon name="export" />
        <span className="arc-tool-label">Export</span>
      </button>
      {open && (
        <div className="arc-menu" role="menu" aria-label="Export">
          {items.map(([label, what, format]) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onExport(what, format);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The layout direction: the current one on the button, in words or, where the plate is short of room, as an arrow. */
function DirectionMenu({ direction, compact, onDirection }: { direction: Direction; compact: boolean; onDirection: (direction: Direction) => void }) {
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const name = `Layout direction: ${DIRECTION_LABEL[direction]}`;
  return (
    <div className="arc-menu-root" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={name} title={name} onClick={() => setOpen(!open)}>
        {compact ? DIRECTION_SHORT[direction] : DIRECTION_LABEL[direction]}
      </button>
      {open && (
        <div className="arc-menu" role="menu" aria-label="Layout direction">
          {directions.map((d) => (
            <button
              key={d}
              type="button"
              role="menuitemradio"
              aria-checked={d === direction}
              onClick={() => {
                setOpen(false);
                onDirection(d);
              }}
            >
              {DIRECTION_LABEL[d]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The way down: the Views one step deeper than this one, so the scope ladder can be walked from the plate in both directions. */
function DeeperMenu({ workspace, place }: { workspace: Workspace; place: Place }) {
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const deeper = workspace.deeper(place.view);
  if (deeper.length === 0) return null;
  return (
    <div className="arc-menu-root arc-deeper" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={open} title="Go a level deeper" onClick={() => setOpen(!open)}>
        <Icon name="down" />
        <span className="arc-tool-label">Go deeper</span>
      </button>
      {open && (
        <div className="arc-menu arc-menu-start" role="menu" aria-label="Go deeper">
          {deeper.map((d) => (
            <a key={d.view} role="menuitem" href={formatPlace(viewPlace(d.view, null, place.lens, place))} onClick={() => setOpen(false)}>
              {d.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

const SWITCH_LABEL: Record<ViewSwitch, string> = { logical: "Logical", networking: "Networking", infrastructure: "Infrastructure" };

/** Logical / Networking / Infrastructure: the three ways of looking at the architecture, each opening where the switch lands. */
function ViewSwitchMenu({ workspace, place, environment, lastEnvironment }: { workspace: Workspace; place: Place; environment: string | undefined; lastEnvironment: string | undefined }) {
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const current = switchOf(workspace, place.view);
  const name = `View: ${SWITCH_LABEL[current]}`;
  return (
    <div className="arc-menu-root" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={name} title="Switch between Logical, Networking and Infrastructure" onClick={() => setOpen(!open)}>
        {SWITCH_LABEL[current]}
      </button>
      {open && (
        <div className="arc-menu arc-menu-start" role="menu" aria-label="View">
          {VIEW_SWITCHES.map((to) => {
            const target = switchTo(workspace, place, to, environment, lastEnvironment);
            return target && (
              <a key={to} role="menuitemradio" aria-checked={to === current} href={formatPlace(target)} onClick={() => setOpen(false)}>
                {SWITCH_LABEL[to]}
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Closes a menu on Escape or a pointer down outside it; returns the ref for the menu's root. */
function useDismiss(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onEvent = (e: Event) => {
      if (!(e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node))) return;
      // A menu claims Escape, so App's Escape handler skips it.
      if (e instanceof KeyboardEvent) e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onEvent, true);
    window.addEventListener("pointerdown", onEvent);
    return () => {
      window.removeEventListener("keydown", onEvent, true);
      window.removeEventListener("pointerdown", onEvent);
    };
  }, [open, close]);
  return root;
}

/** The active Lens in words, with its own switches (impact direction, or Shortest / All ≤ 4 hops) and ✕ to clear it. */
function LensChip({ workspace, lens, onLens }: { workspace: Workspace; lens: Lens; onLens: (lens: Lens | null) => void }) {
  return (
    <section className="arc-chips arc-lens" role="region" aria-label="Lens">
      <span className="arc-chip arc-chip-lens">
        <span className="arc-lens-kind">{"impact" in lens ? "Impact" : "team" in lens ? "Team" : "Connect"}</span>
        {describeLens(workspace.bundle, lens)}
        <button type="button" className="arc-chip-clear" aria-label="Clear lens" onClick={() => onLens(null)}>
          <span className="arc-chip-x" aria-hidden="true" />
        </button>
      </span>
      {"impact" in lens && (
        <div className="arc-segmented" role="group" aria-label="Impact direction">
          {(["upstream", "both", "downstream"] as const).map((way) => (
            <button key={way} type="button" aria-pressed={lens.direction === way} onClick={() => onLens({ ...lens, direction: way })}>
              {way === "both" ? "Both" : way === "upstream" ? "Upstream" : "Downstream"}
            </button>
          ))}
        </div>
      )}
      {"path" in lens && (
        <div className="arc-segmented" role="group" aria-label="Paths">
          {(["shortest", 4] as const).map((paths) => (
            <button key={paths} type="button" aria-pressed={(lens.path.paths ?? "shortest") === paths} onClick={() => onLens({ path: { ...lens.path, paths } })}>
              {paths === "shortest" ? "Shortest" : "All ≤ 4 hops"}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function RecentMenu() {
  const [items, setItems] = useState<RecentPlace[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!items) return;
    const close = (e: Event) => {
      if (!(e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node))) return;
      // A menu claims Escape, so App's Escape handler skips it.
      if (e instanceof KeyboardEvent) e.preventDefault();
      setItems(null);
    };
    window.addEventListener("keydown", close, true);
    window.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("pointerdown", close);
    };
  }, [items]);
  return (
    <div className="arc-menu-root" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={items !== null} title="Recent" onClick={() => setItems(items ? null : readRecent())}>
        <Icon name="recent" />
        <span className="arc-tool-label">Recent</span>
      </button>
      {items && (
        <div className="arc-menu" role="menu" aria-label="Recent">
          {items.length === 0 && <p className="arc-menu-empty">Nothing yet</p>}
          {items.map((r) => (
            <a key={r.key} role="menuitem" href={r.hash} onClick={() => setItems(null)}>
              {r.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function CopyLink() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="arc-tool"
      aria-label="Copy link"
      title="Copy link"
      onClick={() => {
        void navigator.clipboard.writeText(window.location.href).then(() => setCopied(true));
      }}
    >
      <Icon name={copied ? "check" : "copy"} />
      <span className="arc-tool-label">{copied ? "Copied" : "Copy link"}</span>
    </button>
  );
}
