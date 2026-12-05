---
summary: Commit subjects start with a capital letter, and a scope is a package name or left out.
status: proposed
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["commitlint.config.js", "README.md"]
---

# 0014: Sentence-case commit subjects, package-only scopes

**Decision:** commit subjects follow Conventional Commits and start with a capital letter. The scope is a package name (currently only `runner`), or left out for repo-wide changes. commitlint enforces both (`commitlint.config.js`). Dependabot's `ci: bump ...` subjects are skipped, because Dependabot's casing can't be set.

**Why:** Reason not recorded. The commit that added the rules (e83d524, 2026-11-15) says only: "Commit subjects start with a capital letter, and the scope is either a package name (currently runner) or left out for repo-wide changes."

**Weighed:** nothing recorded.

**Consequences:** new packages must be added to `scope-enum` as they arrive, per the README.
