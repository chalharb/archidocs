# Review decisions

Calls already made in review, and known open items. Reviewers skip what is listed here.

## Feature #414 (arrows)

- On 2026-12-09, a `via` on a Bidirectional Relationship was accepted as reported under the existing `via-on-sync` rule (its own message and fix hint), not a new rule; the spec says "reported the way `via-on-sync` is".
- On 2026-12-09, one combined golden for call, event and bidirectional was waived; `events-dotted.svg` and `bidirectional.svg` cover them.
- On 2026-12-09, the repo had no Prettier; formatting findings must name the exact line.
- Open, awaiting the maintainer (2026-12-09): whether an async Relationship with no `via` (a webhook) is drawn as a call or as an event. As of `chalharb/archidocs@132d97d` it is drawn as a call.
