---
summary: Milestone 2, Shared formats. Why the formats get their own package and what finishes it.
updated: 2026-12-05
links: ["https://github.com/alanbsmith/eval-kit/milestone/2"]
---

# 2. Shared formats

## Why

The tools are joined by file formats, not by code ([README](../../README.md), "How it fits together"). The formats live inside the runner for now, so the grader and viewer would have to depend on the runner to read them. [0008](../decisions/0008-pnpm-workspace-now-separate-packages-later.md) plans a `packages/schemas` package for them.

## Why now

It's second in the order on the board's README. No other reason is recorded.

## Done when

The milestone's description on GitHub: "Case, config, trace and grade formats live in their own package, with JSON Schema, interfaces and folder conventions."

## Log

- 2026-12-05: file created. The versioning policy for formats (#15) is still an [open question](../open-questions.md).
