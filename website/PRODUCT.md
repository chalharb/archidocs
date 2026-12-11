# Product: archidocs.dev

<!-- impeccable:product-schema 1 -->

This is the website for Archidocs: the landing page at `/` and the Starlight docs. What Archidocs is, who uses it and its brand commitments are in the repo-root [PRODUCT.md](../PRODUCT.md). This file records only what is specific to the website.

## Platform

web

## Users

1. **Evaluators, first.** Architects and engineering leads deciding whether to adopt Archidocs. They arrive with a question about their own architecture and want to see it answered before they install anything. This audience wins when design choices conflict.
2. **Workspace authors, second.** People who have adopted Archidocs and use the docs (Quick start, Guides, Reference) to write Workspace YAML, set up CI and connect agents.
3. **Agents.** AI agents read the docs through `llms.txt` and the page actions, just as people do.

## Product Purpose

The website shows evaluators that Archidocs answers real architecture questions, for people in the viewer and for agents through MCP, and then teaches authors to set it up. The landing page's success is a visitor opening the live **Big Bank demo**, the viewer on a real Workspace. The docs' success is an author getting from an empty repo to a published viewer without asking anyone.

## Operating Context

- It is a static Astro and Starlight site at https://archidocs.dev, deployed from CI. A beta badge marks the staging build of the `beta` branch.
- The landing page's main action is "Open the Big Bank demo". The demo is the viewer built from `examples/big-bank`.
- The docs follow the Quick start, Learn, Guides and Reference structure, and many reference pages are generated from the source.

## Capabilities and Constraints

- **The docs match the code.** Every example and reference page is checked against the source by the docs tests and the link validator. A page that can't be checked doesn't make the claim.
- **No invented claims.** There are no testimonials, customer names, benchmarks or adoption figures, as the root PRODUCT.md says.
- **Readable by agents.** `llms.txt` and the page actions stay first-class. Content must read correctly as plain text, not only as a rendered page.
- **One world with the viewer.** The landing page keeps the viewer's colours, fonts and frames, as DESIGN.md describes.
- Terms follow `GLOSSARY.md`.

## Accessibility & Inclusion

WCAG 2.2 AA, as in the root PRODUCT.md: contrast, keyboard operation, visible focus, no meaning carried by colour alone, and reduced motion respected.
