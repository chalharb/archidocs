# message-style-five-places

**Applies to:** `src/render/sequence-svg.ts`, `viewer/src/DynamicScreen.tsx`, `viewer/src/styles/dynamic.css`, `test/render/golden/sequence-*.svg`
**What happened:** a new `MessageStyle` must be added in five places (`ARROW`, the SVG key list, `STYLE_OF`, `STYLE_NAME`, the Legend array), plus an `.arc-glyph.arc-step-<style>::after` rule for an open head, and it adds a Key entry to every sequence golden. Extends `sequence-style-mapped-twice`.
**Evidence:** chalharb/archidocs#419, commit f443a41
**Proposed home:** a deterministic check: one style table shared by the renderer and the viewer.
