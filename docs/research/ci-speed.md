# Faster CI: what would help and by how much

Research note. No workflow changed, no run triggered. Date: 2026-12-21.

Two times matter: push to a PR until every check is in, and push to `beta` until the release is out. "Measured" below comes from `gh run view --json jobs`, the jobs API and job logs of 22 successful PR runs and 22 successful push runs of `ci.yml` (first attempts, created 2026-12-11 to 2026-12-22 UTC). "Estimate" is arithmetic on those numbers, not a trial.

## Summary

1. The `e2e` job is the critical path on both times. It was the last of the gating jobs to finish in 21 of 22 PR runs and all 22 push runs.
2. It has grown fast. `pnpm test:e2e` took 195 s on run 48715911594 (12-11) and about 480-515 s on the 12-22 runs; the newest logs run about 500 tests. Sharding buys time, but the suite will eat it again.
3. Shard `e2e` three ways. Estimate: PR checks 530 s to about 230 s, release published about 610 s to about 285 s, for about 2 more runner minutes a run (free on a public repo). Four shards gain almost nothing with today's test order.
4. Playwright already uses 2 workers on a 4-CPU runner. Trying 3 or 4 is the other large lever, but its effect and flake risk are unmeasured.
5. The presentation-mode specs are 53% of all test time. Some of it is real waiting for auto-hide timers.
6. Installing Chromium's system packages usually takes 14 s, but stalled for up to 10 minutes in 3 of 176 job setups.
7. Sharing builds, more caching and larger runners are not worth doing now.

## Options

Savings are estimates against the medians below. "PR" is push to all checks; "Release" is push to `beta` until npm has the version.

| Option | PR | Release | Runner minutes per run | Effort | Risk |
|---|---|---|---|---|---|
| A. Shard `e2e` into 3 | -300 s | -320 s | +2 | Small (`ci.yml` only) | Low. 2 more concurrent jobs |
| B. `workers: 4` (or 3) on CI | -100 to -150 s alone, -30 to -50 s after A `[unverified]` | same | slightly less | One line, plus trial runs | Medium: flakiness |
| C. Fake clock in presentation specs | up to -35 s alone, -12 s after A | same | about -1 | Medium (test edits) | Low to medium |
| D. Stop system-package stalls | 0 typical; removes rare +5 to +10 min | same | small | Small | Depends on form, see below |
| E. `trace: "on-first-retry"` | unmeasured | unmeasured | less | One line | Loses the first failure's trace |
| F. Merge `formal`, `walkthroughs`, `actionlint` | 0, unless jobs queue | 0 | about -0.5 | Small | Low |
| G. Split or parallelise `docs-test (fixtures)` | 0 until `e2e` is under about 150 s | same | small | Medium | Astro shared state |
| Shared build artifact, Astro/TypeScript/Vitest caches, `node_modules` cache | about 0 | about 0 | about 0 | Medium | Stale builds |
| Larger runners | not available | not available | paid | n/a | n/a |

## Measured

### Totals

| | PR (n=22) | Push (n=22) |
|---|---|---|
| All checks done, excluding macOS and release: median / mean / max | 530 / 534 / 666 s | 432 / 469 / 1087 s |
| Runner minutes per run, mean | 20 | 24 (includes macOS and release jobs) |
| Linux job queue (`created_at` to `started_at`): median / p90 / max | 6 / 27 / 109 s | 3 / 29 / 118 s |
| macOS job queue: median / p90 / max | no macOS job | 12 / 346 / 628 s |

The push sample is older on average than the PR sample, so its `e2e` times are lower (median job 401 s against 524 s). Use the PR figures for today's suite.

### Release

- Over the 11 sampled releases: `release / release` done at a median 573 s after the push, everything including the smoke check at 751 s. Several of these waited for `test-macos` (for example run 49936425910: macOS done at 814 s, release job created at 815 s). Commit `11429d3` (#555) removed that wait on 12-21.
- After #555, the one sampled release that published (run 50959177709) had `e2e` done at 553 s, published at 609 s and the smoke check done at 751 s. In the earlier releases that did not wait on macOS, publishing followed the last needed job by 52-69 s.
- So today: release time = end of `e2e` + about 56 s. Then the smoke check adds 122-254 s (median about 200 s), which delays `@next`, `@v1` and the site deploys, not the npm publish. It spends that time retrying `npx` while the registry serves the old version list: 12-25 failed attempts, 10 s apart (`.github/workflows/publish.yml`, job `smoke`). `[unverified]` whether anything on our side can shorten that.
- `publish.yml` has one concurrency group per branch, so a release waits while the previous push's release and smoke check finish.

### Jobs (PR runs, seconds, median)

| Job | Total | Main steps |
|---|---|---|
| `e2e` | 524 | setup 30, `test:e2e` 478 |
| `docs-test (fixtures)` | 143 | setup 33, tests 100 |
| `test (ubuntu, 24)` | 135 | setup 14, lint 10, typecheck 24, test 70, build 7 |
| `test (ubuntu, 22.18)` | 114 | setup 16, lint 11, test 72, build 8 |
| `docs-test (rest)` | 96 | setup 32, tests 50 |
| `docs` | 85 (max 663) | setup 32, `docs:build` 34, e2e 8 |
| `action` | 53 | three Action builds, 18 + 9 + 12 |
| `walkthroughs` | 28 | setup 14 |
| `formal` | 19 | setup 14 |
| `actionlint` | 10 | |
| `test (macos)`, push only | 198 (push median) | setup 29, test 110 |

Inside setup (all 264 sampled Ubuntu job logs for `test`, `docs`, `docs-test`, `e2e`): `pnpm install` median 2 s (store restored from cache, about 174 MB). Chromium jobs add a browser cache restore of a few seconds and `playwright install-deps`, median 14 s. `build:viewer` is 2 s.

### Critical path

PR: queue (about 7 s), `e2e` setup (about 30 s), `test:e2e` (about 480 s). Push: the same, then `release / release` (about 56 s including its start), then `smoke` (about 200 s) and `floating-tag` (7 s).

Inside `test:e2e`, over the 23 sampled logs with at least 496 tests (means):

- `e2e/serve.ts` until "Fixture sites on": 7.0 s (viewer build plus ten fixture sites).
- Then until "Running N tests using 2 workers": 2.6 s.
- Tests: 483 s wall. The per-test durations add up to 961 s, exactly twice the wall time, so the two workers never sit idle.
- No test was reported flaky and none needed a retry in any sampled log.

## Evidence by option

### A. Sharding

- `--shard=x/y` splits the suite across jobs. With `fullyParallel: true` (set in `playwright.config.ts`) it splits by test, balancing test counts, not durations ([sharding](https://playwright.dev/docs/test-sharding)). Playwright 1.66 gives each shard a contiguous block of the test list ([testGroups.ts `filterForShard`](https://github.com/microsoft/playwright/blob/v1.66.0/packages/playwright/src/runner/testGroups.ts)), and the slow `present-*` files sit next to each other.
- Estimate: the per-test times of run 50958499840 (503 tests), cut the same way into equal-count blocks and divided by 2 workers, assuming files run in alphabetical order:

| Shards | Test seconds per shard | Slowest |
|---|---|---|
| 2 | 197, 273 | 273 |
| 3 | 143, 166, 161 | 166 |
| 4 | 95, 102, 171, 102 | 171 |
| 5 | 80, 89, 68, 154, 78 | 154 |

- Three shards: job = about 46 s of setup and teardown (524 - 478 measured) + 10 s of server start + 166 s = about 222 s, plus 7 s of queue = about 230 s. The next longest job is `docs-test (fixtures)` at about 150 s, so `e2e` stays last.
- Runner minutes: two extra jobs at about 56 s of overhead each.
- `PWTEST_SHARD_WEIGHTS` in the same source file could rebalance 4 or 5 shards, but it is an environment variable I did not find in the sharding docs. Not worth depending on.
- The audit's "split into 3" holds up.

What it takes in `ci.yml`:

- A matrix on `e2e` with `fail-fast: false`, `--shard=${{ matrix.shard }}/3`.
- A distinct artifact name per shard for the failure report; `upload-artifact` will not take the same name twice ([README](https://github.com/actions/upload-artifact#not-uploading-to-the-same-artifact)).
- No merge job. The report is uploaded only on failure, so one HTML report per failing shard is enough. [Merging blob reports](https://playwright.dev/docs/test-sharding#merging-reports-from-multiple-shards) would add a job and time.
- Release gate: `release` keeps `needs: [..., e2e, ...]`, which covers every matrix leg. A failed or cancelled shard skips the release, as a failed `e2e` does now (ADR 0007, "Consequences"). Re-running failed jobs re-runs only the failed shard, then the release.
- On a PR, a newer push cancels all shards together (`ci.yml` concurrency).
- The check name changes to `e2e (1)` and so on. The `beta` ruleset lists no required status checks, so nothing needs updating.
- Flakiness: each shard has its own runner and server, so tests share less, not more.

### Concurrency limit

`chalharb` is a personal account on the Free plan: 20 concurrent standard jobs, at most 5 of them macOS ([limits](https://docs.github.com/en/actions/reference/limits#job-concurrency-limits-for-github-hosted-runners)). The limit is for the account, so other repositories, CodeQL and `sites.yml` (up to three deploy jobs at once on a PR) share it. The table counts `ci.yml` only.

| | Today | With A | With A and F |
|---|---|---|---|
| Jobs at once, PR run | 10 | 12 | 10 |
| Jobs at once, push run | 11 | 13 | 11 |

Two PR runs started together need 24 slots with A for `ci.yml` alone, against 20 today. The overflow would be the short jobs waiting roughly one job length. Do F only if queueing shows up.

### B. Workers

- The config sets no `workers`. The default is `'50%'` of `os.cpus().length`, rounded down ([config.ts](https://github.com/microsoft/playwright/blob/v1.66.0/packages/playwright/src/common/config.ts)). Public-repo `ubuntu-latest` has 4 CPUs and 16 GB ([runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories)). The logs confirm 2.
- Playwright recommends `workers: 1` on CI for stability, and sharding for more parallelism ([CI, Workers](https://playwright.dev/docs/ci#workers)). We already run 2 with no retries seen.
- The estimate range assumes a 20-30% shorter test phase with 4 workers. That is a guess: waiting tests scale well, layout-heavy ones compete for CPU. Timing tests such as `present-hide-controls` use 1.5 s windows and are the likely flakes. Trial it several times on a throwaway branch and count flaky tests before adopting.

### C. Slow specs

Mean test seconds per file over the same 23 logs: `present-pointing` 121, `present-hide-controls` 110, `present-tour` 80, `canvas` 68, `assistant` 56, `present` 51, `navigation` 50, `present-caption` 45, `present-fullscreen` 43. All `present-*` files together: 505 of 961.

- The eight slowest single tests include six from `present-hide-controls` (8.5-13.5 s each). That file waits out the 3 s auto-hide in real time, with `waitForTimeout(3500)` and `(3600)` as well.
- `page.clock` can run those timers instantly ([clock](https://playwright.dev/docs/clock)); `present-orientation.spec.ts` and `dynamic.spec.ts` already use it.
- Estimate: about 20 uses of the helpers that wait 3 s, plus about 14 s of explicit long waits, is at most about 74 test seconds, or 37 s of wall time on 2 workers. It does not speed up CSS transitions.

### D. Chromium and system packages

- Slow setup steps: 355 s (run 49884025537, `e2e`), 590 s (50094270008, `e2e`) and 619 s (50090772994, `docs`), all in `install-deps`. In 50094270008 apt fetched 36 MB at 64 kB/s for 9 min 23 s. A stall like this on a PR is longer than the whole of CI otherwise.
- The browser cache saves little. With a cache miss, `install --with-deps` took a mean 22 s (n=8); with a hit, restore plus `install-deps` is about 17 s. Playwright says caching browsers is not recommended ([CI](https://playwright.dev/docs/ci#caching-browsers)).
- Forms of the fix, least invasive first:
  1. `timeout-minutes` on the install step and one retry. Bounds the stall, changes nothing else.
  2. Skip `install-deps` on a cache hit, relying on the libraries in the runner image. Saves about 14 s. `[unverified]` that Chromium and its fonts are complete without it; layout tests and docs screenshots could change.
  3. Run in `mcr.microsoft.com/playwright:v1.66.0-noble` ([Docker](https://playwright.dev/docs/docker), use `--ipc=host`). No apt step, but an image pull on every job (time `[unverified]`), runs as root by default, and is Ubuntu noble while the runners are now 26.04.

### E. Recording

`trace: "retain-on-failure"` records every test and keeps only failures; `on-first-retry` records only retries ([trace modes](https://playwright.dev/docs/test-use-options#recording-options)). Playwright warns that tracing every run is performance heavy ([best practices](https://playwright.dev/docs/best-practices)). No video or screenshot recording is configured. The cost here is unmeasured; compare one trial run before trading away the first-failure trace, which matters most for a flaky test.

### Smaller items

- **Sharing a build.** The viewer build is 2 s and `pnpm build` about 7 s. Uploading and downloading an artifact would cost as much, and would make jobs wait for a build job.
- **Caches.** The pnpm store is already cached and installs take 2 s. pnpm itself says store caching is not guaranteed to help ([CI](https://pnpm.io/continuous-integration)). `actions/cache` advises against caching `node_modules` ([examples](https://github.com/actions/cache/blob/main/examples.md)). Astro's cache lives in `node_modules/.astro` ([cacheDir](https://docs.astro.build/en/reference/configuration-reference/#cachedir)); `docs:build` is 34 s and not on the critical path. The test job's Vitest run spends almost all its time in tests and imports, not transforms (run 50958499840: tests 79%, import 18%, transform 2%).
- **Cache space.** The repository's caches hold 9.66 GB of the 10 GB default ([limits](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#usage-limits-and-eviction-policy)): pnpm stores 4.0 GB, CodeQL 3.6 GB, macOS pnpm 1.2 GB, Playwright 0.95 GB. Eviction can cause misses; it is not slowing the sampled runs much.
- **Vitest.** Outside watch mode it already uses all CPUs but one ([maxWorkers](https://vitest.dev/config/maxworkers)). Sharding ([guide](https://vitest.dev/guide/improving-performance#sharding)) or `isolate: false` would shorten jobs that are not on the critical path.
- **Docs jobs.** `website/test/fixtures.test.ts` runs seven failing Astro builds one after another because they share `website/.astro` (note in `ci.yml`). It becomes the longest job only if `e2e` drops below about 150 s.
- **Path filters and affected-only jobs.** The only safe place is PRs: a push must run everything, or `release` is skipped and commits are stranded (ADR 0007; notes at the top of `ci.yml`). Skipping `e2e` for, say, website-only PRs saves minutes on those PRs only, and needs a hand-kept path list. `playwright --only-changed` follows the test files' import graph ([CI](https://playwright.dev/docs/ci#fail-fast)), and these specs do not import the viewer, so it would miss real changes.
- **Larger runners.** They are billed even for public repositories (4-core Linux $0.012 a minute, 8-core $0.022; [pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)) and are offered to organisations on Team or Enterprise, not to a Free personal account. Standard runners are free and unlimited on public repos.

## Recommended order

1. **A**, three shards. Largest saving, known arithmetic, one file.
2. **D, form 1**: a time limit and retry on the system-package step.
3. Measure again for a week.
4. **B** as a trial: repeated runs with 3 and 4 workers, keep only if flake-free.
5. **C**, while the presentation specs are fresh. It also keeps the suite's growth in check.
6. **E**, **F** and **G** only if a later measurement points at them.

## Open questions for the maintainer

1. Is about 230 s enough, or is there a target? It decides whether B, C and G are needed.
2. Is losing the first-failure trace (E) acceptable?
3. Does "release is out" mean on npm, or also `@next` moved and sites deployed? Only the latter pays for work on the smoke check.
4. Should something watch the `e2e` duration, for example a `timeout-minutes` on the job, given that it more than doubled in about ten days?
5. Would you move the repo to an organisation on a paid plan for larger runners? I would not for this.

## Not verified

- Every saving above is an estimate; nothing was tried.
- The effect and flakiness of more workers, the cost of tracing, and whether `install-deps` can be skipped safely.
- The shard simulation assumes Playwright orders files alphabetically, and uses one run's test times.
- The release figure after #555 rests on a single published release.
- That apt stalls recur at the sampled rate (3 of 176).
- Whether the registry delay in the smoke check can be shortened.
