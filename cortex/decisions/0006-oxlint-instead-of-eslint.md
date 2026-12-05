---
summary: Lint with oxlint and oxlint-tsgolint because typescript-eslint doesn't support TypeScript 7.
status: proposed
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#45", "README.md"]
---

# 0006: oxlint instead of ESLint

**Decision:** lint with oxlint, with type-aware rules via `oxlint-tsgolint`, running with `--deny-warnings`. Two rules are off on purpose (`no-await-in-loop`, `typescript/no-unsafe-type-assertion`); the README says why.

**Why:** from #45: "typescript-eslint only supports TypeScript up to 6.0, and the repo uses TypeScript 7 (the native port). `oxlint-tsgolint` is built on TypeScript 7, so there's one TypeScript."

**Weighed:** ESLint with typescript-eslint, which lost on the TypeScript 7 support above.

**Consequences:** the README's Tooling section lists the lint setup and the two disabled rules. #45 records no condition for revisiting it.
