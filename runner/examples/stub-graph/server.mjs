#!/usr/bin/env node
// Stand-in for the graph MCP server: read-only tools over a JSON snapshot.
// SNAPSHOT_PATH points at the snapshot file (default: ./snapshot.json).
// The server reports which snapshot it loaded through the `eval-kit://snapshot` resource,
// which the runner checks against the config.
//
// Test hooks:
// - SNAPSHOT_RESOURCE=off: don't offer the resource
// - SNAPSHOT_RESOURCE=list-error: declare resources but fail resources/list
// - TOOL_DELAY_MS=<ms>: wait this long before answering search_nodes or get_node
// - SNAPSHOT_REPORT_FILE=<path>: serve the report text from this file, read on each request
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListResourcesRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

const snapshotPath = process.env.SNAPSHOT_PATH ?? new URL("./snapshot.json", import.meta.url).pathname;
const snapshot = Object.freeze(JSON.parse(readFileSync(snapshotPath, "utf8")));
const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));

const server = new McpServer({ name: "stub-graph", version: "0.1.0" });
const toolDelayMs = Number(process.env.TOOL_DELAY_MS ?? 0);
const delay = () => new Promise((resolve) => setTimeout(resolve, toolDelayMs));
const json = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const fail = (message) => ({ isError: true, content: [{ type: "text", text: message }] });

server.registerTool(
  "search_nodes",
  {
    description: "Search graph nodes by name or description. Returns id, label and name for each match.",
    inputSchema: {
      query: z.string().describe("Case-insensitive text to find"),
      limit: z.number().int().positive().max(50).optional(),
    },
  },
  async ({ query, limit = 10 }) => {
    await delay();
    const q = query.toLowerCase();
    const hits = snapshot.nodes
      .filter((n) => n.name.toLowerCase().includes(q) || (n.description ?? "").toLowerCase().includes(q))
      .slice(0, limit)
      .map(({ id, label, name }) => ({ id, label, name }));
    return json(hits);
  },
);

server.registerTool(
  "get_node",
  { description: "Get one node with all its properties.", inputSchema: { id: z.string() } },
  async ({ id }) => {
    await delay();
    return byId.has(id) ? json(byId.get(id)) : fail(`node not found: ${id}`);
  },
);

server.registerTool(
  "get_related",
  {
    description: "List nodes connected to a node, optionally filtered by relationship type.",
    inputSchema: { id: z.string(), relation: z.string().optional().describe("e.g. USES, VARIANT_OF") },
  },
  async ({ id, relation }) => {
    if (!byId.has(id)) return fail(`node not found: ${id}`);
    const rels = snapshot.edges
      .filter((e) => (e.from === id || e.to === id) && (!relation || e.type === relation))
      .map((e) => {
        const otherId = e.from === id ? e.to : e.from;
        const other = byId.get(otherId);
        return { relation: e.type, direction: e.from === id ? "out" : "in", id: otherId, name: other?.name };
      });
    return json(rels);
  },
);

// Write tool that exists on the server but should be kept out by allowTools.
server.registerTool(
  "delete_node",
  { description: "Delete a node. (Not allowed in evals.)", inputSchema: { id: z.string() } },
  async () => fail("snapshot is read-only"),
);

if (process.env.SNAPSHOT_RESOURCE !== "off") {
  server.registerResource(
    "snapshot",
    "eval-kit://snapshot",
    { title: "Snapshot", description: "The data snapshot this server reads.", mimeType: "application/json" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: process.env.SNAPSHOT_REPORT_FILE
            ? readFileSync(process.env.SNAPSHOT_REPORT_FILE, "utf8")
            : JSON.stringify({ id: snapshot.id, version: snapshot.version }),
        },
      ],
    }),
  );
  if (process.env.SNAPSHOT_RESOURCE === "list-error") {
    server.server.setRequestHandler(ListResourcesRequestSchema, () => {
      throw new Error("resources/list is not implemented");
    });
  }
}

await server.connect(new StdioServerTransport());
