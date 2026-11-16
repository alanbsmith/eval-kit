# @alanbsmith/eval-kit-runner

Runs eval cases against a model with MCP tools and writes one JSONL trace line per run. No grading: graders read the traces afterward.

Part of the eval-kit pnpm workspace: install from the repo root (see the [root README](../README.md) for Node, pnpm, scripts and commit conventions), then run from this folder:

```bash
cd runner
cp .env.example .env   # then set ANTHROPIC_API_KEY
pnpm eval-run --config examples/stub-graph/run.json --cases examples/stub-graph/cases.jsonl
```

`pnpm eval-run` runs the CLI from source and loads `.env` if present. The published `eval-run` binary reads keys from the environment only; each user supplies their own.

Each invocation writes `runs/<timestamp>_<hash12>.jsonl` (traces) and `.config.json` (the parsed config and its hash).

## Formats (`src/schemas/`, Zod; cases and configs at `schemaVersion: 1`, traces at `2`)

- **Case** (`case.ts`): `id`, `turns` (exactly one user turn for now), optional `expected`. Extra fields are kept. `schemaVersion` is optional in case files and defaults to 1, so hand-written cases can leave it out.
- **Config** (`config.ts`): `schemaVersion` (required), `model` (`provider:model`), `system`, `settings`, `maxSteps`, `repeats`, `concurrency`, `maxConsecutiveErrors`, `mcpServers[]` (`command`, `args`, `env` with `${VAR}` expansion, `cwd`, `allowTools`, `toolTimeoutMs`: how long one tool call may take, default 60000; a call that exceeds it is a tool error and the run continues; part of the hash), `snapshot` (optional; when given, `id` and `version` are both required, and the version is part of the hash, so bump it whenever the data changes), `pricing` (optional prices by model id, USD per million tokens; see Cost controls).
  - **Hash** = SHA-256 of canonical JSON after defaults, over what can change a single run's behavior. `name`, `repeats`, `concurrency`, `maxConsecutiveErrors`, `settings.maxRetries` and `pricing` are left out (`UNHASHED_CONFIG_KEYS` in `src/config/load.ts`), so traces with the same hash are comparable.
- **Trace** (`trace.ts`, always written with `schemaVersion: 2`): ids, config hash, resolved provider/model and settings (with `ignoredSettings` the provider dropped) and the `price` used, snapshot and `snapshotStatus`, MCP server versions and reported snapshots, the exact tool list, turns → steps → tool calls (args, `executed`, raw MCP result, latency, error), final answer, usage, cost (`costUsd` per step and per run), stop reason, and any `error` (`stage`, `name`, `message`, and `fatal: true` when retrying can't succeed). A turn that hits `maxSteps` records the last step's tool calls with `executed: false` without running them. Version 2 added the cost fields; tools reading traces should check `schemaVersion`.

## Cost controls

A full run is cases × repeats, and agent costs are heavy-tailed: one question that re-reads a growing context can cost many times a simple lookup. So count before you spend:

```bash
# 1. A cheap first run: one case per shape × source (`shape` and `source` case fields), one repeat, capped.
pnpm eval-run --config run.json --cases cases.jsonl --pilot --max-cost 2
# 2. Project the full run from what the pilot actually cost. Makes no model calls.
pnpm eval-run --config run.json --cases cases.jsonl --estimate-from runs/<pilot>.jsonl
# 3. The full run, with a cap.
pnpm eval-run --config run.json --cases cases.jsonl --max-cost 40
```

- **Costs in traces:** every step has `costUsd`, every trace has a total `costUsd`, and `model.price` records the rates used, so costs can be recomputed if a price was wrong. A model with no price gets `null`, never a misleading $0.
- **Prices** are USD per million tokens (input, output, cache read, cache write; Haiku 5.5 also has higher rates above 100K input tokens). The built-in table in `src/model/pricing.ts` covers current Claude models as of `DEFAULT_PRICING_AS_OF`. Add or override models under `pricing` in the config. Check prices before quoting dollar figures.
- **`--max-cost <usd>`** is a cap for the whole command. It stops starting new runs once recorded spend reaches it; runs already in flight finish, so the total can go over by up to `concurrency` runs. It refuses to start if the model has no price.
- **`--estimate-from`** projects by case `shape` × `source`: each group's mean measured cost × its planned runs (likely), and its most expensive measured run × planned runs (ceiling). A group the pilot didn't cover uses runs of the same shape, then all runs, and the output says which. It looks up shapes in the whole case file (so `--case` only narrows what's planned), leaves out traces with no cost and runs of unknown cases, and warns when the traces came from a different config.
- **Failed model calls aren't counted.** A model call that fails records no step, so it adds no tokens or cost; failed API requests generally aren't billed, but totals and the cap only count calls that completed.

## Failed runs and the circuit breaker

A run whose trace has an `error` (a model call that failed after its retries, an MCP server that failed, the model finishing with reason `error`) is a failed run. One failed run doesn't stop a batch: its trace is written and the next run starts. But a broken setup fails every run, so the runner stops starting new runs:

- after `maxConsecutiveErrors` failed runs in a row (default 3; a successful run resets the count), or
- at once on a fatal error, one that retrying can't fix: authentication or permission failures, unknown models (HTTP 401, 403, 404) and a missing API key. Its trace's `error` has `fatal: true`. A 400 counts instead of stopping at once, since some depend on the case (a prompt that's too long).

Runs already in flight finish. The summary's `stopped` is `{ by: "errors", error }` with the error that tripped it, and the CLI prints why. Runs that end at `maxSteps`, hit tool errors or give wrong answers are results, not failures, and never count. `maxConsecutiveErrors: 0` turns the breaker off. Decided in eval-kit#6.

## Layout

- `src/model/ai-sdk.ts`: the only file in `src/` importing the Vercel AI SDK (tests also use `ai/test` mocks). It makes one model call per step with no tool execution. To add a provider, add an entry to `PROVIDERS` in that file (the registry is built from it), plus its `@ai-sdk/*` package.
- `src/mcp/host.ts`: starts stdio servers with the official MCP SDK, applies allow-lists, times calls.
- `src/agent/loop.ts`: the agent loop (`BuiltInAgent`, behind the `AgentAdapter` interface).
- `src/runner/run.ts`: runs cases × repeats with fresh servers per run and fails fast before any model call.
- `examples/stub-graph/`: stand-in graph MCP server over `snapshot.json`.

To point at the real graph server, change `mcpServers[0]` (`command`, `args`, snapshot env) and `snapshot` in a copy of `run.json`.

## Snapshot verification

`snapshot.version` in a config is only what someone typed. To check it, an MCP server reports which data it loaded through an MCP **resource** (not a tool, so the model never sees it).

### What a server needs to do

1. Declare the `resources` capability.
2. List a concrete resource (not a resource template) with URI `eval-kit://snapshot` in `resources/list`.
3. Serve it from `resources/read` as **text** (not a binary blob) containing JSON: `{ "id": "<snapshot id>", "version": "<snapshot version>" }`. Both must be non-empty strings; extra fields are allowed.

`examples/stub-graph/server.mjs` does this in about 15 lines. A server that doesn't do step 1 or 2, or whose `resources/list` fails, is treated as not reporting a snapshot.

### What the runner does

It reads the report when servers start, before any model call, and again for each run's fresh servers, since the data could change partway through a batch. Each trace records the result as `snapshotStatus`, and each server's report as `mcpServers[].snapshot` (or `snapshotError` if it couldn't be read).

| Situation                                                       | At startup                        | If it changes mid-batch |
| --------------------------------------------------------------- | --------------------------------- | ----------------------- |
| Every server that reports a snapshot matches `id` and `version` | `verified`                        | —                       |
| The config has a `snapshot`, but no server reports one          | Runs with a warning: `unverified` | —                       |
| No snapshot configured or reported                              | `none`                            | —                       |
| A server reports a different snapshot                           | Fails before any model call       | `mismatch` error trace  |
| A server reports a snapshot, but the config has none            | Fails, showing what to add        | `mismatch` error trace  |
| A server lists the resource but its report can't be read        | Fails before any model call       | `invalid` error trace   |

A mid-batch error trace has an `mcp` error and no model calls; the other runs continue.
