---
summary: Packages publish as @alanbsmith/eval-kit-<name> because the @eval-kit and @eval npm scopes belong to others.
status: superseded
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
superseded-by: "0016"
links: ["#18", "#66", "#19"]
---

# 0013: Publish under the @alanbsmith npm scope

**Decision:** packages publish under the `@alanbsmith` scope with an `eval-kit-` prefix: `@alanbsmith/eval-kit-runner`, then `@alanbsmith/eval-kit-schemas` and so on. The repo and project name stay "eval-kit".

**Why:** from #18 and #66: "`@eval-kit` is taken on npm. `@eval-kit/core` (0.4.0, since April 2026) is another project called "eval-kit", also for agent evals", and `@eval` "belongs to someone else too."

**Weighed:** the `@eval-kit` and `@eval` scopes, ruled out by the above. #18 doesn't record other options.

**Consequences:** #18 notes that "since another project uses that name for the same purpose, a rename is still worth considering before the first public release (#19)." That is in [open-questions.md](../open-questions.md).
