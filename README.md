# eval-kit

Tools for building, running and grading agent evals. A pnpm workspace; packages so far:

- [`runner/`](runner/README.md) (`@eval-kit/runner`): runs JSONL eval cases against a model with MCP tools and writes JSONL traces.

## Setup

Requires Node 26 (`nvm use` reads `.nvmrc`) and pnpm (the version is pinned in `packageManager`).

```bash
nvm use
pnpm install   # also installs the git hooks
```

## Scripts (run from the repo root)

| Script                              | What it does                                                         |
| ----------------------------------- | -------------------------------------------------------------------- |
| `pnpm check`                        | Everything CI runs: format check, lint, typecheck, test, build, knip |
| `pnpm format` / `pnpm format:check` | Prettier: write / check                                              |
| `pnpm lint` / `pnpm lint:fix`       | oxlint with type-aware rules; warnings fail                          |
| `pnpm typecheck`, `test`, `build`   | Run in every package                                                 |
| `pnpm knip`                         | Unused files, exports and dependencies                               |

## Tooling

- **Prettier** formats everything (`.prettierrc.json`: 120 columns, otherwise defaults). `.editorconfig` matches it for editors.
- **oxlint** lints (`.oxlintrc.json`). It's used instead of ESLint because typescript-eslint doesn't support TypeScript 7 yet; type-aware rules (`no-floating-promises` and friends) run through `oxlint-tsgolint`, which is built on TypeScript 7. Two rules are off on purpose:
  - `no-await-in-loop`: the code runs things in sequence deliberately (tool calls in the model's order, server start-up, run workers).
  - `typescript/no-unsafe-type-assertion`: it flags the intentional casts at SDK and JSON boundaries.
- **knip** (`knip.json`) finds dead code and unused dependencies.
- **CI** (`.github/workflows/ci.yml`) runs `pnpm check` on pushes to `main` and on pull requests, and checks every commit message in a pull request. Tests use mock models, so CI needs no API key.

## Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), checked by commitlint (`commitlint.config.js`):

```
type(scope): subject in lower case
```

- **type**: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`, `style`, `revert`.
- **scope** (optional): `runner`, `repo`, `ci` or `deps`. Add new packages to `scope-enum` as they arrive.

Git hooks (husky):

- **pre-commit** runs lint-staged: oxlint `--fix` and Prettier on staged files.
- **commit-msg** runs commitlint.

Hooks run `pnpm`, so a GUI git client needs Node 26 and pnpm on its `PATH`. If commits from one fail with "pnpm: not found", add your nvm setup to `~/.config/husky/init.sh`.
