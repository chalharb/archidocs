# Presentation mode belongs to the tab

Presentation mode shows only the diagram, for sharing a screen on a call. Whether it is on is a state of one browser tab: it survives a reload and ends with the tab. It is never in the Place, so a presenter can paste the link into the call's chat and the other person gets the normal viewer at the same Place. It is not a Preference either, because it describes this call, not how the reader always wants the viewer.

It hides the chrome around the diagram and nothing the Place names, so it stays inside ADR 0013 (Preferences never change what a Place shows). A caption along the foot of the screen names the Element, edge or Step the Place names, and the Panel of ADR 0014 opens over the diagram on request, with the same stack.

Present goes straight to the browser's fullscreen. There the browser keeps Esc for leaving fullscreen, and leaving that way ends the presentation. F returns to the window and keeps presenting. In the window, Esc still undoes one thing at a time, and the mode comes last.

## Considered Options

- **A URL parameter**: everyone who opens the presenter's link would land in a screen with no controls, and a link would carry the sender's chrome, which ADR 0014 rules out.
- **A Preference**: the viewer would open in Presentation mode the next day, in every tab.
- **Esc in fullscreen returns to the window, still presenting**: it protects a presenter who presses Esc to close something, but it takes two presses to stop, and slide tools stop on the first.
- **Catching Esc with the Keyboard Lock API**: Esc could then close one thing at a time in fullscreen too, but Safari and Firefox don't have it, so Esc would mean different things in different browsers.
- **A slide format of its own**: a Tour is already an ordered list of Places with notes, so Presentation mode plays Tours instead.

## Consequences

In fullscreen, whatever Esc closes in the window must also close another way, or closing it ends the presentation.
