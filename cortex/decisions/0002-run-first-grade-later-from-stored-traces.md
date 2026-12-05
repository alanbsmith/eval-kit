---
summary: The runner records full traces and never grades; a separate grader reads the stored traces afterwards.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#41", "README.md"]
---

# 0002: Run first, grade later from stored traces

**Decision:** the runner records full traces and never grades. A separate grader reads traces afterwards.

**Why:** from the decision record in #41: "Old runs can be re-graded when a judge changes, without re-running (and paying for) the agent." And: "The same trace supports retrieval and answer grading, and error analysis."

**Weighed:** #41 says "promptfoo was set aside partly because it runs and grades in one step."

**Consequences:** the repo README lists it as the first principle ("Run first, grade later"). The grader and viewer read stored traces, so the trace format carries everything they need: see [0005](0005-what-the-config-hash-covers.md) for how traces are kept comparable.
