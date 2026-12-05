---
summary: Tools come from MCP servers over stdio through the official MCP SDK client, not the AI SDK's MCP client.
status: proposed
decided-by: owner, on a recommendation
date: 2026-11-15
updated: 2026-12-05
links: ["#43"]
---

# 0004: Official MCP SDK client for tools

**Decision:** tools come from MCP servers over stdio, using `@modelcontextprotocol/sdk`'s client, not the AI SDK's MCP client.

**Why:** from #43: "It's the protocol's reference implementation." And: "It returns raw tool results and lets us time each call, which the traces need." Each run gets fresh servers "so no state leaks between runs", with an optional allow-list per server.

**Weighed:** the AI SDK's MCP client, which #42 also calls out as having changed across major versions ([0003](0003-own-agent-loop-on-a-thin-ai-sdk-layer.md)). #43 gives no other comparison.

**Consequences:** traces keep the raw MCP result and per-call latency.
