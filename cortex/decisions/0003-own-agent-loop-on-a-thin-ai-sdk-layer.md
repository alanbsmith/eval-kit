---
summary: The runner runs its own agent loop and calls the Vercel AI SDK one step at a time, behind its own Model interface.
status: accepted
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#42", "runner/src/model/ai-sdk.ts"]
---

# 0003: Own agent loop on a thin AI SDK layer

**Decision:** the runner calls the Vercel AI SDK one step at a time (no `stopWhen`, no tool `execute`) and runs its own loop. Only `runner/src/model/ai-sdk.ts` imports the SDK; everything else uses the runner's own `Model` interface.

**Why:** from #42:

- "The SDK's multi-step helpers and MCP client changed across major versions; the core single call has been stable."
- "We define step boundaries, max steps and stop reasons, and record exactly what we need."
- "The model layer can be swapped (or a provider SDK used directly) by replacing one file."

**Weighed:** LangChain. #42 says it "was not used as the foundation: its prompt formatting and tool-call handling would mix into model comparisons, and the loop is small."

**Consequences:** the AI SDK stays out of the public file formats, so other adapters (LangGraph, Claude Code agents) can join later: see the README's "A thin model layer" principle.
