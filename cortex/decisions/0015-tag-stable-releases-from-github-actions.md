---
summary: Separate owner approvals gate stable tag creation and publishing before main merges forward into alpha.
status: accepted
decided-by: owner, on a recommendation
date: 2026-12-06
updated: 2026-12-06
links: ["RELEASING.md", "https://github.com/alanbsmith/ontology-kit/issues/210"]
---

# 0015: Tag stable releases from GitHub Actions

**Decision:** The owner approves the `release-tag` deployment before the workflow can tag a reviewed commit on `main`. That environment holds the repository-scoped tag token. The tag starts a separate run that uses npm OIDC after the owner approves the `release` deployment. A tag pushed by hand requires only the publish approval. Once the GitHub release exists, the workflow dispatches the forward merge so alpha can reach the stable tag.

**Why:** The tag starts publishing, and publishing starts the forward merge. Separate environments isolate the tag token from npm publishing. A premature forward merge can publish another alpha for the version about to ship.

**Weighed:** The earlier design tagged and published in one job with both credentials. The separate tag job isolates those credentials and lets a workflow-created tag follow the same publish path as a manually pushed tag.

**Consequences:** Only `main` can use `release-tag`. Only version tags and `prerelease/alpha` can use `release`. The tag ruleset limits who can create or change version tags. Approval and npm provenance require a public repository on the current plan.
