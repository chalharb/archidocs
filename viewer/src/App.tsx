import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bundle } from "../../src/schema/bundle.ts";
import { unionBundle } from "../../src/core/compare.ts";
import { diff, type Change } from "../../src/core/diff.ts";
import { compareView, edgeId, pickedView, resolveView, type ResolvedStep } from "../../src/core/views/index.ts";
import { adrContent } from "./AdrPanel.tsx";
import { Caption, captionFor } from "./Caption.tsx";
import { Canvas } from "./Canvas.tsx";
import { DynamicScreen, stepContent, walkthroughContent } from "./DynamicScreen.tsx";
import { elementContent, targetContent, type Tab } from "./ElementPanel.tsx";
import { Panel, type PanelContent, type PanelLinks } from "./Panel.tsx";
import { relationshipContent } from "./RelationshipPanel.tsx";
import { fileName, picture, type ExportFormat } from "./export.ts";
import { isField } from "./field.ts";
import { Find } from "./Find.tsx";
import { go, usePlace } from "./history.ts";
import { closesIntoClosed, collapseBoxes, focusOn, lensTo, openBox, stepViewPlace, stopPlace, switchOf, togglePick, viewFromRail, viewOf } from "./navigate.ts";
import { useLayout, type LaidOut } from "./layout.ts";
import { LocationBar, useExport } from "./LocationBar.tsx";
import { HOME, findEdge, formatPlace, isPlaceHash, viewPlace, type Direction, type EdgeRef, type Lens, type PanelLevel, type Place } from "../../src/place/index.ts";
import { Assistant } from "./Assistant.tsx";
import { setAssistantAllowed, toggleAssistant, useAssistant } from "./assistant.ts";
import { Rail } from "./Rail.tsx";
import { acceptLiveBundles } from "./live.ts";
import { AtBanner, changesContent, Unavailable, useTimes } from "./History.tsx";
import { SITE_FILE_PATH, type RevisionEntry, type SiteFile } from "../../src/revisions/index.ts";
import { loadTimeline, pointLabel, shortDate, site, type Timeline } from "./revisions.ts";
import { setBaseHidden, usePreferences } from "./preferences.ts";
import { remember } from "./recent.ts";
import { usePanelStack } from "./panel-stack.ts";
import { SaveAsView } from "./SaveAsView.tsx";
import { structuralView, Workspace } from "./workspace.ts";
import { TourCard } from "./Tour.tsx";
import { endTools } from "./pointing.ts";
import { stopPresenting, toggleFullscreen, usePresent } from "./present.ts";
import { PresentControls, PresentExit } from "./PresentControls.tsx";
import { usePresentKeys, usePresentTour } from "./PresentTour.ts";
import { PresentOrientation } from "./PresentOrientation.tsx";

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
  const chat = latest?.viewer.chat;
  useEffect(() => {
    if (chat !== undefined) setAssistantAllowed(chat);
  }, [chat]);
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
  if (state?.kind === "problem")
    return (
      <>
        <PresentExit />
        <Unavailable problem={state.problem} place={place} />
      </>
    );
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
  const { shortcuts } = usePreferences();
  const { presenting, fitted } = usePresent();
  const assistant = useAssistant();
  const { base, baseHidden, level, below, back, close } = usePanelStack(place, dynamic !== undefined);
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
  // A Tour's board takes the canvas's foot, so starting or closing one refits the drawing to what is left.
  const fitKey = laidOut && `${resolvedFor.get(laidOut.view) ?? ""}|${laidOut.layout.direction}|${place.tour ? "tour" : ""}|${presenting ? "present" : ""}|${fitted}|${assistant.narrows && !presenting ? "assistant" : ""}`;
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
  // Presenting, the full Panel is open over the diagram; it ends with what it shows (below), and is never in the Place.
  const [details, setDetails] = useState(false);
  const [playing, setPlaying] = useState(false);
  // Another Stop closes Details, so its title and number are on screen and announced; another Stop or View stops playback.
  const stop = place.tour ? `${place.tour.id}:${place.tour.stop}` : null;
  const [was, setWas] = useState({ stop, view: place.view });
  if (was.stop !== stop || was.view !== place.view) {
    setWas({ stop, view: place.view });
    setPlaying(false);
    if (was.stop !== stop) setDetails(false);
  }
  // A Revision can lack the Dynamic View at the same Place: coming back must not start it again.
  if (playing && !dynamic) setPlaying(false);
  // Presenting shows neither Connect to… nor Save as View, so both end there.
  if (presenting && connectFrom !== null) setConnectFrom(null);
  if (presenting && saving) setSaving(false);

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

  const step = dynamic?.steps.find((s) => s.n === place.step);
  // The selected edge, while the View on screen still draws it.
  const edge = place.edge === null || view === undefined ? undefined : findEdge(view.edges, place.edge);
  // What presenting shows of the Panel's stack: a Dynamic View draws its Step, a Structural one its Element or edge.
  const selectionShown = dynamic ? step !== undefined : place.selected !== null || edge !== undefined;
  const clearSelection = useCallback(() => {
    if (selectionShown) go({ ...place, selected: null, edge: null, adr: null, step: null }, { replace: true });
  }, [place, selectionShown]);

  /** Whether a Place still has something the caption shows, so Back from Details never lands on what is off screen. */
  const stillShown = (p: Place) => (dynamic ? p.step !== null : p.selected !== null || p.edge !== null);
  const shownBack = presenting && back && !stillShown(back) ? null : back;
  /** Closes Details; an ADR that was alone in the Place goes with it, as it has no caption to return to. */
  const closeDetails = useCallback(() => {
    setDetails(false);
    if (!selectionShown && place.adr !== null) go({ ...place, adr: null }, { replace: true });
  }, [place, selectionShown]);

  const select = useCallback(
    (id: string | null) => {
      if (connectFrom !== null && id !== null) {
        connect(id);
        return;
      }
      if (id === null && presenting) clearSelection();
      else go({ ...place, selected: id, edge: null }, { replace: true });
    },
    [place, connectFrom, connect, presenting, clearSelection],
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

  const onScreen = view !== undefined || dynamic !== undefined;
  const tour = usePresentTour(workspace, place, dynamic, presenting, () => setPlaying(false), details ? closeDetails : undefined);
  // An unknown View's screen has no caption to show a note in.
  const presentTour = tour && !onScreen ? { ...tour, note: undefined } : tour;
  usePresentKeys(presentTour, presenting && !finding, shortcuts);

  useEffect(() => {
    // An unknown View's screen has no Find, Panel or Lens for a key to act on.
    if (!onScreen) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = isField(e.target);
      if (e.key === "/" && shortcuts && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setFinding(true);
      } else if (e.key.toLowerCase() === "a" && !e.repeat && assistant.probe && !presenting && shortcuts && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleAssistant();
      } else if (e.key.toLowerCase() === "f" && !e.repeat && presenting && shortcuts && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "i" && !e.repeat && presenting && shortcuts && !finding && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (details) closeDetails();
        else setDetails(true);
      } else if (e.key === "Escape" && !finding && !saving && !e.defaultPrevented) {
        // An open Flyout or plate menu closes first: it claims Escape with preventDefault, listening in the capture phase.
        if (connectFrom !== null) setConnectFrom(null);
        else if (presenting) {
          // Each press clears something on screen: never the hidden Panel's content, nor a Lens a Dynamic View doesn't draw.
          // A tool the Ring or Draw button has on is the innermost, and swallows clicks, so it goes first.
          if (endTools()) return;
          if (details) {
            if (shownBack) go(shownBack, { replace: true });
            else closeDetails();
          } else if (selectionShown) clearSelection();
          else if (place.lens !== null && !dynamic) setLens(null);
          else stopPresenting();
        } else if (back) go(back, { replace: true });
        else if (base && level === base) setBaseHidden(base, true);
        else if (place.lens !== null) setLens(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onScreen, finding, saving, connectFrom, place, shortcuts, setLens, base, level, back, presenting, selectionShown, clearSelection, dynamic, details, shownBack, closeDetails, assistant.probe]);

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

  const appClass = presenting ? "arc-app arc-presenting" : "arc-app";
  const rail = presenting ? null : (
    <Rail
      workspace={workspace}
      view={place.view}
      selected={place.selected}
      home={formatPlace({ ...HOME, at: place.at, vs: place.vs })}
      mcp={mcp}
      onPickElement={focus}
      onPickView={pickView}
      onPickTeam={(team) => setLens({ team })}
      onPickTour={(id) => go(stopPlace(workspace.bundle.tours.find((t) => t.id === id)!, 1, place))}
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
  const panelFor = dynamic || presenting ? known : delayed;
  const panelTarget = panelFor === undefined ? undefined : workspace.targets.get(panelFor);
  const nodeName = (id: string) => view?.nodes.find((n) => n.id === id)?.name ?? workspace.name(id);
  const links: PanelLinks = { onFocus: focus, onOpenView: (v) => go(viewPlace(v, null, place.lens, place)), onOpenAdr: openAdr };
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
          onConnect: presenting ? undefined : setConnectFrom,
          links,
          onOpenItsView: openView,
          tab: elementTab,
          onTab: setElementTab,
          onTime: (time) => go({ ...place, ...time }),
          onDeployed: (target, nodes) => go({ ...viewPlace(target, null, null, place), picks: nodes }),
        })
      : edge && relationshipContent({ workspace, edge, nodeName, onSelectNode: select, links });
  // Each level of the Panel's stack (ADR 0014): what it shows, what "← Back to {item}" calls it, and base content's plate toggle.
  const levels: Record<PanelLevel, { content: () => PanelContent | undefined; name: string | undefined; toggle?: string }> = {
    walkthrough: { content: () => dynamic && walkthroughContent({ workspace: plain, view: dynamic, onSelectStep: (n) => go({ ...place, step: n }, { replace: true }) }), name: "walkthrough", toggle: "Walkthrough" },
    changes: { content: () => comparison && changesContent({ changes: comparison.changes, label: comparison.label, onElement: focus, onView: (v) => go(viewPlace(v, null, place.lens, place)) }), name: "Changes", toggle: "Changes" },
    step: { content: () => dynamic && step && stepContent({ workspace: plain, view: dynamic, step, onSelectElement: select, onOpenStepView: openStepView, links: { ...links, onOpenView: (v) => go(viewPlace(v, null, null, place)) } }), name: `Step ${place.step}` },
    element: { content: () => element, name: place.selected === null ? undefined : nodeName(place.selected) },
    edge: { content: () => element, name: element?.name },
    adr: { content: () => (place.adr === null ? undefined : adrContent({ workspace, id: place.adr, links })), name: undefined },
  };
  const content = level && levels[level].content();
  // The canvas node or edge the Panel describes, by React Flow's test id, for focus to return to on Close.
  const selection = place.selected !== null ? `rf__node-${place.selected}` : edge && `rf__edge-${edgeId(edge)}`;
  const backTo = below && levels[below].name;
  const captionModel = presenting && (!dynamic || step) ? captionFor({ workspace, view, selected: place.selected, element: known, edge, step, nodeName, steps: dynamic?.steps.length }) : undefined;
  // Details opens the Panel over the diagram; it has nothing to show without a caption (or an ADR alone in the Place, which is only shown here).
  const canDetails = presenting && (captionModel !== undefined || place.adr !== null) && content !== undefined;
  const detailsOpen = canDetails && details;
  if (details && !canDetails) setDetails(false);
  // Closing Details leaves focus on the canvas node it came from; with none, on the Details button.
  // A move to another Stop leaves that node behind, so focus goes to the new Stop's Details button, or to Next.
  const openAt = useRef<{ stop: string | null } | null>(null);
  useEffect(() => {
    if (openAt.current && !detailsOpen) {
      const moved = openAt.current.stop !== stop;
      const active = document.activeElement;
      if (!active || active === document.body || (moved && active.matches(".react-flow__node")))
        (document.querySelector<HTMLElement>(".arc-caption-details") ?? (moved ? document.querySelector<HTMLElement>(".arc-present-next") : null))?.focus();
    }
    openAt.current = detailsOpen ? { stop } : null;
  }, [detailsOpen, stop]);
  const panel = (presenting ? detailsOpen : true) && content && level && (
    <Panel
      content={content}
      level={level}
      selection={selection || undefined}
      back={
        shownBack &&
        backTo && (
          <button type="button" className="arc-panel-back" onClick={() => go(shownBack, { replace: true })}>
            ← Back to {backTo}
          </button>
        )
      }
      onClose={() => (presenting ? closeDetails() : close(selection || undefined))}
    />
  );
  // Over the diagram, in both screens: the caption while presenting, and the Panel.
  const overlays = (
    <>
      {presenting && <Caption model={detailsOpen ? undefined : captionModel} tour={detailsOpen ? undefined : presentTour} canDetails={canDetails} shortcut={shortcuts} onDetails={() => setDetails(true)} />}
      {panel}
    </>
  );
  // At the same place in both screens' trees, so the card and its focus survive a Stop that moves between a Dynamic View and a Structural one.
  const tourCard = presenting ? null : <TourCard workspace={workspace} place={place} />;
  const controls = presenting && <PresentControls onFind={onScreen ? () => setFinding(true) : undefined} tour={presentTour} />;
  // After Find in both screens' trees, so a move between a Structural and a Dynamic View keeps it, and its focus. Presenting hides it.
  const drawer = assistant.open && !presenting && assistant.probe && <Assistant probe={assistant.probe} at={at && pointLabel(at)} workspace={workspace} place={place} />;
  // The last child in both trees, next to tourCard, so a move between a Structural and a Dynamic View keeps it, and its live region with it.
  const orientation = (
    <PresentOrientation
      view={place.view}
      name={title}
      at={at && `Viewing ${pointLabel(at)} · ${shortDate(at)}`}
      compare={dynamic ? undefined : comparison && `Compare ${comparison.label}`}
    />
  );
  const baseToggle = base && (
    <button type="button" className="arc-tool" aria-pressed={!baseHidden} onClick={() => setBaseHidden(base, !baseHidden)}>
      {levels[base].toggle}
    </button>
  );

  if (dynamic) {
    return (
      <div className={appClass}>
        {rail}
        {controls}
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
        {drawer}
        <main className="arc-main arc-main-dynamic">
          <DynamicScreen
            workspace={plain}
            view={dynamic}
            place={place}
            playing={playing}
            setPlaying={setPlaying}
            keys={!finding}
            panel={overlays}
            onClearStep={clearSelection}
            plate={(mode) =>
              !presenting && (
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
              )
            }
          />
        </main>
        {tourCard}
        {orientation}
      </div>
    );
  }

  if (!view) {
    const message = (
      <Message title={`No View ${place.view}`}>
        <a href={formatPlace({ ...HOME, at: place.at, vs: place.vs })}>Open the C1 Landscape</a>
      </Message>
    );
    if (!presenting) return message;
    // The controls sit where the other screens have them, so a focused Next survives a Stop that opens this one.
    return (
      <div className={appClass}>
        {rail}
        {controls}
        <main>{message}</main>
      </div>
    );
  }

  return (
    <div className={appClass}>
      {rail}
      {controls}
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
      {drawer}
      <main className={at ? "arc-main arc-has-time" : "arc-main"}>
        {!presenting && (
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
        )}
        {saving && (
          <SaveAsView
            workspace={workspace}
            screen={{ view: place.view, open: place.open, closed: place.closed, lens: place.lens, picks: place.picks, direction: place.direction }}
            title={title ?? view.title}
            onClose={() => setSaving(false)}
          />
        )}
        {!presenting && at && <AtBanner revision={at} place={place} />}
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
            {overlays}
          </div>
        </div>
      </main>
      {tourCard}
      {orientation}
    </div>
  );
}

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
