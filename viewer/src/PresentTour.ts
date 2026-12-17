import { useEffect, useState } from "react";
import type { ResolvedDynamicView } from "../../src/core/views/index.ts";
import { formatPlace, type Place } from "../../src/place/index.ts";
import { isField } from "./field.ts";
import { go } from "./history.ts";
import { playingTour, stopName, stopPlace } from "./Tour.tsx";
import type { Workspace } from "./workspace.ts";

/** What presenting moves through: the Stops of the Tour playing, else the Steps of a Dynamic View. */
export interface PresentTour {
  /** "Stop 2 / 6" or "Step 3 / 9", for the controls' first row. */
  label: string;
  canBack: boolean;
  canNext: boolean;
  back: () => void;
  next: () => void;
  /** The Tour's Stop, for the caption; absent when moving through Steps. */
  stop?: { n: number; total: number; title: string };
  /** Set when the reader has left the Stop's Place: goes back to it. */
  returnToStop?: () => void;
  /** The Stop's note, and whether the reader has asked for it at this Stop. */
  note?: { text: string; shown: boolean; toggle: () => void };
}

/**
 * Stops and Steps for the presenter, from the same Place and `go` the Tour board and the Dynamic plate use.
 * The note is hidden again whenever the Stop changes, a Stop already seen included, and when presenting ends.
 * Details covers the note: while it is open (`closeDetails` is given) the note is not shown, and asking for it closes Details.
 */
export function usePresentTour(workspace: Workspace, place: Place, dynamic: ResolvedDynamicView | undefined, presenting: boolean, stopPlaying: () => void, closeDetails: (() => void) | undefined): PresentTour | undefined {
  const playing = playingTour(workspace, place);
  const stopKey = presenting && playing ? `${playing.tour.id}:${playing.n}` : null;
  const [noted, setNoted] = useState<{ key: string | null; shown: boolean }>({ key: stopKey, shown: false });
  if (noted.key !== stopKey) setNoted({ key: stopKey, shown: false });
  const noteShown = noted.shown && !closeDetails;

  if (playing) {
    const { tour, n } = playing;
    const total = tour.stops.length;
    const here = stopPlace(tour, n, place);
    const move = (to: number) => go(stopPlace(tour, to, place));
    return {
      label: `Stop ${n} / ${total}`,
      canBack: n > 1,
      canNext: n < total,
      back: () => move(n - 1),
      next: () => move(n + 1),
      stop: { n, total, title: stopName(workspace, tour, n, place) },
      returnToStop: formatPlace({ ...place, tour: null }) === formatPlace({ ...here, tour: null }) ? undefined : () => (stopPlaying(), go(here)),
      note: {
        text: tour.stops[n - 1]!.say,
        shown: noteShown,
        toggle: () => {
          setNoted({ key: stopKey, shown: !noteShown });
          closeDetails?.();
        },
      },
    };
  }
  if (!dynamic) return undefined;
  const { steps } = dynamic;
  const index = steps.findIndex((s) => s.n === place.step);
  const select = (i: number) => go({ ...place, step: steps[i]!.n }, { replace: true });
  return {
    label: index < 0 ? `${steps.length} Steps` : `Step ${steps[index]!.n} / ${steps.length}`,
    canBack: index > 0,
    canNext: index < steps.length - 1,
    back: () => select(index - 1),
    next: () => select(index + 1),
  };
}

/** Widgets that answer to the arrow keys themselves: a tab, menu item, option or slider keeps them. */
const usesArrows = (t: EventTarget | null) => t instanceof Element && t.closest('[role="tab"],[role="menuitem"],[role="option"],[role="slider"],[role="radio"]') !== null;

/**
 * While presenting: → and Page Down go to the next Stop (or Step, on a Dynamic View with no Tour), ← and Page Up to the
 * previous. They always work. They win over panning, moving a selected node and scrolling, wherever focus is, even in the
 * note or Details, so a remote never stalls: ↑ and ↓ and Home and End scroll those. Typing in a field and a widget that
 * uses the arrows itself keep their keys. N shows the note, as the single-key shortcuts Preference allows.
 */
export function usePresentKeys(tour: PresentTour | undefined, active: boolean, shortcuts: boolean) {
  useEffect(() => {
    if (!active || !tour) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isField(e.target)) return;
      if (e.key.toLowerCase() === "n") {
        if (!shortcuts || !tour.note) return;
        e.preventDefault();
        if (!e.repeat) tour.note.toggle();
        return;
      }
      const dir = e.key === "ArrowRight" || e.key === "PageDown" ? 1 : e.key === "ArrowLeft" || e.key === "PageUp" ? -1 : 0;
      if (dir === 0 || ((e.key === "ArrowRight" || e.key === "ArrowLeft") && usesArrows(e.target))) return;
      // Captured, so a node's own arrow handling and the canvas's panning never see the key.
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (dir > 0 ? tour.canNext : tour.canBack) (dir > 0 ? tour.next : tour.back)();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, tour, shortcuts]);
}
