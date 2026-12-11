import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bundle } from "../../src/schema/bundle.ts";
import { unionBundle } from "../../src/core/compare.ts";
import { diff, type Change } from "../../src/core/diff.ts";
import { compareView, edgeId, pickedView, resolveView, type ResolvedStep } from "../../src/core/views/index.ts";
import { adrContent } from "./AdrPanel.tsx";
import { Canvas } from "./Canvas.tsx";
import { DynamicScreen, stepContent, walkthroughContent } from "./DynamicScreen.tsx";
import { elementContent, targetContent, type Tab } from "./ElementPanel.tsx";
import { Panel } from "./Panel.tsx";
import { relationshipContent } from "./RelationshipPanel.tsx";
import { fileName, picture, type ExportFormat } from "./export.ts";
import { Find } from "./Find.tsx";
import { go, usePlace } from "./history.ts";
import { closesIntoClosed, collapseBoxes, focusOn, lensTo, openBox, stepViewPlace, switchOf, togglePick, viewFromRail, viewOf } from "./navigate.ts";
import { useLayout, type LaidOut } from "./layout.ts";
import { LocationBar, useExport } from "./LocationBar.tsx";
import { HOME, backPlace, isBase, findEdge, formatPlace, isPlaceHash, panelStack, viewPlace, type Direction, type PanelLevel, type EdgeRef, type Lens, type BaseContent } from "../../src/place/index.ts";
import { Rail } from "./Rail.tsx";
import { acceptLiveBundles } from "./live.ts";
import { AtBanner, changesContent, Unavailable, useTimes } from "./History.tsx";
import { SITE_FILE_PATH, type RevisionEntry, type SiteFile } from "../../src/revisions/index.ts";
import { loadTimeline, pointLabel, site, type Timeline } from "./revisions.ts";
import { setBaseHidden, usePreferences } from "./preferences.ts";
import { remember } from "./recent.ts";
import { SaveAsView } from "./SaveAsView.tsx";
import { structuralView, Workspace } from "./workspace.ts";

/**
 * Loads the latest Bundle (migrated and parsed, so a malformed one shows
 * "Couldn't load the Workspace") and the Revision index through the site's
 * reader, and `site.json` beside them.
 */
function useSite(): { latest?: Bundle; timeline?: Timeline; name?: string; mcp?: string; error?: string } {
  const [state, setState] = useState<{ latest?: Bundle; timeline?: Timeline; name?: string; mcp?: string; error?: string }>({});
  useEffect(() => {
    // site.json names the Workspace for exports and may name its Hosted MCP Endpoint; a site without it still opens.
    const siteFile = fetch(`./${SITE_FILE_PATH}`)
      .then((r): Promise<Partial<SiteFile>> | Partial<SiteFile> => (r.ok ? r.json() : {}))
      .catch((): Partial<SiteFile> => ({}));
    Promise.all([site.latest(), loadTimeline(), siteFile])
      .then(([bundle, timeline, file]) => {
        openPreview(timeline);
        setState({ latest: bundle, timeline, name: file.workspace, mcp: typeof file.mcp === "string" ? file.mcp : undefined });
      })
      .catch((e: unknown) => setState({ error: e instanceof Error ? e.message : String(e) }));
  }, []);
  // Under `archidocs dev`, a new Bundle replaces the latest in place.
  useEffect(() => acceptLiveBundles((latest) => setState((s) => (s.latest ? { ...s, latest } : s))), []);
  return state;
}

/**
 * A PR preview site opened at its root (no View in the URL) starts with
 * Compare "base → PR" on the C2 Landscape, not on home (C1): a PR mostly adds
 * or changes Services, which C1 doesn't show. A link to a place opens as is.
 */
function openPreview(timeline: Timeline) {
  const base = timeline.previewBase();
  if (base && !isPlaceHash(window.location.hash)) go({ ...HOME, view: "c2", vs: pointLabel(base) }, { replace: true });
}

export function App() {
  const { latest, timeline, name, mcp, error } = useSite();
  if (error) return <Message title="Couldn't load the Workspace">{error}</Message>;
  if (!latest || !timeline) return <Message title="Loading the Workspace…" />;
  return <AtTime latest={latest} timeline={timeline} name={name} mcp={mcp} />;
}

/** What Compare shows: both sides, their Changes, and how the chip and list name them. */
export interface Comparison {
  before: Bundle;
  after: Bundle;
  changes: Change[];
  /** "v1 → latest" */
  label: string;
}

/** Loads the Bundles the URL's `at` and `vs` name, then shows the screen at that time, or why it can't. */
function AtTime({ latest, timeline, name, mcp }: { latest: Bundle; timeline: Timeline; name: string | undefined; mcp: string | undefined }) {
  const place = usePlace();
  const { state, loading } = useTimes(latest, timeline, place.at, place.vs);
  const times = state?.kind === "ready" ? state.times : undefined;
  const current = times?.current;
  const plain = useMemo(() => (current ? new Workspace(current, name) : undefined), [current, name]);
  const comparison = useMemo<Comparison | undefined>(() => {
    if (!times?.before) return undefined;
    const { before, current: after, vs, at: atRevision } = times;
    return { before, after, changes: diff(before, after), label: timeline.compareLabel(vs!, atRevision) };
  }, [times, timeline]);
  const workspace = useMemo(() => (comparison ? new Workspace(unionBundle(comparison.before, comparison.after), name) : plain), [comparison, plain, name]);
  if (state?.kind === "problem") return <Unavailable problem={state.problem} place={place} />;
  if (!workspace || !plain) return <Message title="Loading the Revision…" />;
  return <Screen workspace={workspace} plain={plain} comparison={comparison} timeline={timeline} at={times?.at} loading={loading} mcp={mcp} />;
}

interface ScreenProps {
  /** The Workspace on screen: at `at` (or the latest), or while Comparing the union of both sides. */
  workspace: Workspace;
  /** The Workspace at `at` (or the latest) alone, for screens Compare doesn't mark. */
  plain: Workspace;
  comparison: Comparison | undefined;
  timeline: Timeline;
  at: RevisionEntry | undefined;
  /** New `at` or `vs` Bundles are loading; the screen shows the last ones meanwhile. */
  loading: boolean;
  /** The Hosted MCP Endpoint `site.json` names, for the Connect an agent flyout. */
  mcp: string | undefined;
}

/**
 * The place each resolved View on screen was resolved for, bar the Bundle, so
 * a Layout of a new Bundle at the same place keeps the camera.
 */
const resolvedFor = new WeakMap<object, string>();

function Screen({ workspace, plain, comparison, timeline, at, loading, mcp }: ScreenProps) {
  const place = usePlace();
  const openKey = `${place.open.join(",")}|${place.closed.join(",")}`;
  const boxes = { expand: place.open, collapse: place.closed };
  const view = useMemo(
    () => (comparison ? compareView(comparison.before, comparison.after, place.view, { ...boxes, lens: "none" }) : structuralView(workspace.bundle, place.view, { ...boxes, lens: "none" })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openKey stands for place.open and place.closed, so the View is only resolved again when they change.
    [workspace, comparison, place.view, openKey],
  );
  const dynamic = useMemo(() => {
    const resolved = resolveView(plain.bundle, place.view);
    return resolved?.kind === "dynamic" ? resolved : undefined;
  }, [plain, place.view]);
  const { shortcuts, hidden } = usePreferences();
  const stack: PanelLevel[] = panelStack(place, dynamic !== undefined);
  const base = isBase(stack[0]) ? stack[0] : undefined;
  const baseHidden = base !== undefined && hidden.includes(base);
  // Hidden base content leaves the stack; what is stacked on it still shows.
  const shown = baseHidden ? stack.slice(1) : stack;
  const level = shown.at(-1);
  const below = shown.at(-2);
  const direction = place.direction ?? view?.direction;
  const { laidOut, error } = useLayout(view, direction);
  const closable = useMemo(() => {
    const systems = (view?.nodes ?? []).filter((n) => !n.collapsed && closesIntoClosed(workspace, place.view, n.id) && workspace.children(n.id).length > 0).map((n) => n.id);
    return [...new Set([...place.open, ...systems])];
  }, [view, workspace, place.view, place.open]);
  // The last Environment a View was of, for the switch to land on when it leaves Logical.
  const [lastEnvironment, setLastEnvironment] = useState<string>();
  if (view?.environment && view.environment !== lastEnvironment) setLastEnvironment(view.environment);
  if (view) resolvedFor.set(view, `${place.view}|${openKey}|${place.at ?? ""}|${place.vs ?? ""}`);
  // Keyed by what its Layout was made for, not the place now, so a Layout still in flight never takes the new place's key.
  const fitKey = laidOut && `${resolvedFor.get(laidOut.view) ?? ""}|${laidOut.layout.direction}`;
  const [settled, setSettled] = useState<LaidOut>();
  const ready = !loading && laidOut !== undefined && settled === laidOut && laidOut.view === view && laidOut.layout.direction === direction;
  const title = workspace.title(place.view);
  const lensKey = place.lens ? JSON.stringify(place.lens) : "";
  // The Lens is drawn over the Layout of the plain View, so turning it on never moves a node.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- openKey and lensKey stand for place.open, place.closed and place.lens.
  const lensed = useMemo(() => (place.lens ? structuralView(workspace.bundle, place.view, { ...boxes, lens: place.lens }) : undefined), [workspace, place.view, openKey, lensKey]);
  const [finding, setFinding] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.title = title ? `${title} · Archidocs` : "Archidocs";
    if (title) remember(place, title);
  }, [place, title]);

  const setLens = useCallback(
    (lens: Lens | null) => go(lensTo(workspace, place, lens)),
    [place, workspace],
  );

  const connect = useCallback(
    (to: string) => {
      const from = connectFrom!;
      setConnectFrom(null);
      if (to !== from) setLens({ path: { from, to, paths: "shortest" } });
    },
    [connectFrom, setLens],
  );

  const select = useCallback(
    (id: string | null) => {
      if (connectFrom !== null && id !== null) {
        connect(id);
        return;
      }
      go({ ...place, selected: id, edge: null }, { replace: true });
    },
    [place, connectFrom, connect],
  );

  /** Selects an edge, which shows its Relationships in the Panel; ignored while Connect to… waits for a node. */
  const selectEdge = useCallback(
    (edge: EdgeRef) => {
      if (connectFrom !== null) return;
      go({ ...place, selected: null, edge }, { replace: true });
    },
    [place, connectFrom],
  );

  const pick = useCallback((id: string) => go(togglePick(place, id), { replace: true }), [place]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if (e.key === "/" && shortcuts && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setFinding(true);
      } else if (e.key === "Escape" && !finding && !saving && !e.defaultPrevented) {
        // An open Flyout or plate menu closes first: it claims Escape with preventDefault, listening in the capture phase.
        const back = backPlace(place);
        if (connectFrom !== null) setConnectFrom(null);
        else if (back) go(back, { replace: true });
        else if (base && level === base) setBaseHidden(base, true);
        else if (place.lens !== null) setLens(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finding, saving, connectFrom, place, shortcuts, setLens, base, level]);

  // Close over base content leaves the Panel open, so focus goes back to the canvas node or edge here, not in the Panel's unmount.
  const closedFrom = useRef<string>(undefined);
  // Back, by button or Escape, returns focus to what opened the level it left: the Element's button in the Step, or the Step's row in the walkthrough.
  const previous = useRef(place);
  useEffect(() => {
    const was = previous.current;
    previous.current = place;
    const closed = closedFrom.current && document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(closedFrom.current)}"]`);
    closedFrom.current = undefined;
    if (closed) {
      closed.focus();
      return;
    }
    const opener =
      was.selected !== null && place.selected === null && place.step !== null ? `[data-element="${CSS.escape(was.selected)}"]` : was.step !== null && place.step === null ? `[data-step="${was.step}"]` : was.selected !== null && place.selected === null && place.vs !== null ? `[data-change-of="${CSS.escape(was.selected)}"]` : undefined;
    if (opener) document.querySelector<HTMLElement>(`.arc-panel ${opener}`)?.focus();
  }, [place]);

  const [elementTab, setElementTab] = useState<Tab>("Overview");
  // The ADR link that opened the Panel's ADR from its Element: Back returns focus to it.
  const [adrOpenedFrom, setAdrOpenedFrom] = useState<string | null>(null);
  /** Opens an ADR in the Panel; like selection, it replaces the history entry. */
  const openAdr = useCallback(
    (adr: string) => {
      if (place.adr === null) setAdrOpenedFrom(adr);
      go({ ...place, adr }, { replace: true });
    },
    [place],
  );
  useEffect(() => {
    if (place.adr === null && adrOpenedFrom !== null) document.querySelector<HTMLElement>(`[data-adr="${CSS.escape(adrOpenedFrom)}"]`)?.focus();
  }, [place.adr, adrOpenedFrom]);

  const collapse = useCallback((ids: string[]) => go(collapseBoxes(workspace, place, ids)), [place, workspace]);

  /** Opens a box, or closes it with everything opened inside it; a box in `closed` opens by leaving it. */
  const toggle = useCallback(
    (id: string, open: boolean) => {
      if (open) go(openBox(workspace, place, id));
      else collapse([id]);
    },
    [place, workspace, collapse],
  );

  const openView = useCallback(
    (node: string) => {
      const next = viewOf(workspace, place, view, node);
      if (next) go(next);
    },
    [place, workspace, view],
  );

  const focus = useCallback(
    (id: string) => {
      const next = focusOn(workspace, place, id);
      go(next.place, { replace: next.replace });
    },
    [place, workspace],
  );

  const setDirection = useCallback((d: Direction) => go({ ...place, direction: d === view?.direction ? null : d }), [place, view]);

  const pickView = useCallback((v: string) => go(viewFromRail(workspace, place, v)), [workspace, place]);

  const [exportFailure, runExport] = useExport(place.view);
  const exportPicture = useCallback(
    (what: "view" | "picks", format: ExportFormat) => {
      const shown = lensed ?? view;
      if (!shown) return;
      const drawn = what === "picks" ? pickedView(shown, place.picks) : shown;
      runExport(picture(workspace, drawn, direction, format), fileName(place.view, format, what === "picks"));
    },
    [workspace, lensed, view, place.picks, place.view, direction, runExport],
  );

  const openStepView = useCallback((target: string, step: ResolvedStep) => go(stepViewPlace(workspace, place, target, step)), [workspace, place]);

  const rail = (
    <Rail
      workspace={workspace}
      view={place.view}
      selected={place.selected}
      home={formatPlace({ ...HOME, at: place.at, vs: place.vs })}
      mcp={mcp}
      onPickElement={focus}
      onPickView={pickView}
      onPickTeam={(team) => setLens({ team })}
      finding={finding}
      onFind={() => setFinding(true)}
      onOpenPanel={() => setFinding(false)}
    />
  );

  // The panel shows the selected node's Element: a Deployment's is its Service.
  const selectedElement = place.selected === null ? undefined : (view?.nodes.find((n) => n.id === place.selected)?.element ?? place.selected);
  const known = selectedElement !== undefined && (workspace.byId.has(selectedElement) || workspace.targets.has(selectedElement)) ? selectedElement : undefined;
  const delayed = useOpensAfterDoubleClick(known);
  // On a Dynamic View an Element is picked in the Panel, never by double-clicking the canvas.
  const panelFor = dynamic ? known : delayed;
  const panelTarget = panelFor === undefined ? undefined : workspace.targets.get(panelFor);
  // The selected edge, while the View on screen still draws it.
  const edge = place.edge === null || view === undefined ? undefined : findEdge(view.edges, place.edge);
  const nodeName = (id: string) => view?.nodes.find((n) => n.id === id)?.name ?? workspace.name(id);
  const element = panelTarget
    ? targetContent(workspace, panelTarget)
    : panelFor !== undefined
      ? elementContent({
          workspace,
          id: panelFor,
          timeline,
          comparison,
          logical: switchOf(workspace, place.view) === "logical",
          onLens: setLens,
          onConnect: setConnectFrom,
          onFocus: focus,
          onOpenView: openView,
          onOpenAdr: openAdr,
          tab: elementTab,
          onTab: setElementTab,
          onTime: (time) => go({ ...place, ...time }),
          onDeployed: (target, nodes) => go({ ...viewPlace(target, null, null, place), picks: nodes }),
        })
      : edge && relationshipContent({ workspace, edge, nodeName, onSelectNode: select, onFocus: focus });
  const step = dynamic?.steps.find((s) => s.n === place.step);
  // The deepest level of the Panel's stack shown (ADR 0014).
  const content =
    level === "adr" && place.adr !== null
      ? adrContent({ workspace, id: place.adr, onOpenAdr: openAdr, onFocus: focus, onOpenView: (v) => go(viewPlace(v, null, place.lens, place)) })
      : level === "element" || level === "edge"
        ? element
        : level === "step"
          ? dynamic && step && stepContent({ workspace: plain, view: dynamic, step, onSelectElement: select, onOpenStepView: openStepView, onOpenView: (v) => go(viewPlace(v, null, null, place)) })
          : level === "walkthrough" && dynamic
            ? walkthroughContent({ workspace: plain, view: dynamic, onSelectStep: (n) => go({ ...place, step: n }, { replace: true }) })
            : level === "changes" && comparison
              ? changesContent({ changes: comparison.changes, label: comparison.label, onElement: focus, onView: (v) => go(viewPlace(v, null, place.lens, place)) })
              : undefined;
  // The canvas node or edge the Panel describes, by React Flow's test id, for focus to return to on Close.
  const selection = place.selected !== null ? `rf__node-${place.selected}` : edge && `rf__edge-${edgeId(edge)}`;
  // "← Back to {item}" names the level below the one shown.
  const backTo = below === "walkthrough" ? "walkthrough" : below === "changes" ? "Changes" : below === "step" ? `Step ${place.step}` : below === "element" && place.selected !== null ? nodeName(place.selected) : below === "edge" ? element?.name : undefined;
  const back = backPlace(place);
  const panel = content && level && (
    <Panel
      content={content}
      level={level}
      selection={selection || undefined}
      back={
        back &&
        backTo && (
          <button type="button" className="arc-panel-back" onClick={() => go(back, { replace: true })}>
            ← Back to {backTo}
          </button>
        )
      }
      // Close on base content hides it (a Preference, ADR 0014); anywhere else it clears the whole stack.
      onClose={() => {
        if (base && level === base) return setBaseHidden(base, true);
        closedFrom.current = selection || undefined;
        go({ ...place, selected: null, edge: null, adr: null, step: null }, { replace: true });
      }}
    />
  );
  const baseToggle = base && (
    <button type="button" className="arc-tool" aria-pressed={!baseHidden} onClick={() => setBaseHidden(base, !baseHidden)}>
      {BASE_NAME[base]}
    </button>
  );

  if (dynamic) {
    return (
      <div className="arc-app">
        {rail}
        {finding && (
          <Find
            workspace={workspace}
            onClose={() => setFinding(false)}
            onPick={(id) => {
              setFinding(false);
              focus(id);
            }}
          />
        )}
        <main className="arc-main arc-main-dynamic">
          <DynamicScreen
            workspace={plain}
            view={dynamic}
            place={place}
            keys={!finding}
            panel={panel}
            plate={(mode) => (
              <>
                <LocationBar
                  workspace={plain}
                  place={place}
                  compare={undefined}
                  timeline={timeline}
                  onCollapse={collapse}
                  onDirection={setDirection}
                  onLens={setLens}
                  onPicks={(picks) => go({ ...place, picks }, { replace: true })}
                  environment={undefined}
                  lastEnvironment={lastEnvironment}
                  onTime={(time) => go({ ...place, ...time })}
                  {...mode}
                  modeTools={
                    <>
                      {mode.modeTools}
                      {baseToggle}
                    </>
                  }
                />
                {at && <AtBanner revision={at} place={place} />}
                {place.vs && (
                  <p className="arc-at" role="status" aria-label="Compare">
                    <span>Compare isn't shown on Dynamic Views.</span>
                    <a href={formatPlace({ ...place, vs: null })}>Clear compare</a>
                  </p>
                )}
              </>
            )}
          />
        </main>
      </div>
    );
  }

  if (!view) {
    return (
      <Message title={`No View ${place.view}`}>
        <a href={formatPlace({ ...HOME, at: place.at, vs: place.vs })}>Open the C1 Landscape</a>
      </Message>
    );
  }

  return (
    <div className="arc-app">
      {rail}
      {finding && (
        <Find
          workspace={workspace}
          prompt={connectFrom !== null ? `Pick the node to connect ${workspace.name(connectFrom)} to` : undefined}
          onClose={() => setFinding(false)}
          onPick={(id) => {
            setFinding(false);
            if (connectFrom !== null) connect(id);
            else focus(id);
          }}
        />
      )}
      <main className={at ? "arc-main arc-has-time" : "arc-main"}>
        <LocationBar
          workspace={workspace}
          place={place}
          direction={place.direction ?? view.direction}
          compare={comparison?.label}
          timeline={timeline}
          onCollapse={collapse}
          onDirection={setDirection}
          onLens={setLens}
          onPicks={(picks) => go({ ...place, picks }, { replace: true })}
          onExport={exportPicture}
          onSaveAsView={() => setSaving(true)}
          environment={view.environment}
          lastEnvironment={lastEnvironment}
          onTime={(time) => go({ ...place, ...time })}
          modeTools={baseToggle}
        />
        {saving && (
          <SaveAsView
            workspace={workspace}
            screen={{ view: place.view, open: place.open, closed: place.closed, lens: place.lens, picks: place.picks, direction: place.direction }}
            title={title ?? view.title}
            onClose={() => setSaving(false)}
          />
        )}
        {at && <AtBanner revision={at} place={place} />}
        {exportFailure}
        {connectFrom !== null && (
          <p className="arc-banner" role="status">
            Pick the node to connect {workspace.name(connectFrom)} to: click it, or press / to find it. Escape cancels.
          </p>
        )}
        <div className="arc-stage">
          <div className="arc-canvas" data-canvas data-state={ready ? "ready" : "busy"}>
            {error && <p className="arc-error">Layout failed: {error}</p>}
            {laidOut && (
              <Canvas
                workspace={workspace}
                laidOut={laidOut}
                selected={place.selected}
                selectedEdge={edge ?? null}
                open={closable}
                fitKey={fitKey!}
                lensed={lensed}
                picks={place.picks}
                ring={place.lens !== null && "team" in place.lens}
                onSelect={select}
                onSelectEdge={selectEdge}
                onPick={pick}
                onToggle={toggle}
                onOpenView={openView}
                onSettled={setSettled}
              />
            )}
            {panel}
          </div>
        </div>
      </main>
    </div>
  );
}

const BASE_NAME: Record<BaseContent, string> = { walkthrough: "Walkthrough", changes: "Changes" };

function Message({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="arc-message">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}

const PANEL_OPEN_DELAY = 250;

/** The Element to show in the panel: a closed panel opens a moment after a selection, so it never catches a double-click's second click; an open panel follows and closes at once. */
function useOpensAfterDoubleClick(id: string | undefined): string | undefined {
  const [ready, setReady] = useState(id);
  const [previous, setPrevious] = useState(id);
  if (id !== previous) {
    setPrevious(id);
    // Closing, or moving from one Element to another while the panel is open, takes effect at once.
    if (id === undefined || previous !== undefined) setReady(id);
  }
  useEffect(() => {
    if (id === undefined || ready === id) return;
    const timer = window.setTimeout(() => setReady(id), PANEL_OPEN_DELAY);
    return () => window.clearTimeout(timer);
  }, [id, ready]);
  return ready === id ? id : undefined;
}
