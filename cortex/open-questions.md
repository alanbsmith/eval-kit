---
summary: Questions that are undecided or deliberately deferred, why, and what would reopen each.
updated: 2026-12-06
---

# Open questions

One entry per question. When one is settled, write a decision in [decisions/](decisions/) and delete the entry here. Each entry says why it's open and what would reopen it, so a session knows when to bring it up and when to leave it alone.

## Changesets or release-please?

- **Why it's open:** #13 leans Changesets ("Commit messages describe code changes; changelogs should describe what changed for users") but records no decision.
- **Reopen when:** the release workflow work starts (#16, #17), or before 0.1.0 (#19).

## Where do packages publish?

- **Why it's open:** the repo is private, and #14 says npm provenance "needs a public repo". The options are going public first, publishing to npm without provenance, or GitHub Packages. #13's and #14's decisions aren't recorded.
- **Reopen when:** before 0.1.0 (#19), or when the repo goes public.

## What is the versioning policy for packages and formats?

- **Why it's open:** #15 asks when `schemaVersion` changes, how long tools keep reading older files, and whether packages start in one Changesets `fixed` group. A data point on #15: the snapshot fields from #50 were added under trace version 1 without a bump, so "v1 traces exist in two shapes"; #52 then bumped traces to version 2.
- **Reopen when:** the schemas package is cut (#8), or before the next change to a file format.

## What are the packages and the repo called after the rename?

- **Why it's open:** [0016](decisions/0016-rename-to-agent-eval-toolkit.md) settles the project name and the `@agent-eval-toolkit` org. It doesn't say what the packages are called under it (`runner`, or a prefix), whether the GitHub repo is renamed, whether the `eval-kit://snapshot` resource URI changes, or when `@alanbsmith/eval-kit-runner` is deprecated. [0017](decisions/0017-name-packages-repository-and-snapshot-after-rename.md) proposes answers to the first three and waits for the owner to accept or reject it; the deprecation is part of #89.
- **Reopen when:** the owner decides on 0017, or before 0.1.0 publishes (#19).

## Where do decisions live: the cortex or `decision` issues?

- **Why it's open:** eval-kit already records decisions as closed issues labeled `decision` (#41 to #48 and others), and the board's README calls the board "the project's memory". The cortex now holds the same decisions as files, so two places answer "why is it this way". The cortex's README points to the cortex first and to the issues for the full thread. The owner hasn't said which should be the one home.
- **Reopen when:** the owner reviews the proposed decisions, or a new decision needs a place.
