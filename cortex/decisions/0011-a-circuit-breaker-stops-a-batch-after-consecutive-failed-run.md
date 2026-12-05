---
summary: A batch stops after 3 consecutive failed runs (configurable), or at once on errors that can't succeed on retry.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#6", "#64", "#69"]
---

# 0011: A circuit breaker stops a batch after consecutive failed runs

**Decision:** model and MCP errors don't stop a batch one at a time, but a run of them does. The batch stops after 3 consecutive failed runs (configurable; 0 turns it off). Only runs with an `error` set count; `max_steps`, tool errors and wrong answers are results to measure. Authentication or permission failures, unknown models (401, 403, 404) and a missing API key stop the batch at once. The breaker setting is not part of the config hash ([0005](0005-what-the-config-hash-covers.md)).

**Why:** from the decision on #6 (2026-11-15): "once something is broken, every remaining run fails, which burns time and fills the batch with error traces." Three failed runs in a row, each after the model layer's retries, is "almost always a broken setup (expired key, wrong model id, crashed server), not a passing blip."

**Weighed:** from #6's options: keep going (the existing behavior), or stop on the first error behind a flag. For evals, #6 says keep-going "is usually right: one flaky call shouldn't throw away a batch, and the error traces are data."

**Consequences:** the amendment on #6 made HTTP 400 count toward the breaker instead of stopping at once, because "some 400s depend on the case, for example a prompt that's too long." #69 reports a billing error that comes back as a 400 and so isn't caught at once.
