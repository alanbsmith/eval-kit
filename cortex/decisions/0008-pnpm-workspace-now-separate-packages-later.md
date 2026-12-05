---
summary: One pnpm workspace in one repo, with runner/ as the only package now and separately published packages as the tools arrive.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#47", "pnpm-workspace.yaml"]
---

# 0008: pnpm workspace now, separate packages later

**Decision:** the repo is a pnpm workspace (root tooling, one lockfile) with `runner/` as its only package for now. It becomes a monorepo of separately published packages (`packages/schemas`, `runner`, `grader`, `viewer`, one package per agent adapter) as those tools arrive.

**Why:** from #47:

- "Format changes often need matching tool changes; one repo means one PR, tested together in CI."
- "People with their own runner can still install only the packages they need."

**Weighed:** separate repos. #47 says they "would make sense only if teams own different tools, a tool needs very different infrastructure, or the schemas become a standard used without these tools."

**Consequences:** see [0009](0009-pnpm-workspaces-without-a-task-runner.md) for the tooling, and [0013](0013-publish-under-the-alanbsmith-npm-scope.md) for package names.
