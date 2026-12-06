import { useEffect, useState } from "react";
import type { ResolvedView } from "../../src/core/views/index.ts";
import type { Direction, Layout } from "../../src/render/layout.ts";

export interface LayoutRequest {
  request: number;
  view: ResolvedView;
  /** Overrides the View's own direction. */
  direction?: Direction;
}

export type LayoutReply = { request: number; layout: Layout } | { request: number; error: string };

let worker: Worker | undefined;
let next = 0;
const pending = new Map<number, (reply: LayoutReply) => void>();

/** Answers every waiting request with `error` and drops the worker, so the next Layout starts a fresh one. */
function failWorker(error: string) {
  worker?.terminate();
  worker = undefined;
  for (const [request, resolve] of pending) resolve({ request, error });
  pending.clear();
}

/** Lays out a View in the shared layout worker, with the same `layoutView` that `archidocs export` runs. */
export function layoutInWorker(view: ResolvedView, direction?: Direction): Promise<LayoutReply> {
  if (!worker) {
    const made = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
    worker = made;
    made.onmessage = (event: MessageEvent<LayoutReply>) => {
      pending.get(event.data.request)?.(event.data);
      pending.delete(event.data.request);
    };
    // A late event from a worker already replaced must not fail its successor's requests.
    made.onerror = (event) => worker === made && failWorker(event.message || "the layout worker failed to load");
    made.onmessageerror = () => worker === made && failWorker("the layout worker sent a reply that couldn't be read");
  }
  const request = ++next;
  return new Promise((resolve) => {
    pending.set(request, resolve);
    worker!.postMessage({ request, view, direction } satisfies LayoutRequest);
  });
}

export interface LaidOut {
  view: ResolvedView;
  layout: Layout;
}

/** The latest View's Layout, in `direction` or else the View's own; an older request finishing late never replaces a newer one. */
export function useLayout(view: ResolvedView | undefined, direction?: Direction): { laidOut: LaidOut | undefined; error: string | undefined } {
  const [state, setState] = useState<{ laidOut?: LaidOut; error?: string }>({});
  useEffect(() => {
    if (!view) return;
    let current = true;
    void layoutInWorker(view, direction).then((reply) => {
      if (!current) return;
      setState("layout" in reply ? { laidOut: { view, layout: reply.layout } } : { error: reply.error });
    });
    return () => {
      current = false;
    };
  }, [view, direction]);
  return { laidOut: state.laidOut, error: state.error };
}
