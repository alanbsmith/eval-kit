---
summary: A GitHub Actions dispatch tags and publishes a stable release after owner approval, then merges main forward into alpha.
status: proposed
decided-by: owner, on a recommendation
date: 2026-12-06
updated: 2026-12-06
links: ["RELEASING.md", "https://github.com/alanbsmith/ontology-kit/issues/210"]
---

# 0015: Tag stable releases from GitHub Actions

**Decision:** The owner approves the `release` deployment before the workflow can tag a reviewed commit on `main` and publish its tarball. A repository-scoped token creates the tag. npm trusts the workflow through OIDC. Once the GitHub release exists, the workflow dispatches the forward merge so alpha can reach the stable tag.

**Why:** A single run orders tagging, publishing, and the forward merge. A premature forward merge can publish another alpha for the version about to ship.

**Weighed:** The manual tag push remains available for recovery and runs through the same publish approval.

**Consequences:** The `release` environment also allows `main`, and the tag ruleset limits who can create or change version tags. Approval and npm provenance require a public repository on the current plan.
