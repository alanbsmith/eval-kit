# @eval-kit/runner

Runs eval cases against a model with MCP tools and writes one JSONL trace line per run. No grading: graders read the traces afterwards.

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
  - **Hash** = SHA-256 of canonical JSON after defaults, over what can change a single run's behaviour. `name`, `repeats`, `concurrency` and `settings.maxRetries` are left out, so traces with the same hash are comparable.
- **Trace** (`trace.ts`, always written with `schemaVersion: 1`): ids, config hash, resolved provider/model and settings (with `ignoredSettings` the provider dropped), snapshot, MCP server versions, the exact tool list, turns → steps → tool calls (args, `executed`, raw MCP result, latency, error), final answer, usage, stop reason. A turn that hits `maxSteps` records the last step's tool calls with `executed: false` without running them.

## Layout

- `src/model/ai-sdk.ts`: the only file in `src/` importing the Vercel AI SDK (tests also use `ai/test` mocks). It makes one model call per step with no tool execution. To add a provider, add an entry to `PROVIDERS` and the same key to `registry` in that file, plus its `@ai-sdk/*` package.
- `src/mcp/host.ts`: starts stdio servers with the official MCP SDK, applies allow-lists, times calls.
- `src/agent/loop.ts`: the agent loop (`BuiltInAgent`, behind the `AgentAdapter` interface).
- `src/runner/run.ts`: runs cases × repeats with fresh servers per run and fails fast before any model call.
- `examples/stub-graph/`: stand-in graph MCP server over `snapshot.json`.

To point at the real graph server, change `mcpServers[0]` (`command`, `args`, snapshot env) and `snapshot` in a copy of `run.json`.
