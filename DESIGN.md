---
name: Archidocs
description: A static architecture viewer that orients like a station, with one sign plate and the generated diagram as the map behind it.
colors:
  ground: "#f3f4f1"
  paper: "#ffffff"
  ink: "#1c2633"
  muted: "#4f5966"
  faint: "#616a76"
  line: "#c4c9c1"
  rule: "#e2e4df"
  tint: "#e8eae5"
  plate: "#1c2633"
  on-plate: "#ffffff"
  plate-muted: "#c3cbd6"
  plate-line: "#48566b"
  here: "#ffc629"
  on-here: "#1c2633"
  herebg: "#fff4cc"
  edge: "#5b6573"
  edge-faint: "#80878f"
  up: "#a4461a"
  upbg: "#fbeee6"
  down: "#1d5fa8"
  downbg: "#e8f0fa"
  path: "#5b3aa8"
  pathbg: "#efeaf9"
  added: "#1f7a4d"
  removed: "#b3261e"
  changed: "#9a6200"
  note-line: "#d9a600"
  target-1: "#ebede8"
  target-2: "#e2e5df"
  target-3: "#d9ddd6"
  k-person: "#1c2633"
  k-system: "#14674b"
  k-service: "#1f5aa6"
  k-component: "#e4edf8"
  k-external: "#5d6670"
typography:
  headline:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.15
  body:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  body-strong:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.45
  plate-heading:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 800
    letterSpacing: "0.08em"
  label:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.06em"
  label-strong:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 800
    letterSpacing: "0.08em"
  mono:
    fontFamily: "Overpass Mono, ui-monospace, SF Mono, Menlo, monospace"
    fontSize: "11px"
    fontWeight: 400
  landing-display:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(42px, 5.3vw, 76px)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.025em"
  landing-headline:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(30px, 3.3vw, 46px)"
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  landing-title:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "21px"
    fontWeight: 800
    lineHeight: 1.2
  landing-lede:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.5
  landing-question:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.3
  landing-body:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.55
    fontFeature: "tnum"
  landing-small:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  landing-button:
    fontFamily: "Overpass, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.08em"
  landing-mono:
    fontFamily: "Overpass Mono, ui-monospace, SF Mono, Menlo, monospace"
    fontSize: "13px"
    fontWeight: 400
rounded:
  none: "0px"
  datastore-base: "16px"
  person-pill: "20px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
components:
  tool-button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "32px"
  tool-button-hover:
    backgroundColor: "{colors.tint}"
  tool-button-on-plate:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "32px"
  primary-button:
    backgroundColor: "{colors.on-plate}"
    textColor: "{colors.plate}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "32px"
  primary-button-hover:
    backgroundColor: "{colors.plate-muted}"
    textColor: "{colors.plate}"
  here-tile:
    backgroundColor: "{colors.here}"
    textColor: "{colors.on-here}"
    typography: "{typography.plate-heading}"
    rounded: "{rounded.none}"
    padding: "4px 10px 3px"
  team-code-tile:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label-strong}"
    rounded: "{rounded.none}"
    padding: "1px 6px 0 5px"
  location-plate:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
    padding: "8px 16px"
    height: "52px"
  rail:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    width: "64px"
  rail-button-active:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
  node:
    backgroundColor: "{colors.k-service}"
    textColor: "#ffffff"
    typography: "{typography.body-strong}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  node-component:
    backgroundColor: "{colors.k-component}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  way-in-tile:
    backgroundColor: "#ffffff"
    textColor: "{colors.k-service}"
    rounded: "{rounded.none}"
    width: "20px"
    height: "20px"
  tab-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    padding: "10px 8px 9px"
  panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    width: "340px"
  state-strip:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    padding: "8px 16px"
  map-key:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    width: "264px"
  landing-button-primary:
    backgroundColor: "{colors.on-plate}"
    textColor: "{colors.plate}"
    typography: "{typography.landing-button}"
    rounded: "{rounded.none}"
    padding: "0 18px"
    height: "44px"
  landing-button-primary-hover:
    backgroundColor: "{colors.plate-muted}"
    textColor: "{colors.plate}"
  landing-button-ghost:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
    typography: "{typography.landing-button}"
    rounded: "{rounded.none}"
    padding: "0 18px"
    height: "44px"
  asked-bar:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
    typography: "{typography.landing-question}"
    rounded: "{rounded.none}"
    padding: "16px 20px 14px"
  pane:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  pane-head:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.label-strong}"
    padding: "10px 16px 9px"
  tool-call:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.landing-mono}"
    rounded: "{rounded.none}"
    padding: "10px 12px 9px"
  tool-call-hover:
    backgroundColor: "{colors.tint}"
  tool-call-result:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.muted}"
    typography: "{typography.landing-mono}"
    padding: "12px"
  file-block:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.landing-mono}"
    rounded: "{rounded.none}"
  file-block-marked-line:
    backgroundColor: "{colors.upbg}"
  persona-table:
    textColor: "{colors.ink}"
    typography: "{typography.landing-small}"
---

# Design System: Archidocs

<!-- impeccable:design-map -->
Name: Archidocs
Colors: ground #f3f4f1, paper #ffffff, ink #1c2633, muted #4f5966, faint #616a76, line #c4c9c1, rule #e2e4df, tint #e8eae5, plate #1c2633, on-plate #ffffff, plate-muted #c3cbd6, plate-line #48566b, here #ffc629, on-here #1c2633 (+16 more in the frontmatter)
Fonts: Overpass (headline, body, body-strong, plate-heading, label, label-strong, landing-display, landing-headline, landing-title, landing-lede, landing-question, landing-body, landing-small, landing-button); Overpass Mono (mono, landing-mono)
Spacing: 1 4px, 2 8px, 3 12px, 4 16px, 5 20px, 6 24px
Radius: none 0px, datastore-base 16px, person-pill 20px
North Star: "The Wayfinding Plate"
Rules:
- The One Yellow Rule. The yellow means you-are-here and nothing else: current scope, crumb arrows, current Deployment, selection, lens origin, focus on reversed or ink fields, and the presenter's pointer ring and ink.
- The Stripe-And-Code Rule. A Team's generated colour never appears alone: it is the swatch of a code tile, never a card's edge.
- The Guide Sign Rule. A collapsed Element is a flat panel in its kind's colour (Person navy, System green, Service and Deployment blue, Component pale blue, External grey), white text, no border or rule; External carries a faint hatch. Every card has the same rows, left-aligned from the top: the kind word and Team tile, the name (16px 800), up to two lines of description (12px), and a foot band across the base tinted darker than the panel, holding the technology in mono. Readability beats compactness. Box type sizes are 16px (name), 12px (description), 10.5px (technology) and 10px (kind word, Team code), and the Two Sizes Rule governs chrome only.
- The No Decorative Greys Rule. Every neutral has a job named above.
- The Pictured Yellow Rule. On the landing page the yellow appears only as the you-are-here tile inside the pictured viewer pane.
- The Two Sizes Rule. Chrome is set in 13px and 11px only.
- (+4 more)
Elevation:
- Selection ring: 0 0 0 2px var(--ink), 0 0 0 6px var(--here)
- Lens origin ring: 0 0 0 4px var(--here)
- Team ring: 0 0 0 4px var(--team)
- Added ring: 0 0 0 3px var(--added)
Don't:
- Don't use yellow as a brand accent, hover colour, warning or emphasis.
- Don't add drop shadows or blurred elevation of any kind.
- Don't round chrome corners; radius belongs to the Person, datastore node shapes only.
- Don't show a Team by colour alone.
- Don't introduce a third chrome type size or a second sans family.
- Don't recolour or redraw the Archidocs mark; use the files in `assets/brand/`.
- Don't fade dimmed elements below legibility.
- Don't dash an edge to step it back; dashes are reserved for External, open boxes, removed Relationships and sequence-chart Returns and lifelines.
- Don't use a yellow focus outline on a light field.
- Don't use yellow anywhere on the landing page outside the pictured viewer's you-are-here tile; not for crumb chevrons, focus, selection or emphasis.
- Don't bring the landing reading ramp into viewer chrome.
Map: assets/brand/
Full: .impeccable/design-full.md (read a section when you need its detail)
