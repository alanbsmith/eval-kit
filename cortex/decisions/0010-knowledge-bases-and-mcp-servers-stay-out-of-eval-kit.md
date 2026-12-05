---
summary: eval-kit holds only the tools; the knowledge bases and MCP servers it runs against live in other repos.
status: proposed
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#51", "README.md"]
---

# 0010: Knowledge bases and MCP servers stay out of eval-kit

**Decision:** from #51: "knowledge bases and MCP servers stay out of eval-kit, which only holds the tools." The Canvas knowledge bases and their MCP servers went into their own repo, `canvas-kb`, which depends on `okb-mcp` for the graph server. Evals for Canvas are built with eval-kit there.

**Why:** the sentence above is the only reason #51 gives. Reason not recorded beyond that.

**Weighed:** #51 says "Consolidating them into one new repo is fine", and picked a "new repo, clean slate" over porting the earlier experiments' harnesses.

**Consequences:** the runner is pointed at a server through a run config. The `runner/examples/stub-graph/` stub stands in for the real server in tests and the quick start. The projects around eval-kit are in [related-projects.md](../related-projects.md).
