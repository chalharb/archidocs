# PR visuals

Screenshots or GIFs make a visual change quick to review. They're encouraged, never required: add one only when it shows something the diff can't.

## When

Add one for:

- viewer changes
- docs-site changes
- exported diagrams
- CLI output that's easier seen than described

Skip it for refactors, CI, docs, and anything with nothing to see.

## Capture

Use the pre-installed Playwright: `require('playwright')`, no install.

- Shoot the same view in the same state twice: before on `origin/beta`, after on the branch. Build each in its own worktree.
- Set `deviceScaleFactor: 2`. Crop to the part that changed with `clip` or `locator.screenshot()`.
- Take light and dark only when the change is theme-dependent.
- Serve a build as `e2e/serve.ts` does: `node e2e/serve.ts` builds the viewer and the fixture sites and prints the port it picked. Leave `E2E_PORT` unset so checkouts running side by side don't collide. Fixture paths are in `e2e/sites.ts`. Stop the server before you report.

For a worked script, read `website/e2e/theme.spec.ts` for a screenshot and `e2e/view-switch.spec.ts` for opening a viewer view; don't paste a script into the PR.

## Host

The repo is public, so GitHub serves raw files from a branch. Keep the images on an orphan `pr-assets` branch under `<pr-number>/<name>.png`. The branch is append-only and never merged. Use a temporary worktree so your working branch stays untouched:

```sh
# First time only: create the orphan branch.
git worktree add --detach /tmp/pr-assets && cd /tmp/pr-assets
git checkout --orphan pr-assets && git rm -rf --quiet . && git commit --allow-empty -m "chore: pr-assets"
git push -u origin pr-assets && cd - && git worktree remove /tmp/pr-assets

# Every PR: add images, push.
git fetch origin pr-assets
git worktree add /tmp/pr-assets origin/pr-assets --detach && cd /tmp/pr-assets
mkdir -p <pr-number> && cp <images> <pr-number>/
git add <pr-number> && git commit -m "chore: assets for #<pr-number>"
git push origin HEAD:pr-assets && cd - && git worktree remove /tmp/pr-assets
```

Reference each image in the PR body:

```md
![Before](https://raw.githubusercontent.com/chalharb/archidocs/pr-assets/<pr-number>/<name>.png)
```

The PR number exists only after the PR is opened, so open it, push the images, then edit the body.

## GIFs

Use a GIF only when motion or interaction is the point. Playwright records webm, and GitHub doesn't render a linked webm, so convert with `ffmpeg -i in.webm out.gif` when `ffmpeg` is installed. Otherwise use a before/after pair or a short sequence of stills.

## The cheap alternative

Every PR gets Cloudflare previews: `https://pr-<n>-archidocs-kitchen-sink.chalharb.workers.dev`, plus `-big-bank` and `-docs`. A deep link to the exact view counts as evidence too.

## Where it goes

In the Evidence or Verification part of the PR body, as `/pr` and `.github/pull_request_template.md` produce it.
