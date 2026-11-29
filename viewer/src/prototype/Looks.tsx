// PROTOTYPE (#231), throwaway: the Shapes, Cards and Everything boxes, the labelled edge every look draws, and the switch bar.
import { Handle, Position, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react";
import { memo, type CSSProperties } from "react";
import { instancesChip } from "../../../src/core/views/index.ts";
import type { BoxData, RouteData } from "../Canvas.tsx";
import { Icon, type IconName } from "../Icon.tsx";
import { EDGE_HOVER, ENGINES, LABEL_LINE, labelLines, labelSize, LOOKS, PROTO } from "./proto.ts";
import { techIcon } from "./tech-icons.ts";
import "./proto.css";

const look = PROTO?.look ?? "control";

/** Two letters for a technology, standing in for its logo. */
const monogram = (tech: string) => tech.replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || tech.slice(0, 2);

function Silhouette({ kind, w, h }: { kind: string; w: number; h: number }) {
  const e = 11;
  const shape =
    kind === "person" ? (
      <>
        <circle cx={w / 2} cy={20} r={17} />
        <rect x={3} y={42} width={w - 6} height={h - 45} rx={20} />
      </>
    ) : kind === "datastore" ? (
      <>
        <path d={`M2 ${e} A${w / 2 - 2} ${e} 0 0 1 ${w - 2} ${e} V${h - e} A${w / 2 - 2} ${e} 0 0 1 2 ${h - e} Z`} />
        <path d={`M2 ${e} A${w / 2 - 2} ${e} 0 0 0 ${w - 2} ${e}`} fill="none" />
      </>
    ) : kind === "broker" ? (
      <>
        <path d={`M${e + 2} 2 H${w - e - 2} A${e} ${h / 2 - 2} 0 0 1 ${w - e - 2} ${h - 2} H${e + 2} A${e} ${h / 2 - 2} 0 0 1 ${e + 2} 2 Z`} />
        <ellipse cx={w - e - 2} cy={h / 2} rx={e} ry={h / 2 - 2} fill="none" />
      </>
    ) : (
      <rect x={1.5} y={1.5} width={w - 3} height={h - 3} rx={kind === "system" ? 14 : 8} />
    );
  return (
    <svg className="proto-shape" width={w} height={h} aria-hidden="true">
      {shape}
    </svg>
  );
}

export const ProtoBox = memo(function ProtoBox({ data, selected, width = 0, height = 0 }: NodeProps<Node<BoxData>>) {
  const { node, type, team, container, toggle, onToggle, element, adrs, mark, hover } = data;
  const kind = type ?? node.kind;
  const technology = element && "technology" in element ? (element.technology ?? null) : null;
  const logo = techIcon(technology ?? undefined, element?.metadata?.icon);
  const description = element?.description ?? "";
  const links = element?.links ?? [];
  const chip = node.instances === undefined ? undefined : instancesChip(node.instances);
  const dim = hover === "faded" || (mark !== undefined && !mark.hit);
  const classes = ["proto-node", `proto-${look}`, `proto-k-${kind}`, container ? "proto-container" : "", node.external ? "proto-external" : "", selected ? "proto-selected" : "", dim ? "proto-dim" : "", hover === "end" ? "proto-end" : ""];
  const teamTag = team && (
    <span className="proto-team" title={`Owner: ${team.code}`}>
      {team.code}
    </span>
  );
  const toggleButton = toggle && (
    <button
      type="button"
      className="proto-toggle nodrag nopan"
      aria-label={`${toggle === "expand" ? "Expand" : "Collapse"} ${node.name}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(node.id, toggle === "expand");
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Icon name={toggle === "expand" ? "plus" : "minus"} />
    </button>
  );
  const facts = (
    <>
      {description && <p className="proto-desc">{description}</p>}
      {links.map((l) => (
        <div key={l.url} className="proto-fact">
          ↗ {l.label ?? l.url}
        </div>
      ))}
      {(adrs > 0 || chip) && (
        <div className="proto-fact">
          {adrs > 0 && `${adrs} ADR${adrs === 1 ? "" : "s"}`}
          {adrs > 0 && chip && " · "}
          {chip && `${chip} instances`}
        </div>
      )}
    </>
  );
  const body = container ? (
    <div className="proto-chead">
      {toggleButton}
      <Icon name={kind as IconName} />
      <b>{node.name}</b>
      {technology && <small>{technology}</small>}
      {teamTag}
    </div>
  ) : look === "shapes" ? (
    <>
      <Silhouette kind={kind} w={width} h={height} />
      <div className="proto-shape-label">
        <b>{node.name}</b>
        {technology && <small>{technology}</small>}
      </div>
      {toggleButton}
    </>
  ) : (
    <>
      <div className="proto-band" />
      <div className="proto-card-head">
        {technology ? (
          <span className={logo ? "proto-tech-tile proto-logo" : "proto-tech-tile"} title={logo ? `${logo.title} (${technology})` : technology}>
            {logo ? (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d={logo.path} fill={`#${logo.hex}`} />
              </svg>
            ) : (
              monogram(technology)
            )}
          </span>
        ) : (
          <span className="proto-tech-tile proto-kind-tile">
            <Icon name={kind as IconName} />
          </span>
        )}
        <div className="proto-card-name">
          <b>{node.name}</b>
          <small>{technology ?? (node.external ? "External" : "")}</small>
        </div>
        {toggleButton}
      </div>
      <div className="proto-card-foot">
        {teamTag}
        {chip && <span className="proto-chip">{chip}</span>}
        {adrs > 0 && <span className="proto-chip">{adrs} ADR</span>}
      </div>
      {look === "everything" && <div className="proto-all">{facts}</div>}
    </>
  );
  const more = !container && look !== "everything" && (description || links.length > 0 || adrs > 0 || chip) && <div className="proto-more">{facts}</div>;
  return (
    <div className={classes.filter(Boolean).join(" ")} style={team ? ({ "--team": team.color } as CSSProperties) : undefined} data-node={node.id} data-parent={node.parent ?? ""} title={container ? node.name : undefined}>
      <Handle type="target" position={Position.Left} isConnectable={false} className="arc-handle" />
      <Handle type="source" position={Position.Right} isConnectable={false} className="arc-handle" />
      {body}
      {more}
    </div>
  );
});

type Point = { x: number; y: number };
const r = (n: number) => Math.round(n * 10) / 10;
const straight = (p: Point[]) => p.map((q, i) => `${i === 0 ? "M" : "L"}${r(q.x)} ${r(q.y)}`).join(" ");
/** Rounds every bend: straight to each segment's middle, a quadratic curve through the corner. */
function curved(p: Point[]): string {
  if (p.length < 3) return straight(p);
  let d = `M${r(p[0]!.x)} ${r(p[0]!.y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const mid = { x: (p[i]!.x + p[i + 1]!.x) / 2, y: (p[i]!.y + p[i + 1]!.y) / 2 };
    d += ` Q${r(p[i]!.x)} ${r(p[i]!.y)} ${r(mid.x)} ${r(mid.y)}`;
  }
  const last = p.at(-1)!;
  return `${d} L${r(last.x)} ${r(last.y)}`;
}

/** Today's layout keeps no room for a label: it sits on the middle of the route's longest run. */
function longestMiddle(p: Point[]): Point {
  let best = { x: p[0]?.x ?? 0, y: p[0]?.y ?? 0 };
  let longest = -1;
  for (let i = 0; i < p.length - 1; i++) {
    const length = Math.abs(p[i + 1]!.x - p[i]!.x) + Math.abs(p[i + 1]!.y - p[i]!.y);
    if (length > longest) [longest, best] = [length, { x: (p[i]!.x + p[i + 1]!.x) / 2, y: (p[i]!.y + p[i + 1]!.y) / 2 }];
  }
  return best;
}

export function ProtoRoute({ data, markerEnd }: EdgeProps<Edge<RouteData>>) {
  const { points, relationships, label, from, to, faded, lit, picked, tooltip, onHover } = data!;
  const current = PROTO?.engine === "current";
  const d = !current && (look === "cards" || look === "everything") ? curved(points) : straight(points);
  const event = relationships.length > 0 && relationships.every((x) => x.interaction === "async");
  const lines = labelLines(relationships, look);
  const size = labelSize(lines);
  const at = label ?? longestMiddle(points);
  const dim = !picked && (lit === undefined ? faded : !lit);
  const top = at.y - size.height / 2 + 3;
  return (
    <g className={["proto-edge", dim ? "proto-dim" : "", lit ? "proto-lit" : ""].filter(Boolean).join(" ")}>
      <path className={["arc-edge", event ? "proto-event" : "", picked ? "arc-edge-picked" : ""].filter(Boolean).join(" ")} d={d} markerEnd={markerEnd} fill="none" data-edge-from={from} data-edge-to={to} />
      <path className="arc-edge-hit" d={d} data-edge-hit={`${from}>${to}`} onMouseEnter={() => onHover(`${from}>${to}`, true)} onMouseLeave={() => onHover(`${from}>${to}`, false)}>
        <title>{tooltip}</title>
      </path>
      <g className="proto-label" data-edge-hit={`${from}>${to}`} onMouseEnter={() => onHover(`${from}>${to}`, true)} onMouseLeave={() => onHover(`${from}>${to}`, false)}>
        <title>{tooltip}</title>
        <rect x={at.x - size.width / 2} y={at.y - size.height / 2} width={size.width} height={size.height} rx={3} />
        <text textAnchor="middle">
          {lines.map((l, i) => (
            <tspan key={i} x={at.x} y={top + (i + 1) * LABEL_LINE - 3} className={l.small ? "proto-small" : undefined}>
              {l.text}
            </tspan>
          ))}
        </text>
      </g>
    </g>
  );
}

/** The floating switch bar. A switch reloads the page with new search params; the place, in the hash, stays. */
export function ProtoBar() {
  const go = (key: "look" | "engine" | "hover" | null, value?: string) => {
    const p = new URLSearchParams(window.location.search);
    if (key === null) {
      p.delete("look");
      p.delete("engine");
    } else {
      p.set("look", PROTO?.look ?? "control");
      p.set("engine", PROTO?.engine ?? "current");
      p.set(key, value!);
    }
    window.location.assign(`?${p.toString()}${window.location.hash}`);
  };
  return (
    <div className="proto-bar" role="toolbar" aria-label="Prototype 231">
      <strong>PROTOTYPE #231</strong>
      <span>Look</span>
      {LOOKS.map((l) => (
        <button key={l} type="button" aria-pressed={PROTO?.look === l} onClick={() => go("look", l)}>
          {l}
        </button>
      ))}
      <span>Engine</span>
      {ENGINES.map((e) => (
        <button key={e} type="button" aria-pressed={PROTO?.engine === e} onClick={() => go("engine", e)}>
          {e}
        </button>
      ))}
      <span>Edge hover</span>
      {(["on", "off"] as const).map((v) => (
        <button key={v} type="button" disabled={!PROTO} aria-pressed={PROTO !== undefined && EDGE_HOVER === (v === "on")} onClick={() => go("hover", v)} title={v === "on" ? "Light an edge when the pointer is on it or its label" : "Hovering an edge does nothing"}>
          {v}
        </button>
      ))}
      <button type="button" className="proto-exit" aria-pressed={!PROTO} onClick={() => go(null)} title="Today's viewer, no prototype">
        {PROTO ? "Exit prototype" : "Prototype is off"}
      </button>
    </div>
  );
}
