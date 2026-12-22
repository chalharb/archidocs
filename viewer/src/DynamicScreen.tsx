import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { dynamicViewsUsing, fragmentTrail, stepViews, type ResolvedDynamicView, type ResolvedStep } from "../../src/core/views/index.ts";
import { layoutSequence, messageStyle } from "../../src/render/sequence.ts";
import { isField } from "./field.ts";
import { go } from "./history.ts";
import { fileName, sequencePicture } from "./export.ts";
import { useExport, type LocationBarProps } from "./LocationBar.tsx";
import type { Place } from "../../src/place/index.ts";
import { SequenceChart } from "./SequenceChart.tsx";
import { StepGraph } from "./StepGraph.tsx";
import { useAssistant } from "./assistant.ts";
import { useReducedMotion } from "./motion.ts";
import { usePreferences } from "./preferences.ts";
import { usePresent } from "./present.ts";
import { Glyph } from "./DynamicKey.tsx";
import type { Workspace } from "./workspace.ts";
import { Icon } from "./Icon.tsx";
import { Markdown } from "./markdown.tsx";
import type { PanelContent, PanelLinks } from "./Panel.tsx";

/** Playback advances one Step this often. */
export const PLAY_MS = 1400;

export interface DynamicScreenProps {
  workspace: Workspace;
  view: ResolvedDynamicView;
  place: Place;
  /** Playback, held by the shell, which stops it when the reader leaves the View or the Stop. */
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  /** Keys are off while another dialog, such as Find, has them. */
  keys: boolean;
  /** The Panel, over the chart's right edge: the walkthrough, or the Step, Element or ADR stacked on it. */
  panel: ReactNode;
  /** While presenting, clears the selected Step and what is stacked on it. */
  onClearStep: () => void;
  /** Draws the shared Location plate, and the notes under it, with this mode's tools, Step controls and Export. */
  plate: (mode: Required<Pick<LocationBarProps, "modeTools" | "strip" | "onExport">>) => ReactNode;
}

/**
 * A Dynamic View as a mode of the shared shell: the plate carries Show brokers
 * and Sequence/Graph, its state strip the Step controls and progress bar;
 * below it the sequence chart (or the numbered-Step graph), with the Panel
 * over its right edge. The selected Step is shared by all of them, and lives in the URL.
 */
export function DynamicScreen({ workspace, view, place, playing, setPlaying, keys, panel, onClearStep, plate }: DynamicScreenProps) {
  const steps = view.steps;
  const brokersDefault = workspace.bundle.viewer.brokers;
  const brokers = place.brokers ?? brokersDefault;
  const index = steps.findIndex((s) => s.n === place.step);
  const step = index < 0 ? undefined : steps[index];
  const activeFragments = useMemo(() => new Set(step?.path.map((p) => p.fragment)), [step]);
  const { shortcuts } = usePreferences();
  const reducedMotion = useReducedMotion();
  const { presenting, fitted } = usePresent();
  const { narrows } = useAssistant();
  const name = useCallback((id: string) => workspace.name(id), [workspace]);
  const layout = useMemo(() => layoutSequence(view, { name, brokers }), [view, name, brokers]);
  // As in App: a Tour's board takes the canvas's foot, so starting or closing one refits (the charts remount on this key).
  const chartKey = `${view.id}|${brokers ? "brokers" : "direct"}|${place.graph ? "graph" : "sequence"}|${place.tour ? "tour" : ""}|${presenting ? "present" : ""}`;
  // A fullscreen change refits without a remount, which would drop the focus from a Step.
  // The Assistant's drawer narrows the canvas in place, so opening or closing it refits like fullscreen does.
  const fitKey = `${chartKey}|${fitted}|${narrows && !presenting ? "assistant" : ""}`;
  const [settled, setSettled] = useState<string>();
  const [exportFailure, runExport] = useExport(view.id);

  const select = useCallback((n: number | null) => go({ ...place, step: n }, { replace: true }), [place]);
  const selectAt = useCallback((i: number) => select(steps[Math.max(0, Math.min(steps.length - 1, i))]?.n ?? null), [select, steps]);
  const next = useCallback(() => selectAt(index < 0 ? 0 : index + 1), [selectAt, index]);
  const previous = useCallback(() => selectAt(index < 0 ? 0 : index - 1), [selectAt, index]);

  const play = useCallback(() => {
    if (playing) return setPlaying(false);
    if (index < 0 || index === steps.length - 1) selectAt(0);
    setPlaying(steps.length > 1);
  }, [playing, setPlaying, index, steps.length, selectAt]);

  // Presenting has no Panel to close, so a click on empty canvas clears the Step, and playback with it.
  const onPaneClick = presenting
    ? () => {
        setPlaying(false);
        onClearStep();
      }
    : undefined;

  // While playing, each Step stays about PLAY_MS; playback stops on the last one.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      const at = index + 1;
      selectAt(at);
      if (at >= steps.length - 1) setPlaying(false);
    }, PLAY_MS);
    return () => window.clearTimeout(timer);
  }, [playing, setPlaying, index, steps.length, selectAt]);

  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      if (isField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      // A scrolling box with focus, such as the Stop's note, keeps ↑ and ↓ for scrolling.
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.target instanceof Element && e.target.closest("[data-scrolls]")) return;
      // Space presses a focused control instead.
      if (e.key === " " && e.target instanceof Element && e.target.closest("button, a, summary")) return;
      if (e.key === " ") play();
      else if ((e.key === "j" && shortcuts) || e.key === "ArrowDown") next();
      else if ((e.key === "k" && shortcuts) || e.key === "ArrowUp") previous();
      // Escape stops playback, unless an open menu claimed it (preventDefault, in the capture phase); the shell's handler takes the Panel Back a level.
      else if (e.key === "Escape") {
        if (!e.defaultPrevented) setPlaying(false);
        return;
      }
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, setPlaying, play, next, previous, shortcuts]);

  const ready = settled === fitKey;
  return (
    <>
      {plate({
        modeTools: (
          <>
            <button type="button" className="arc-tool arc-mode-tool" aria-pressed={brokers} onClick={() => go({ ...place, brokers: !brokers === brokersDefault ? null : !brokers }, { replace: true })}>
              Show brokers
            </button>
            <div className="arc-segmented arc-mode-tool" role="group" aria-label="Chart">
              {(["Sequence", "Graph"] as const).map((mode) => (
                <button key={mode} type="button" aria-pressed={(mode === "Graph") === place.graph} onClick={() => go({ ...place, graph: mode === "Graph" }, { replace: true })}>
                  {mode}
                </button>
              ))}
            </div>
          </>
        ),
        strip: (
          <div className="arc-transport-buttons" role="group" aria-label="Step controls">
            <button type="button" aria-label="First Step" onClick={() => selectAt(0)}>
              <Icon name="first" />
            </button>
            <button type="button" aria-label="Previous Step" onClick={previous}>
              <Icon name="previous" />
            </button>
            <button type="button" className="arc-play" aria-label={playing ? "Pause" : "Play"} onClick={play}>
              <Icon name={playing ? "pause" : "play"} />
            </button>
            <button type="button" aria-label="Next Step" onClick={next}>
              <Icon name="next" />
            </button>
            <p className="arc-transport-count" aria-live="polite">
              {step ? `Step ${step.n} of ${steps.length}${step.path.length > 0 ? `, in ${fragmentTrail(view, step).at(-1)}` : ""}` : `${steps.length} Steps`}
            </p>
            <div className="arc-progress" role="group" aria-label="Progress">
              <span className="arc-progress-fill" style={{ transform: `scaleX(${steps.length === 0 ? 0 : (index + 1) / steps.length})` }} />
              {steps.map((s) => (
                <button key={s.n} type="button" className="arc-tick" aria-label={`Go to Step ${s.n}`} aria-current={s.n === step?.n ? "step" : undefined} onClick={() => select(s.n)} />
              ))}
            </div>
          </div>
        ),
        onExport: (_, format) => runExport(sequencePicture(workspace, view, brokers, format), fileName(view.id, format)),
      })}
      {exportFailure}
      <div className="arc-dynamic">
        <section className="arc-dyn-main" aria-label="Chart">
          <div className="arc-canvas" data-canvas data-state={ready ? "ready" : "busy"}>
            {place.graph ? (
              <StepGraph key={chartKey} workspace={workspace} view={view} brokers={brokers} fitKey={fitKey} selected={step?.n ?? null} onSelect={select} onPaneClick={onPaneClick} onSettled={setSettled} />
            ) : (
              <SequenceChart
                key={chartKey}
                workspace={workspace}
                layout={layout}
                fitKey={fitKey}
                selected={step?.n ?? null}
                activeFragments={activeFragments}
                playing={playing}
                reducedMotion={reducedMotion}
                onSelect={select}
                onPaneClick={onPaneClick}
                onSettled={setSettled}
              />
            )}
            {panel}
          </div>
        </section>
      </div>
    </>
  );
}

const KIND_NAME: Record<ResolvedStep["kind"], string> = { call: "Call", return: "Return", event: "Event" };

interface StepContentProps {
  workspace: Workspace;
  view: ResolvedDynamicView;
  step: ResolvedStep;
  /** Shows one end of the Step in the Panel, a level above the Step. */
  onSelectElement: (id: string) => void;
  /** Opens a Generated View showing both ends of a Step's Relationship. */
  onOpenStepView: (view: string, step: ResolvedStep) => void;
  links: PanelLinks;
}

/** The selected Step in the Panel: what happens, its two ends, its Relationship, and where else it shows. */
export function stepContent({ workspace, view, step, onSelectElement, onOpenStepView, links: { onOpenView } }: StepContentProps): PanelContent {
  const r = step.relationship;
  const owner = workspace.byId.get(r.from)?.owner;
  const team = owner ? workspace.teams.get(owner) : undefined;
  const others = dynamicViewsUsing(workspace.bundle, step.relationship).filter((v) => v.id !== view.id);
  const end = (id: string) => (
    <button type="button" className="arc-link" data-element={id} onClick={() => onSelectElement(id)}>
      {workspace.name(id)}
    </button>
  );
  return {
    name: `Step ${step.n}`,
    kind: KIND_NAME[step.kind],
    body: (
      <div className="arc-panel-body">
        {step.summary && <p className="arc-summary">{step.summary}</p>}
        {step.fullDescription && (
          <section className="arc-markdown arc-description" role="region" aria-label="Description">
            <Markdown source={step.fullDescription} shift={3} />
          </section>
        )}
        {!step.summary && !step.fullDescription && <p className="arc-description">{step.description}</p>}
        <p className="arc-outline-ends">
          {end(step.from)} <Glyph style={messageStyle(step)} /> {end(step.to)}
        </p>
        {step.note && <p className="arc-note">{step.note}</p>}
        {step.path.length > 0 && (
          <p className="arc-step-fragment" data-step-fragment>
            In {fragmentTrail(view, step).join(" › ")}
          </p>
        )}
        <h3>Relationship</h3>
        <dl className="arc-facts">
          <dt>Id</dt>
          <dd>
            <code>{r.id ?? `${r.from} → ${r.to}`}</code>
          </dd>
          {r.summary && (
            <>
              <dt>Summary</dt>
              <dd>{r.summary}</dd>
            </>
          )}
          {r.description && (
            <>
              <dt>Description</dt>
              <dd>
                <Markdown source={r.description} shift={3} />
              </dd>
            </>
          )}
          <dt>Interaction</dt>
          <dd>{r.interaction}</dd>
          {r.technology && (
            <>
              <dt>Technology</dt>
              <dd>{r.technology}</dd>
            </>
          )}
          {r.via && (
            <>
              <dt>Via</dt>
              <dd>
                {workspace.name(r.via)}
                {r.channel && ` · ${r.channel}`}
              </dd>
            </>
          )}
          {owner && (
            <>
              <dt>Owner</dt>
              <dd>
                <span className="arc-owner-code arc-code-tile" style={{ "--team": team?.color } as CSSProperties}>
                  {team?.code}
                </span>{" "}
                {workspace.name(owner)}
              </dd>
            </>
          )}
        </dl>
        <h3 id="arc-open-in">Open in</h3>
        <ul className="arc-view-links" aria-labelledby="arc-open-in">
          {stepViews(workspace.bundle, step).map((v) => (
            <li key={v}>
              <button type="button" className="arc-link" onClick={() => onOpenStepView(v, step)}>
                {workspace.title(v) ?? v}
              </button>
            </li>
          ))}
        </ul>
        {others.length > 0 && (
          <>
            <h3 id="arc-also-in">Also in</h3>
            <ul className="arc-view-links" aria-labelledby="arc-also-in">
              {others.map((v) => (
                <li key={v.id}>
                  <button type="button" className="arc-link" onClick={() => onOpenView(v.id)}>
                    {v.title}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    ),
  };
}

/** The Panel's base content on a Dynamic View (ADR 0014): the View, its participants and its numbered Steps. */
export function walkthroughContent({ workspace, view, onSelectStep }: { workspace: Workspace; view: ResolvedDynamicView; onSelectStep: (n: number) => void }): PanelContent {
  return { name: view.title, kind: "Dynamic View", body: <Walkthrough workspace={workspace} view={view} onSelectStep={onSelectStep} /> };
}

function Walkthrough({ workspace, view, onSelectStep }: { workspace: Workspace; view: ResolvedDynamicView; onSelectStep: (n: number) => void }) {
  const { summary, description } = workspace.texts(view.id);
  const { shortcuts } = usePreferences();
  return (
    <div className="arc-panel-body">
      {summary && <p className="arc-summary">{summary}</p>}
      {description && (
        <section className="arc-markdown arc-description" role="region" aria-label="Description">
          <Markdown source={description} shift={2} />
        </section>
      )}
      <p className="arc-muted">
        {view.steps.length} Steps across {view.participants.length} participants. Press Space to play, {shortcuts ? "J and K" : "the up and down arrows"} to step, Esc to clear.
      </p>
      <ol className="arc-outline" aria-label="Steps">
        {view.steps.map((s) => (
          <li key={s.n}>
            <button type="button" data-step={s.n} onClick={() => onSelectStep(s.n)}>
              <span className="arc-outline-n">{s.n}</span>
              <span className="arc-outline-text">
                <span className="arc-outline-label">{s.description}</span>
                <span className="arc-outline-ends">
                  {workspace.name(s.from)} <Glyph style={messageStyle(s)} /> {workspace.name(s.to)}
                </span>
                {s.path.length > 0 && <span className="arc-outline-fragment">{fragmentTrail(view, s).join(" › ")}</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <h3 id="arc-participants">Participants</h3>
      <ul aria-labelledby="arc-participants">
        {view.participants.map((p) => (
          <li key={p}>{workspace.name(p)}</li>
        ))}
      </ul>
    </div>
  );
}
