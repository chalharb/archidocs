# Preferences never change what a Place shows

A reader's Preferences (theme, single-key shortcuts and the like) change only how the viewer is presented to that one person. They never change what a Place shows. So a personal default for layout direction, Show brokers or tree grouping is not a Preference, and the same link draws the same diagram for everyone who opens it. This keeps "Every screen is shareable" (`PRODUCT.md`) true. What a link shows stays with the Workspace author (`workspace.yaml`'s `viewer:` block) and the Place in the URL.

Exports follow the theme on screen, because that is presentation too: a reader gets what they see.

## Considered Options

- **Personal defaults for direction and brokers**: convenient for regular readers, but two people opening one link would see different diagrams, and nothing in the link would explain why.
- **A third layer under the author setting and the Place override** (as with brokers): it makes a link ambiguous for no requested gain.
- **A `?theme=` URL override** (as LikeC4 has): it would put a Preference in a link. Tests can emulate `prefers-color-scheme` instead.
- **An author-set default theme in `viewer:`**: deferred. System is always where a reader starts, until a team asks.

See `docs/research/viewer-settings.md`.
