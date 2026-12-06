---
summary: Where eval-kit stands and why the current focus is the focus, as far as the record shows.
updated: 2026-12-06
---

# Now

**Version:** nothing is released. The [release workflow](../RELEASING.md) is being set up with the same stable and alpha flow as ontology-kit and repo-cortex. `runner/package.json` says `0.1.0`, and publishing `0.1.0` is #19 in [milestone 3](https://github.com/alanbsmith/eval-kit/milestone/3).

## Focus

The runner is the only working tool. Its recent merged PRs are refinements: a configurable tool-call timeout (#74), shared type definitions (#73), cost controls ([0012](decisions/0012-cap-spend-and-run-a-pilot-before-full-runs.md)) and the circuit breaker ([0011](decisions/0011-a-circuit-breaker-stops-a-batch-after-consecutive-failed-run.md)). The first real run is written up on #3. Whether the focus has moved on from the runner isn't recorded: the owner should say.

## Next

The board's order is in [milestones/](milestones/): the milestone files cover 1 and 2, and the rest are in the tracker. The planned tools (`evals`, `grader`, `viewer`) are in the README's "How it fits together".

## Why this order

From the board's README: "The runner comes first; the viewer comes early because it's the main input to error analysis." Nothing else about the order is recorded.

## Blocked or waiting

Nothing recorded. Check the tracker.
