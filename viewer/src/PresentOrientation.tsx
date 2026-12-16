import { useEffect, useState } from "react";
import { usePresent } from "./present.ts";

const NAME_MS = 3000;

interface OrientationProps {
  /** The View on screen; a change of it, or entering the mode, shows the name. */
  view: string;
  name: string | undefined;
  /** The past Revision and the Compare on screen, in the normal viewer's words; absent when not shown. */
  at: string | undefined;
  compare: string | undefined;
}

/**
 * The top-right corner while presenting, for the audience: the View's name for 3 seconds whenever the View changes
 * (and on entering, or once another Revision has loaded), and a tag for as long as a past Revision or a Compare is on screen.
 * The region is always there, so a screen reader announces the name when it is added; the page title changes silently.
 */
export function PresentOrientation({ view, name, at, compare }: OrientationProps) {
  const { presenting } = usePresent();
  // Its 3 seconds start again with each View and each entering of the mode.
  const [clock, setClock] = useState({ view, over: false });
  if (clock.view !== view || (!presenting && clock.over)) setClock({ view, over: false });
  const shown = presenting && name !== undefined && !clock.over;
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setClock({ view, over: true }), NAME_MS);
    return () => clearTimeout(timer);
  }, [shown, view]);
  if (!presenting) return null;
  return (
    <div className="arc-present-orient">
      <p role="status" aria-label="View">
        {shown && <span>{name}</span>}
      </p>
      {(at || compare) && (
        <p role="note" aria-label="Time">
          {at && <span>{at}</span>}
          {compare && <span>{compare}</span>}
        </p>
      )}
    </div>
  );
}
