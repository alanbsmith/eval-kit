---
summary: The project's own jargon, as used in plans, issues and the cortex.
updated: 2026-12-05
---

# Glossary

Words the project uses for its own work: process names, nicknames for parts of the code, terms that mean something narrower here than elsewhere. Keep each entry to a line or two and link to where it's decided or defined. Terms that belong to the product's users go in the user docs, not here.

- **Case:** one eval question with its turns and an optional expected answer, one per line of `cases.jsonl`. Extra fields are kept. Defined in `runner/README.md`.
- **Trace:** the full record of one run: each tool call with arguments, raw result and latency, the final answer, usage and cost. Written one per line to a JSONL file ([0002](decisions/0002-run-first-grade-later-from-stored-traces.md)).
- **Config hash:** SHA-256 of what changes a run's behavior; stored on every trace so runs can be compared ([0005](decisions/0005-what-the-config-hash-covers.md)).
- **Snapshot:** the pinned, versioned, read-only data a run's MCP server serves. Its `id` and `version` are in the config and checked against what the server reports at `eval-kit://snapshot`.
- **Pilot:** a cheap first run of one case per shape and source, one repeat, used to estimate a full run's cost ([0012](decisions/0012-cap-spend-and-run-a-pilot-before-full-runs.md)).
- **Shape:** a case's kind of question (lookup, comparison, relational, aggregation, unanswerable). A case field, used to group a pilot.
- **Circuit breaker:** the batch stop after consecutive failed runs ([0011](decisions/0011-a-circuit-breaker-stops-a-batch-after-consecutive-failed-run.md)).
- **KB:** a knowledge base. eval-kit runs agents against one through an MCP server but doesn't hold any ([0010](decisions/0010-knowledge-bases-and-mcp-servers-stay-out-of-eval-kit.md)).
- **Error analysis:** reading real traces, noting what went wrong, grouping notes into failure modes, then building cases and graders for the recurring ones. See the root README's "Why".
