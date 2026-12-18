import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { PanelResizer } from "./panel-width.tsx";
import { isBase, type PanelLevel } from "../../src/place/index.ts";

/** Pixels a drag on the phone sheet head must travel to count as a drag, not a tap. */
const DRAG = 24;

/** Where the Panel's links go, shared by every kind of content: an Element, a View, an ADR. */
export interface PanelLinks {
  /** Focuses an Element: in the View on screen when it can show it, else in its own View. */
  onFocus: (element: string) => void;
  onOpenView: (view: string) => void;
  onOpenAdr: (adr: string) => void;
}

/** What one kind of content (Element, Deployment Target, edge, …) puts in the Panel: its header and its body. */
export interface PanelContent {
  /** The thing shown, as the heading reads and as "Close {name}" names it. */
  name: string;
  /** The heading, when it is more than the name (an edge's two end buttons). */
  heading?: ReactNode;
  kind: string;
  /** The mono id beside the kind. */
  id?: string;
  /** More of the header under the kind, such as the Element's Owner. */
  meta?: ReactNode;
  /** The thing's one-line Summary, last in the header. */
  summary?: string | null;
  body: ReactNode;
}

interface PanelProps {
  content: PanelContent;
  /** The level of the Panel's stack shown. The heading takes focus when it changes, but not for base content, which opens by itself. */
  level: PanelLevel;
  /** The `data-testid` of the canvas node or edge the content describes: focus returns there when the Panel closes; none for an ADR opened by its own link. */
  selection?: string;
  /** Slot before the content, for "← Back to {item}". */
  back?: ReactNode;
  onClose: () => void;
}

/** The one Panel on the right (ADR 0014): one landmark, header, close button and resize handle for every kind of content. */
export function Panel({ content, level, selection, back, onClose }: PanelProps) {
  const aside = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef(selection);
  // Phone only: the bottom sheet opens at half height and the head toggles it to full.
  const [full, setFull] = useState(false);
  const [sheetFor, setSheetFor] = useState(selection);
  if (sheetFor !== selection) {
    setSheetFor(selection);
    setFull(false);
  }
  const dragFrom = useRef<number | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    returnTo.current = selection;
    // A Tour's card keeps focus while its reader moves from Stop to Stop.
    if (!isBase(level) && !document.activeElement?.closest("[data-keeps-focus]")) heading.current?.focus();
  }, [selection, content.id, level]);
  // Layout cleanup runs while the Panel is still in the document, so it can tell whether focus was inside.
  useLayoutEffect(
    () => () => {
      if (returnTo.current && aside.current?.contains(document.activeElement)) document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(returnTo.current)}"]`)?.focus();
    },
    [],
  );

  const onHeadUp = (e: PointerEvent) => {
    if (dragFrom.current === null) return;
    const dy = e.clientY - dragFrom.current;
    dragFrom.current = null;
    dragged.current = Math.abs(dy) > DRAG;
    if (dragged.current) setFull(dy < 0);
  };
  const onHeadClick = (e: MouseEvent) => {
    // A drag already moved the sheet; the buttons and links in the head do their own thing.
    if (dragged.current || (e.target as HTMLElement).closest("button, a")) return void (dragged.current = false);
    setFull((f) => !f);
  };

  return (
    <aside ref={aside} className={`arc-panel${full ? " arc-panel-full" : ""}`} aria-label="Panel">
      <PanelResizer />
      <button type="button" className="arc-panel-grip" aria-expanded={full} aria-label={full ? "Collapse panel" : "Expand panel"} onClick={() => setFull(!full)} />
      {back}
      <header
        className="arc-panel-head"
        onClick={onHeadClick}
        onPointerDown={(e) => {
          // Capturing from a button would redirect its click to the head.
          if ((e.target as HTMLElement).closest("button, a")) return;
          dragFrom.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragged.current = false;
        }}
        onPointerUp={onHeadUp}
        onPointerCancel={() => (dragFrom.current = null)}
      >
        <div className="arc-panel-title">
          <h2 ref={heading} tabIndex={-1}>
            {content.heading ?? content.name}
          </h2>
          <p className="arc-panel-kind">
            {content.kind}
            {content.id && (
              <>
                {" · "}
                <code className="arc-panel-id">{content.id}</code>
              </>
            )}
          </p>
          {content.meta}
          {content.summary && <p className="arc-panel-summary">{content.summary}</p>}
        </div>
        <button type="button" className="arc-flyout-close" aria-label={`Close ${content.name}`} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {content.body}
    </aside>
  );
}
