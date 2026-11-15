import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/load.js";
import { McpHost } from "../src/mcp/host.js";

const example = path.resolve(import.meta.dirname, "../examples/stub-graph");
let host: McpHost;

beforeAll(async () => {
  const { config, baseDir } = await loadConfig(path.join(example, "run.json"));
  host = await McpHost.start(config.mcpServers, { baseDir, stderr: "ignore" });
});
afterAll(() => host.close());

describe("McpHost.call", () => {
  it("passes object args through and returns the raw result plus model text", async () => {
    const r = await host.call("get_node", { id: "c:button" });
    expect(r).toMatchObject({ server: "graph", isError: false, error: null });
    expect(JSON.parse(r.output)).toMatchObject({ id: "c:button", name: "Button" });
    expect(r.result).toMatchObject({ content: [{ type: "text", text: r.output }] });
  });

  it("treats missing args as {}", async () => {
    const r = await host.call("search_nodes", undefined);
    // the server's own validation rejects the missing `query`
    expect(r).toMatchObject({ server: "graph", isError: true });
  });

  it("rejects non-object args without calling the server", async () => {
    for (const args of [["c:button"], "c:button", 42]) {
      const r = await host.call("get_node", args);
      expect(r).toMatchObject({
        server: "graph",
        result: null,
        isError: true,
        error: 'arguments for tool "get_node" must be a JSON object',
        latencyMs: 0,
      });
    }
  });

  it("reports unknown and filtered-out tools to the model as errors", async () => {
    for (const name of ["no_such_tool", "delete_node"]) {
      const r = await host.call(name, {});
      expect(r).toMatchObject({ server: null, isError: true, output: `Error: tool "${name}" is not available` });
    }
  });

  it("reads the snapshot the server reports, separately from its own version", () => {
    expect(host.servers[0]).toMatchObject({
      serverName: "stub-graph",
      serverVersion: "0.1.0",
      snapshot: { id: "stub-design-system", version: "2026-11-14" },
    });
  });

  it("doesn't expose the snapshot resource as a tool", () => {
    expect(host.tools.map((t) => t.name)).not.toContain("snapshot");
  });

  it("derives the model tool list from the recorded tool info", () => {
    expect(host.tools.map((t) => t.name)).toEqual(host.toolInfo.map((t) => t.name));
    expect(host.tools[0]).toMatchObject({ name: "search_nodes", inputSchema: { type: "object" } });
  });
});
