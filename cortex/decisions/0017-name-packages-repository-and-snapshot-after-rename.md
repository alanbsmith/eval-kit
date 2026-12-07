---
summary: Proposed. Packages are short names under @agent-eval-toolkit, the repo becomes alanbsmith/agent-eval-toolkit, and the eval-kit://snapshot resource URI stays as it is.
status: proposed
decided-by: owner, on a recommendation
date: 2026-12-06
updated: 2026-12-06
links: ["#84", "#85", "#86", "#87", "#89", "#91", "#15", "#19"]
---

# 0017: Name the packages, repository and snapshot resource after the rename

**Decision:** proposed by a session and not yet accepted by the owner, so `decided-by` names who would decide it. [0016](0016-rename-to-agent-eval-toolkit.md) fixed the project name and the `@agent-eval-toolkit` org. This answers what it left open.

1. **Packages:** short names under the org: `@agent-eval-toolkit/runner` now, then `schemas`, `evals`, `grader` and `viewer` as they are built. No `eval-` or `agent-eval-` prefix. The `eval-run` command is not a package name, and this decision leaves it alone.
2. **Repository:** rename it to `alanbsmith/agent-eval-toolkit` (#85) after the integration PR merges and before the npm trusted publisher is configured (#89).
3. **Snapshot resource:** keep `eval-kit://snapshot`. It is a contract identifier, not the product name. Nothing in the runner changes, so #87 closes as retained.

**Why:**

- **Short names.** [0013](0013-publish-under-the-alanbsmith-npm-scope.md) put `eval-kit-` in every name because `@alanbsmith` is a shared personal scope. A scope that only holds this project's packages no longer needs it: `@agent-eval-toolkit/eval-runner` would repeat the project name twice. The workspace folders (`runner/`) and the planned names in the README already match, and ontology-kit names its package `@ontology-kit/mcp` the same way. `@agent-eval-toolkit/runner` was unclaimed when checked on npm (404); the planned names weren't checked, since they don't exist yet.
- **Repo slug.** The milestone assumes the slug matches the project name, and nothing in the record argues for another. The order comes from the trusted publisher, which npm binds to owner, repository, workflow and environment ([RELEASING.md](../../RELEASING.md)). Renaming after that setup would mean changing the binding, and GitHub's redirect from the old URL doesn't help an OIDC claim. Until the rename, `runner/package.json` would name a repo that doesn't exist yet. The existing `prerelease/alpha` branch triggers Release on pushes, but the workflow skips publishing until a stable tag is reachable (#82). A stable publish needs a `v*` tag and owner approval of the `release` deployment ([0015](0015-tag-stable-releases-from-github-actions.md)). Keep publishing on hold until the repository rename and npm setup are complete.
- **Snapshot URI.** The evidence:
  - _Producers are live._ `@ontology-kit/mcp@0.3.0`, published to npm, serves exactly `eval-kit://snapshot`. I checked the published tarball and the `v0.3.0` tag's `packages/mcp/src/server.ts`; its README and tests, and ontology-kit's decision 0036 and serving guide, name it too. The connectome's snapshot contract names the same URI. Other servers the owner runs privately also serve it; their repos hold the details ([related-projects.md](../related-projects.md)).
  - _A breaking switch would fail quietly._ A server that doesn't list the URI is treated as not reporting a snapshot. With a snapshot configured, the run goes ahead with a warning and the trace says `unverified` (`readReportedSnapshot` in `runner/src/mcp/host.ts`; the table in `runner/README.md`). So a producer that hasn't moved would turn verified runs into unverified ones without stopping anything.
  - _The URI is not part of any persisted format._ A run config holds only `snapshot: { id, version }`, and the config hash is taken over the config, so the constant is in neither. A trace holds the reported `{ id, version }` and `snapshotStatus`. When a snapshot report can't be read, the URI can appear in the free-text fields `mcpServers[].snapshotError` and `error.message`.
  - _The identifier stays out of model prompts._ Users can still see it in diagnostics and documentation. The benefit of renaming the URI would be consistent spelling.
  - _No collision found._ The published `@eval-kit/core@0.4.0` tarball (the project 0016 avoided) has no `eval-kit://` in it. That doesn't prove nobody else uses the scheme.

**Persisted formats and versions:** this is a compatibility question for an MCP contract, not a change to a persisted schema. Under the proposal and under both alternatives, no field in `CONFIG_SCHEMA_VERSION` (1) or `TRACE_SCHEMA_VERSION` (2) changes shape or meaning, so neither number moves. Nor does renaming the packages: no trace or config records a package name. The only persisted effect of any URI change would be the wording of snapshot error messages, which isn't format. [#15](https://github.com/alanbsmith/eval-kit/issues/15), the versioning policy, is still open and this does not settle it. Its data point (the #50 snapshot fields added under trace version 1 without a bump, then #52 bumping to 2) matters only to one alternative: a dual-read that recorded which URI answered would add a trace field, and whether that needs a bump is the #15 question.

**Weighed:**

- _Prefixed names_ (`@agent-eval-toolkit/agent-eval-runner`, or `eval-runner`). They read unambiguously in a bare package list, but the scope already says what the package is for, and the prefix repeats it. Lost on redundancy.
- _A different repo slug._ None has a case. Keeping `eval-kit` would leave the repo and the packages with different names, which is the confusion 0016 set out to remove.
- _Rename the repo before the integration PR._ This breaks the active review's URLs for no gain, since the rename only has to come before #89.
- _Dual-read_ (read `agent-eval-toolkit://snapshot` first, fall back to `eval-kit://snapshot`). It is safe for old producers. It also needs precedence rules (what if both are listed with different values?), a migration in each producer, tests, docs, and a date to drop the fallback that nobody can pick, since the runner can't see which producers remain. All of that buys a new spelling of an identifier nobody reads.
- _Breaking switch._ Rejected for the quiet degradation above, and for having to move every producer first, across repos, with no fixed order of merges.

**Consequences:**

- #86 sets `@agent-eval-toolkit/runner` and the new repository URL in `runner/package.json`, the release workflow, its fixtures and the lockfile. `--filter` commands, install examples and the bootstrap runbook use the new name. The new package name is also sent as the runner's MCP client name. If #89 confirms that the old package exists, its deprecation message will point to the replacement.
- #87 records "retained" with this decision's reasons and closes. It needs no code change. #88's docs say the resource is still `eval-kit://snapshot` and why, and the glossary and `runner/README.md` keep that spelling.
- No cross-repo change is needed, so the connectome contract and every producer stay as they are. If the connectome's pages need to mention the repo rename, that is separate work in that repo.
- A later change to the resource's shape is the moment to move the URI: introduce the new name alongside the old one (dual-read, new first) in that same change, and settle the schema-version question under #15 first. Also reopen if a producer or another project claims `eval-kit://`.
- One check this decision couldn't make: `npm view @alanbsmith/eval-kit-runner` returned 404 from this checkout, though 0016 says that package is already published. #89 verifies the registry state before it deprecates anything.
