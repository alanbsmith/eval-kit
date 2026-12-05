---
summary: The config hash covers everything that changes a single run's behavior, and leaves out labels, run counts and retries.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#44", "runner/README.md"]
---

# 0005: What the config hash covers

**Decision:** the config hash is SHA-256 of canonical JSON (defaults filled in) over the config's inputs that are meant to change a single run's behavior: model, system prompt, settings, max steps, MCP servers, snapshot. Left out: `name`, `repeats`, `concurrency`, `settings.maxRetries`. `${VAR}` env references are hashed unexpanded, so secrets never enter the hash. `snapshot.version` is required when a snapshot is given.

**Known gap:** the hash covers the config, not the code behind it. #63 ("Make MCP server code changes visible when comparing runs") reports a server code change that altered behavior with the same hash and snapshot, so equal hashes don't yet guarantee comparable runs.

**Why:** from #44: "Traces with the same hash should be comparable. Labels, run counts and transport retries don't change what a run does; data versions do."

**Weighed:** #44 records no alternatives.

**Consequences:** `runner/README.md` lists the current unhashed keys (`UNHASHED_CONFIG_KEYS` in `runner/src/config/load.ts`), and later decisions added to the list: [0011](0011-a-circuit-breaker-stops-a-batch-after-consecutive-failed-run.md) left out `maxConsecutiveErrors`. A change to what a run does needs a new hash; a change to the data needs a new `snapshot.version`.
