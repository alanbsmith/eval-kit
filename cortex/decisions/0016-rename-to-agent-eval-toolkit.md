---
summary: The project is renamed agent-eval-toolkit, and its packages publish under the @agent-eval-toolkit npm org the owner now holds.
status: accepted
decided-by: owner, on a recommendation
date: 2026-12-06
updated: 2026-12-06
supersedes: "0013"
links: ["#18", "#19"]
---

# 0016: Rename to agent-eval-toolkit

**Decision:** the project is called agent-eval-toolkit, and packages publish under the `@agent-eval-toolkit` npm org, which the owner has claimed. This replaces the `@alanbsmith/eval-kit-<name>` scheme from [0013](0013-publish-under-the-alanbsmith-npm-scope.md).

**Why:** the owner wanted "eval" in the name because it is the industry term. `eval-kit` could not be used: the `@eval-kit` scope belongs to another project, `@eval-kit/core`, which is also for agent evals, and npm blocks the unscoped `eval-kit` because `evalkit` already exists. `agent-eval-toolkit` says what the project is for and was free as an unscoped name and as a scope.

**Weighed:**

- `benchmark-kit` was free, but a benchmark is a fixed, shared test set for comparing models, which is not what this project does.
- `evalbench` and `tracebench` were ruled out because other projects hold the `@evalbench` and `@tracebench` scopes.
- `eval-toolkit` was free and shorter, but more generic. `evals-kit` and `trace-kit` were also free.

**Consequences:**

- The code, READMEs and package names still say "eval-kit". The rename itself is not done.
- `@alanbsmith/eval-kit-runner` is already published and will need a deprecation notice that points to its replacement.
- [open-questions.md](../open-questions.md) records what is still undecided: the package names under the new scope and whether the repo is renamed.
