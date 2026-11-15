# @eval-kit/runner

Runs eval cases against a model with MCP tools and writes one JSONL trace line per run. No grading: graders read the traces afterward.

Part of the eval-kit pnpm workspace: install from the repo root (see the [root README](../README.md) for Node, pnpm, scripts and commit conventions), then run from this folder:

```bash
cd runner
cp .env.example .env   # then set ANTHROPIC_API_KEY
pnpm eval-run --config examples/stub-graph/run.json --cases examples/stub-graph/cases.jsonl
```

`pnpm eval-run` runs the CLI from source and loads `.env` if present. The published `eval-run` binary reads keys from the environment only; each user supplies their own.

Each invocation writes `runs/<timestamp>_<hash12>.jsonl` (traces) and `.config.json` (the parsed config and its hash).

## Formats (`src/schemas/`, Zod, all at `schemaVersion: 1`)

- **Case** (`case.ts`): `id`, `turns` (exactly one user turn for now), optional `expected`. Extra fields are kept. `schemaVersion` is optional in case files and defaults to 1, so hand-written cases can leave it out.
- **Config** (`config.ts`): `schemaVersion` (required), `model` (`provider:model`), `system`, `settings`, `maxSteps`, `repeats`, `concurrency`, `mcpServers[]` (`command`, `args`, `env` with `${VAR}` expansion, `cwd`, `allowTools`), `snapshot` (optional; when given, `id` and `version` are both required, and the version is part of the hash, so bump it whenever the data changes).
  - **Hash** = SHA-256 of canonical JSON after defaults, over what can change a single run's behavior. `name`, `repeats`, `concurrency` and `settings.maxRetries` are left out, so traces with the same hash are comparable.
- **Trace** (`trace.ts`, always written with `schemaVersion: 1`): ids, config hash, resolved provider/model and settings (with `ignoredSettings` the provider dropped), snapshot and `snapshotStatus`, MCP server versions and reported snapshots, the exact tool list, turns → steps → tool calls (args, `executed`, raw MCP result, latency, error), final answer, usage, stop reason. A turn that hits `maxSteps` records the last step's tool calls with `executed: false` without running them.

## Layout

- `src/model/ai-sdk.ts`: the only file in `src/` importing the Vercel AI SDK (tests also use `ai/test` mocks). It makes one model call per step with no tool execution. To add a provider, add an entry to `PROVIDERS` and the same key to `registry` in that file, plus its `@ai-sdk/*` package.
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
