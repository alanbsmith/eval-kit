---
summary: Plain pnpm workspaces manage the monorepo; no Nx or Turborepo until CI is slow or heavier tasks arrive.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#48", "#47"]
---

# 0009: pnpm workspaces without a task runner

**Decision:** manage the monorepo with plain pnpm workspaces. Don't add Nx or Turborepo yet.

**Why:** from #48: "pnpm already covers what this repo needs" (`pnpm -r`, `--filter "...[origin/main]"`, `workspace:^`, catalogs). What a task runner adds "doesn't pay off yet: there's one package now and maybe 6–8 later, `pnpm check` takes about 40 seconds in CI, and TypeScript 7 typechecks quickly."

**Weighed:** Nx and Turborepo. #48 says Nx "also brings its own config, a daemon, plugin churn and an Nx Cloud upsell, and its TypeScript plugins aren't proven on TypeScript 7." Turborepo is the one to try first.

**Consequences:** revisit when "CI takes more than about 5 minutes, or heavier tasks arrive (e.g. container builds and screenshots for UI builder evaluation)", per #48. Builds on [0008](0008-pnpm-workspace-now-separate-packages-later.md).
