import { useEffect, useMemo, useState } from "react";
import type { ResolvedView } from "../../src/core/views/index.ts";
import type { Layout } from "../../src/render/layout.ts";
import type { Flow } from "../../src/schema/bundle.ts";
import { flowPlan, isMoving, PULSE_SIZES, speedOf, type FlowPlan, type Moving } from "./flow.ts";
import { useReducedMotion } from "./motion.ts";

export interface EdgeMotion {
  /** The edge under the pointer: it draws last, over the others. */
  pointedId: string | null;
  /** With a flow style, the keyboard-focused edge: it draws as hovered too. */
  focusedId: string | null;
  /** The edge that lights its ends: the pointer's, else the focused one. */
  hoveredId: string | null;
  /** The flow style, while one is on. */
  moving: Moving | undefined;
  /** What moves, while a flow style is on and motion is allowed. */
  flowing: Moving | undefined;
  /** The highlighted edges and their relay legs, while a flow style is on. */
  plan: FlowPlan | undefined;
}

interface Highlighted {
  flow: Flow | undefined;
  view: ResolvedView;
  layout: Layout;
  lensed: ResolvedView | undefined;
  litEdges: ReadonlyMap<string, boolean> | undefined;
  picks: readonly string[];
  /** A Team Lens: its lit edges carry no direction, so they don't flow. */
  ring: boolean;
}

/** Which edge the pointer and the keyboard are on, and with a flow style, which edges move and how. */
export function useEdgeMotion({ flow, view, layout, lensed, litEdges, picks, ring }: Highlighted): EdgeMotion {
  const reducedMotion = useReducedMotion();
  const moving = flow && isMoving(flow) ? flow : undefined;
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  // Read from what the pointer is over, not each edge's enter and leave: the hovered edge moves to draw last, and a pointer
  // that leaves before the browser re-hits it gets no mouseleave, so the edge would stay lit.
  useEffect(() => {
    const over = (event: Event) => setPointedId((event.target as Element).closest?.(".arc-edge-hit")?.getAttribute("data-edge-hit") ?? null);
    const out = () => setPointedId(null);
    const focus = (event: Event) => setFocusedId((event.target as Element).closest?.(".react-flow__edge")?.getAttribute("data-id") ?? null);
    const blur = () => setFocusedId(null);
    document.addEventListener("mouseover", over);
    document.documentElement.addEventListener("mouseleave", out);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", blur);
    return () => {
      document.removeEventListener("mouseover", over);
      document.documentElement.removeEventListener("mouseleave", out);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", blur);
    };
  }, []);

  const picksKey = picks.join(",");
  const plan = useMemo(() => {
    if (!moving) return undefined;
    const edges = new Map(view.edges.map((e) => [`${e.from}>${e.to}`, e]));
    const sides = new Map(lensed?.nodes.map((n) => [n.id, n.mark?.side]) ?? []);
    return flowPlan(
      // A Network Connection has no direction, so it never flows.
      layout.edges.flatMap((e) => {
        const edge = edges.get(`${e.from}>${e.to}`);
        return edge?.connection ? [] : [{ ...e, twoWay: edge?.back !== undefined }];
      }),
      { picks: picksKey === "" ? [] : picksKey.split(","), lit: ring ? undefined : litEdges, sides },
      { relay: moving.relay && moving.style !== "dash", speed: speedOf(moving), tail: moving.style === "pulse" ? PULSE_SIZES[moving.pulse.size][0] : 0 },
    );
  }, [moving, view, layout, lensed, litEdges, picksKey, ring]);

  const focused = moving ? focusedId : null;
  return { pointedId, focusedId: focused, hoveredId: pointedId ?? focused, moving, flowing: reducedMotion ? undefined : moving, plan };
}
