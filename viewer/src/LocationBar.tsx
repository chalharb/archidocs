import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { describeLens } from "../../src/core/views/index.ts";
import { save, type ExportFormat } from "./export.ts";
import { directions, formatPlace, viewPlace, type Direction, type Lens, type Place } from "../../src/place/index.ts";
import { readRecent, type RecentPlace } from "./recent.ts";
import type { Workspace } from "./workspace.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { VIEW_SWITCHES, switchOf, switchTo, type ViewSwitch } from "./navigate.ts";
import { RevisionsList } from "./History.tsx";
import { useDismiss } from "./dismiss.ts";
import { pointLabel, type Timeline } from "./revisions.ts";
import type { RevisionEntry } from "../../src/revisions/index.ts";
import { Steady } from "./steady.tsx";
import { usePresent } from "./present.ts";
import { PresentButton } from "./PresentControls.tsx";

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

/** Where am I: history, breadcrumbs up the scope ladder and the way down, the View switch; then Copy link, Options and Save as View; under them, chips for open boxes, the Lens and picks. */
export function LocationBar({ workspace, place, direction, compare, timeline, onCollapse, onDirection, onLens, onPicks, onTime, onExport, onSaveAsView, environment, lastEnvironment, modeTools, strip }: LocationBarProps) {
  const crumbs = workspace.crumbs(place.view);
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
        {modeTools}
        <PresentButton />
        <CopyLink />
        <OptionsMenu
          timeline={timeline}
          direction={direction}
          picks={place.picks.length}
          onAt={(r) => onTime({ at: timeline.isLatest(r) ? null : pointLabel(r) })}
          onVs={(r) => onTime({ vs: pointLabel(r) })}
          onDirection={onDirection}
          onExport={onExport}
        />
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

/** Runs an export; its failure banner is chrome, so presenting hides it. */
export function useExport(view: string) {
  const { presenting } = usePresent();
  const [failure, setFailure] = useState<{ view: string; message: string }>();
  if (failure && failure.view !== view) setFailure(undefined);
  const run = useCallback(
    (picture: Promise<Blob>, name: string) => {
      setFailure(undefined);
      picture.then((blob) => save(blob, name)).catch((e: unknown) => setFailure({ view, message: e instanceof Error ? e.message : String(e) }));
    },
    [view],
  );
  const alert = failure && !presenting && (
    <p className="arc-banner" role="alert">
      Export failed: {failure.message}
    </p>
  );
  return [alert, run] as const;
}

type Panel = "revisions" | "recent" | "direction" | "export";
/** Each sub-menu's role name, as the e2e locators and screen readers know it. */
const PANEL_LABEL: Record<Panel, string> = { revisions: "Revisions", recent: "Recent", direction: "Layout direction", export: "Export" };
const FOCUSABLE = "button:not(:disabled), a[href]";
/** A row of the Options menu: the sub-menu it opens, and its current value when it has one. */
type OptionsRow = { to: Panel; label: string; icon: IconName; value?: string };

type OptionsProps = Pick<LocationBarProps, "timeline" | "onDirection" | "onExport"> & {
  direction: Direction | undefined;
  picks: number;
  onAt: (revision: RevisionEntry) => void;
  onVs: (revision: RevisionEntry) => void;
};

/** Options: Revisions, Recent, Layout direction and Export behind one button; each row opens its sub-menu in place, with a Back row. */
function OptionsMenu({ timeline, direction, picks, onAt, onVs, onDirection, onExport }: OptionsProps) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [opener, setOpener] = useState<Panel | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (refocus: boolean) => {
    setOpen(false);
    setPanel(null);
    setOpener(null);
    if (refocus) button.current?.focus();
  };
  const root = useDismiss(open, (e) => {
    if (e instanceof KeyboardEvent && panel) setPanel(null);
    else close(e instanceof KeyboardEvent);
  });
  // Focus follows the menu: the first row on a sub-menu, the row that opened it on coming back.
  useEffect(() => {
    if (!open) return;
    const m = menu.current;
    (panel === null && opener ? m?.querySelector<HTMLElement>(`[data-panel="${opener}"]`) : m?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
  }, [open, panel, opener]);
  const enter = (to: Panel) => {
    setOpener(to);
    setPanel(to);
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || !menu.current) return;
    const items = [...menu.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[to]?.focus();
    e.preventDefault();
  };
  const rows: OptionsRow[] = [
    ...(timeline.revisions.length > 0 ? [{ to: "revisions", label: "Revisions", icon: "revisions" } satisfies OptionsRow] : []),
    { to: "recent", label: "Recent", icon: "recent" },
    ...(direction ? [{ to: "direction", label: "Layout direction", icon: "layout", value: DIRECTION_LABEL[direction] } satisfies OptionsRow] : []),
    { to: "export", label: "Export", icon: "export" },
  ];
  return (
    <div className="arc-menu-root" ref={root}>
      <button
        ref={button}
        type="button"
        className="arc-tool arc-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Options"
        title="Options"
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <Icon name="options" />
        <span className="arc-tool-label">Options</span>
      </button>
      {open && (
        <div className={panel === "revisions" ? "arc-menu arc-timeline" : "arc-menu"} ref={menu} onKeyDown={onKeyDown}>
          {panel && (
            <button type="button" className="arc-menu-row arc-menu-back" onClick={() => setPanel(null)}>
              <Icon name="back" />
              <span>Back</span>
            </button>
          )}
          <div role="menu" aria-label={panel ? PANEL_LABEL[panel] : "Options"}>
            {panel === null &&
              rows.map(({ to, label, icon, value }) => (
                <button key={to} type="button" role="menuitem" className="arc-menu-row" data-panel={to} aria-haspopup="menu" aria-label={value ? `${label}: ${value}` : undefined} onClick={() => enter(to)}>
                  <Icon name={icon} />
                  <span>{label}</span>
                  {value && <span className="arc-menu-value">{value}</span>}
                  <Icon name="forward" className="arc-menu-next" />
                </button>
              ))}
            {panel === "revisions" && <RevisionsList timeline={timeline} onAt={(r) => (close(true), onAt(r))} onVs={(r) => (close(true), onVs(r))} />}
            {panel === "recent" && <RecentItems onPick={() => close(false)} />}
            {panel === "direction" &&
              directions.map((d) => (
                <button key={d} type="button" role="menuitemradio" aria-checked={d === direction} onClick={() => (close(true), onDirection(d))}>
                  {DIRECTION_LABEL[d]}
                </button>
              ))}
            {panel === "export" && <ExportItems picks={picks} onPick={(what, format) => (close(true), onExport(what, format))} />}
          </div>
        </div>
      )}
    </div>
  );
}

/** Export: the whole View, or the picks once there are any, as SVG or PNG. */
function ExportItems({ picks, onPick }: { picks: number; onPick: LocationBarProps["onExport"] }) {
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
  return items.map(([label, what, format]) => (
    <button key={label} type="button" role="menuitem" onClick={() => onPick(what, format)}>
      {label}
    </button>
  ));
}

/** The way down: the Views one step deeper than this one, so the scope ladder can be walked from the plate in both directions. */
function DeeperMenu({ workspace, place }: { workspace: Workspace; place: Place }) {
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const deeper = workspace.deeper(place.view);
  if (deeper.length === 0) return null;
  return (
    <div className="arc-menu-root arc-deeper" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label="Go deeper" title="Go a level deeper" onClick={() => setOpen(!open)}>
        <Icon name="down" />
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
    <div className="arc-menu-root arc-switch" ref={root}>
      <button type="button" className="arc-tool arc-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={name} title="Switch between Logical, Networking and Infrastructure" onClick={() => setOpen(!open)}>
        <span className="arc-tool-text">{SWITCH_LABEL[current]}</span>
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

function RecentItems({ onPick }: { onPick: () => void }) {
  const [items] = useState<RecentPlace[]>(readRecent);
  return (
    <>
      {items.length === 0 && <p className="arc-menu-empty">Nothing yet</p>}
      {items.map((r) => (
        <a key={r.key} role="menuitem" href={r.hash} onClick={onPick}>
          {r.label}
        </a>
      ))}
    </>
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
      <Steady className="arc-tool-label" text={copied ? "Copied" : "Copy link"} forms={["Copy link", "Copied"]} />
    </button>
  );
}
