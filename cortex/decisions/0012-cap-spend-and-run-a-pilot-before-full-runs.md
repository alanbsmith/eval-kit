---
summary: Traces record dollar cost, and a run can be capped, piloted and estimated before the full matrix is paid for.
status: proposed
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#52", "#3", "runner/README.md"]
---

# 0012: Cap spend and run a pilot before full runs

**Decision:** traces record cost in US dollars per step and per run, from a pricing table. `--max-cost` stops starting new runs once recorded spend reaches the cap. `--pilot` runs one case per shape and source, once. `--estimate-from` projects a full run's cost from a pilot.

**Why:** from #52: "a full matrix is cases × configs × models × repeats, and agent costs are heavy-tailed (one aggregation question can re-read a growing context many times). Before the first full run on the real KB (#3), the runner should make spend visible and bounded."

**Weighed:** #52 records no alternatives.

**Consequences:** the trace format went to `schemaVersion: 2` for the new required fields, which is a data point for the open versioning question in [open-questions.md](../open-questions.md). On #3's first real run the pilot "pointed the wrong way" on which config was costlier, so a pilot estimate is a guide and the cap is the protection.
