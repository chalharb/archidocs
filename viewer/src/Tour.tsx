import { useEffect, useRef, type KeyboardEvent } from "react";
import { formatPlace, parsePlace, type Place } from "../../src/place/index.ts";
import type { BundleTour } from "../../src/schema/bundle.ts";
import { go } from "./history.ts";
import { Markdown } from "./markdown.tsx";
import { Close } from "./Rail.tsx";
import type { Workspace } from "./workspace.ts";

/** The place Stop `n` (from 1) of a Tour opens, the Tour playing on it; `at` and `vs` carry over unless the Stop sets its own. */
export function stopPlace(tour: BundleTour, n: number, from: Pick<Place, "at" | "vs">): Place {
  const place = parsePlace(tour.stops[n - 1]!.place);
  return { ...place, at: place.at ?? from.at, vs: place.vs ?? from.vs, tour: { id: tour.id, stop: n } };
}

/**
 * The Tour player: a card over the canvas with the Stop's title and note,
 * "Stop n of m", Back, Next and Close. The arrow keys move between Stops
 * while focus is in the card; it keeps focus as the reader moves on.
 */
export function TourCard({ workspace, place }: { workspace: Workspace; place: Place }) {
  const card = useRef<HTMLElement>(null);
  const playing = place.tour;
  const tour = playing && workspace.bundle.tours.find((t) => t.id === playing.id);
  const n = tour ? Math.min(playing.stop, tour.stops.length) : 0;

  // A Tour just started takes focus, so the keys work from the first Stop.
  useEffect(() => {
    if (playing?.id) card.current?.focus();
  }, [playing?.id]);

  if (!playing) return null;
  // Focus goes back to the Views button, where Tours start, rather than to `<body>` with the card.
  const close = () => {
    go({ ...place, tour: null });
    document.querySelector<HTMLElement>('.arc-rail-button[aria-label="Views"]')?.focus();
  };
  if (!tour) {
    return (
      <section ref={card} className="arc-tour" aria-label="Tour" tabIndex={-1} data-keeps-focus>
        <header className="arc-tour-head">
          <span className="arc-tour-kind">Tour</span>
          <span className="arc-tour-title">No Tour {playing.id} here</span>
          <Close onClose={close} />
        </header>
      </section>
    );
  }
  const stop = tour.stops[n - 1]!;
  const here = stopPlace(tour, n, place);
  const away = formatPlace({ ...place, tour: null }) !== formatPlace({ ...here, tour: null });
  const move = (to: number) => go(stopPlace(tour, to, place));
  const last = n === tour.stops.length;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight" && !last) move(n + 1);
    else if (e.key === "ArrowLeft" && n > 1) move(n - 1);
    else return;
    e.preventDefault();
  };

  return (
    <section ref={card} className="arc-tour" aria-label={`Tour: ${tour.title}`} tabIndex={-1} onKeyDown={onKeyDown} data-keeps-focus>
      <header className="arc-tour-head">
        <span className="arc-tour-kind">Tour</span>
        <span className="arc-tour-title">{tour.title}</span>
        <Close onClose={close} />
      </header>
      <div className="arc-tour-body" aria-live="polite">
        <p className="arc-tour-count">
          Stop {n} of {tour.stops.length}
        </p>
        <h2>{stop.title ?? workspace.title(here.view) ?? here.view}</h2>
        <div className="arc-markdown">
          <Markdown source={stop.say} shift={2} />
        </div>
        {away && (
          <p className="arc-tour-away">
            <a href={formatPlace(here)}>Back to this Stop</a>
          </p>
        )}
      </div>
      <footer className="arc-tour-foot">
        <button type="button" className="arc-tool" disabled={n === 1} onClick={() => move(n - 1)}>
          Back
        </button>
        <button type="button" className="arc-tool arc-tour-next" onClick={() => (last ? close() : move(n + 1))}>
          {last ? "Finish" : "Next"}
        </button>
      </footer>
    </section>
  );
}
