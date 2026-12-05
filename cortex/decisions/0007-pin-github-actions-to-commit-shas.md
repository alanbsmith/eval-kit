---
summary: Every external GitHub Action is pinned to a full commit SHA, kept fresh by Dependabot and audited by zizmor and actionlint.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#46", "README.md", ".github/dependabot.yml"]
---

# 0007: Pin GitHub Actions to commit SHAs

**Decision:** every external action is pinned to a full commit SHA with its release in a comment (`@<sha> # vX.Y.Z`). The repo setting requiring SHA pinning is on. Dependabot updates pins weekly with a 7-day cooldown; zizmor and actionlint audit the workflows.

**Why:** from #46: "Version tags can be moved to different code (the 2025 `tj-actions/changed-files` compromise repointed tags and leaked secrets). A SHA can't change."

**Weighed:** #46 records no alternatives.

**Consequences:** the README's "GitHub Actions security" section has the commands. Dependabot's commit subjects don't match the Sentence-case rule, so commitlint skips them: see [0014](0014-sentence-case-commit-subjects-package-only-scopes.md).
