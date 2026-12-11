import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { PanelResizer } from "./panel-width.tsx";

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
  body: ReactNode;
}

interface PanelProps {
  content: PanelContent;
  /** The `data-testid` of the canvas node or edge the content describes: focus returns there when the Panel closes; none for an ADR opened by its own link. */
  selection?: string;
  /** Slot before the content, for "← Back to {item}". */
  back?: ReactNode;
  onClose: () => void;
}

/** The one Panel on the right (ADR 0014): one landmark, header, close button and resize handle for every kind of content. */
export function Panel({ content, selection, back, onClose }: PanelProps) {
  const aside = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<string | undefined>(selection);

  useEffect(() => {
    returnTo.current = selection;
    heading.current?.focus();
  }, [selection, content.id]);
  // Layout cleanup runs while the Panel is still in the document, so it can tell whether focus was inside.
  useLayoutEffect(
    () => () => {
      if (returnTo.current && aside.current?.contains(document.activeElement)) document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(returnTo.current)}"]`)?.focus();
    },
    [],
  );

  return (
    <aside ref={aside} className="arc-panel" aria-label="Panel">
      <PanelResizer />
      {back}
      <header className="arc-panel-head">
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
        </div>
        <button type="button" className="arc-flyout-close" aria-label={`Close ${content.name}`} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {content.body}
    </aside>
  );
}
