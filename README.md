# Eval Kit

Tools for building, running, and grading agent evals, plus the shared file formats that connect them.

## Why

An agent's end-to-end answer, on its own, doesn't tell you which layer broke. The agent may have chosen the wrong tool, passed the wrong arguments, got the right data back and misread it, or the data may simply not have been there. Eval Kit records a **full trace** of every run: each tool call with its arguments, raw result and latency, and the final answer. Each run can then be graded on two things:

- **Retrieval:** did the agent ask for the right things, and did the facts it needed come back?
- **Answer:** given what came back, is the answer correct and supported by it?

That gives you a per-layer diagnosis without a separate test suite per layer. The traces are also the raw material for **error analysis**: read real runs, note what went wrong, group the notes into failure modes, then build cases and graders for the failures that keep recurring.

> Note: Eval Kit covers the non-deterministic layers. Deterministic layers, such as database queries and MCP tools, should still be tested with ordinary unit and contract tests.

## How it fits together

Four tools, joined by versioned file formats rather than by code:

| Package              | Status  | What it does                                                                                                                          |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [`runner/`](runner/) | Working | Runs cases against a `provider:model` with tools from MCP servers, repeats each case, and writes one JSONL trace per run. No grading. |
| `evals`              | Planned | Produces eval cases: questions and scenarios.                                                                                         |
| `grader`             | Planned | Reads traces after the fact and writes grade results. Deterministic checks and LLM judges share one output shape.                     |
| `viewer`             | Planned | Trace viewer and annotation screen, the main input to error analysis.                                                                 |

The chart below shows how they work together.

```mermaid
flowchart LR
  evals[evals] -- cases.jsonl --> runner[runner]
  config[/"run config<br/>model, tools, prompt, settings"/] --> runner
  runner -- traces.jsonl --> grader[grader]
  runner -- traces.jsonl --> viewer[viewer]
  grader -- grades.jsonl --> viewer

  classDef planned stroke-dasharray: 5 5
  class evals,grader,viewer planned
```

> Note: Rectangles are tools, arrow labels are the files passed between them, and dashed tools are planned. The run config is hashed, and the hash is stored on every trace. Annotations made in the viewer drive error analysis, which feeds new cases back into evals.

## Principles

- **Run first, grade later.** The runner never grades. Grading reads stored traces, so old runs can be re-graded whenever a judge changes, with no need to run them again.
- **Record everything.** Traces keep raw tool results, per-step tokens and latency, the exact tool list the model saw, and the resolved model and settings, including any the provider ignored.
- **Comparable runs.** Each run config gets a hash covering everything that changes behavior (model, prompt, settings, tools, data snapshot), and every trace carries it. Graph data is pinned to a versioned, read-only snapshot.
- **Repeat runs.** Agents vary from run to run, so each case runs several times (3–5 is typical).
- **A thin model layer.** You choose `provider:model` and go. The Vercel AI SDK sits underneath but stays out of the public formats, so it can be swapped out or joined by other adapters, such as LangGraph or Claude Code agents, later.
- **Single-turn first.** Cases already store `turns` as an array, so multi-turn support won't change the formats.
- **Shared standards.** The formats are Zod schemas, and every file carries a `schemaVersion` so tools can tell which version they're reading. People using eval-kit should create, run and grade evals the same way.

## Quick start

```bash
nvm use && pnpm install
cd runner && cp .env.example .env   # then set ANTHROPIC_API_KEY
pnpm eval-run --config examples/stub-graph/run.json --cases examples/stub-graph/cases.jsonl --case icon-button-icons
```

This runs one case three times against a small stub graph MCP server and prints where the traces were written. See the [runner README](runner/README.md) for the config and trace formats.

## Development

### Setup

Requires Node 26 (`nvm use` reads `.nvmrc`) and pnpm (the version is pinned in `packageManager`).

```bash
nvm use
pnpm install   # also installs the git hooks
```

### Scripts (run from the repo root)

| Script                              | What it does                                                         |
| ----------------------------------- | -------------------------------------------------------------------- |
| `pnpm check`                        | Everything CI runs: format check, lint, typecheck, test, build, knip |
| `pnpm format` / `pnpm format:check` | Prettier: write / check                                              |
| `pnpm lint` / `pnpm lint:fix`       | oxlint with type-aware rules; warnings fail                          |
| `pnpm typecheck`, `pnpm build`      | Run in every package                                                 |
| `pnpm test`                         | Run release script tests and every package's tests                   |
| `pnpm knip`                         | Unused files, exports and dependencies                               |

### Tooling

- **Prettier** formats everything (`.prettierrc.json`: 120 columns, otherwise defaults). `.editorconfig` matches it for editors.
- **oxlint** lints (`.oxlintrc.json`). It's used instead of ESLint because typescript-eslint doesn't support TypeScript 7 yet; type-aware rules (`no-floating-promises` and friends) run through `oxlint-tsgolint`, which is built on TypeScript 7. Two rules are off on purpose:
  - `no-await-in-loop`: the code runs things in sequence deliberately (tool calls in the model's order, server start-up, run workers).
  - `typescript/no-unsafe-type-assertion`: it flags the intentional casts at SDK and JSON boundaries.
- **knip** (`knip.json`) finds dead code and unused dependencies.
- **CI** (`.github/workflows/ci.yml`) runs the same checks as `pnpm check` on pushes to `main`, on pull requests, and from the Release workflow, as separate steps (Format, Lint, Typecheck, Test, Build, Unused code) so a PR shows which one failed, and every failure at once. It also checks every commit message in a pull request. Tests use mock models, so CI needs no API key.
- **GitHub Actions security:**
  - Every external action is pinned to a full commit SHA with its release in a comment, like `actions/checkout@3d3c42e… # v7.0.1`, because version tags can be moved to other code. Look up a release's SHA with `gh api repos/OWNER/REPO/git/ref/tags/TAG` (dereference it if it's an annotated tag).
  - Dependabot (`.github/dependabot.yml`) opens a weekly grouped PR that updates the SHAs and comments, waiting 7 days after each release.
  - The **Actions audit** workflow (`.github/workflows/actions-audit.yml`) runs [zizmor](https://docs.zizmor.sh/) for security issues and [actionlint](https://github.com/rhysd/actionlint) for mistakes whenever `.github/` changes, and weekly. To run them locally: `brew install zizmor actionlint`, then `GH_TOKEN=$(gh auth token) zizmor .github` and `actionlint`. Without a token, zizmor runs offline and skips the checks that verify pinned SHAs and known-vulnerable actions.

### Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), checked by commitlint (`commitlint.config.js`):

```
type(scope): Subject in sentence case
```

- **type**: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`, `style`, `revert`.
- **scope**: the package the change is for, currently only `runner`. Leave it out for changes that aren't for one package, such as `chore: Add CI workflow`. Add new packages to `scope-enum` as they arrive.
- **subject**: starts with a capital letter, like a sentence. Acronyms and code names are fine, as in `fix(runner): Use toSorted() for MCP tool names`.

Git hooks (husky):

- **pre-commit** runs lint-staged: oxlint `--fix` and Prettier on staged files.
- **commit-msg** runs commitlint.

Hooks run `pnpm`, so a GUI git client needs Node 26 and pnpm on its `PATH`. If commits from one fail with "pnpm: not found", add your nvm setup to `~/.config/husky/init.sh`.

### Releases

See [Releasing Eval Kit](RELEASING.md) for stable releases, alpha prereleases, and repository setup.
