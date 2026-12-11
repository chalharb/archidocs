import { Panel } from "@xyflow/react";
import { MESSAGE_STYLES, type MessageStyle } from "../../src/render/sequence.ts";
import { KeyFrame } from "./KeyFrame.tsx";

/** A message style's arrow; `decorative` where the style is already written beside it, as in the Key. */
export function Glyph({ style, decorative = false }: { style: MessageStyle; decorative?: boolean }) {
  return decorative ? <span className={`arc-glyph arc-step-${style}`} aria-hidden="true" /> : <span className={`arc-glyph arc-step-${style}`} aria-label={MESSAGE_STYLES[style]} role="img" />;
}

/** The Dynamic View canvases' Key, bottom-left like every canvas's: the message styles and the Fragment frame. */
export function DynamicKey() {
  return (
    <Panel position="bottom-left" className="arc-key-panel">
      <KeyFrame>
        <ul className="arc-legend" aria-label="Messages">
          {(Object.keys(MESSAGE_STYLES) as MessageStyle[]).map((s) => (
            <li key={s}>
              <Glyph style={s} decorative /> {MESSAGE_STYLES[s]}
            </li>
          ))}
          <li>
            <span className="arc-legend-bar" aria-hidden="true" /> Busy with a sync call
          </li>
          <li>
            <span className="arc-legend-frame" aria-hidden="true" /> Fragment: a tagged frame around the Steps it covers
          </li>
        </ul>
      </KeyFrame>
    </Panel>
  );
}
