import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCases, loadConfig, parseConfig } from "../src/config/load.js";
import { runEval } from "../src/runner/run.js";
import { TraceSchema, type Trace } from "../src/schemas/trace.js";
import { mockModel, textResult, toolResult } from "./helpers.js";

const example = path.resolve(import.meta.dirname, "../examples/stub-graph");
/** Model script for one icon-button run: search, three tool calls (one blocked), answer. */
const iconButtonScript = () => [
  toolResult([{ id: "s", name: "search_nodes", args: { query: "IconButton" } }]),
  toolResult([
    { id: "g", name: "get_related", args: { id: "c:icon-button", relation: "USES" } },
    { id: "m", name: "get_node", args: { id: "c:missing" } },
    { id: "d", name: "delete_node", args: { id: "c:button" } },
  ]),
  textResult("trashIcon and plusIcon."),
];

/** Text of the first content block of a raw MCP result. */
function firstText(result: unknown): string {
  const text = (result as { content?: Array<{ text?: unknown }> } | null)?.content?.[0]?.text;
  if (typeof text !== "string") throw new Error("result has no text content");
  return text;
}

let outDir: string;

beforeEach(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), "eval-runner-"));
});
afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

async function readTraces(file: string): Promise<Trace[]> {
  const text = await readFile(file, "utf8");
  return text
    .trim()
    .split("\n")
    .map((l) => TraceSchema.parse(JSON.parse(l)));
}

describe("runEval against the stub graph MCP server", () => {
  it("writes one valid trace per case × repeat with raw MCP results", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    const [c] = await loadCases(path.join(example, "cases.jsonl"));
    loaded.config.repeats = 2;
    // concurrency 1 so the shared script queue is consumed in order
    loaded.config.concurrency = 1;
    const { model } = mockModel([...iconButtonScript(), ...iconButtonScript()]);

    const summary = await runEval({ loaded, cases: [c!], outDir, model, mcp: { stderr: "ignore" } });
    expect(summary).toMatchObject({ traces: 2, errors: 0 });

    const traces = await readTraces(summary.outFile);
    expect(traces.map((t) => t.repeat)).toEqual([0, 1]);
    const t = traces[0]!;
    expect(t).toMatchObject({
      schemaVersion: 1,
      configHash: loaded.hash,
      caseId: "icon-button-a11y",
      stopReason: "end_turn",
      finalAnswer: "trashIcon and plusIcon.",
      snapshot: { id: "stub-design-system", version: "2026-11-14" },
      snapshotStatus: "verified",
      model: { requested: "anthropic:claude-sonnet-5-5", provider: "mock", modelId: "mock-model" },
      mcpServers: [
        {
          name: "graph",
          serverName: "stub-graph",
          serverVersion: "0.1.0",
          snapshot: { id: "stub-design-system", version: "2026-11-14" },
        },
      ],
    });
    // allow-list kept the write tool out
    expect(t.tools.map((x) => x.name)).toEqual(["search_nodes", "get_node", "get_related"]);
    expect(t.tools[0]!.inputSchema).toMatchObject({ type: "object", properties: { query: { type: "string" } } });

    const [search] = t.turns[0]!.steps[0]!.toolCalls;
    expect(search!.result).toMatchObject({ content: [{ type: "text" }] });
    expect(JSON.parse(firstText(search!.result))).toContainEqual({
      id: "c:icon-button",
      label: "Component",
      name: "IconButton",
    });
    expect(search!.latencyMs).toBeGreaterThan(0);

    const [related, missing, del] = t.turns[0]!.steps[1]!.toolCalls;
    expect(JSON.parse(firstText(related!.result))).toHaveLength(2);
    expect(missing).toMatchObject({ isError: true, error: null, server: "graph" });
    expect(del).toMatchObject({
      isError: true,
      server: null,
      result: null,
      error: 'tool "delete_node" is not available',
    });
    expect(traces[0]!.traceId).not.toBe(traces[1]!.traceId);
    expect(traces[0]!.runId).toBe(traces[1]!.runId);

    const saved = JSON.parse(await readFile(summary.configFile, "utf8"));
    expect(saved.configHash).toBe(loaded.hash);
  });

  it("records provider warnings per step and lists ignored settings", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.settings.temperature = 0;
    loaded.config.repeats = 1;
    const ignored = { type: "unsupported", feature: "temperature", details: "temperature is not supported" };
    const { model } = mockModel([
      toolResult([{ id: "s", name: "search_nodes", args: { query: "Button" } }], "", [ignored]),
      textResult("done", [ignored, { type: "other", message: "something else" }]),
    ]);
    const [c] = await loadCases(path.join(example, "cases.jsonl"));
    const summary = await runEval({ loaded, cases: [c!], outDir, model, mcp: { stderr: "ignore" } });
    const [t] = await readTraces(summary.outFile);
    expect(t!.model.settings.temperature).toBe(0);
    expect(t!.model.ignoredSettings).toEqual(["temperature"]);
    expect(t!.turns[0]!.steps[1]!.warnings).toEqual([
      { type: "unsupported", feature: "temperature", message: "temperature is not supported" },
      { type: "other", feature: null, message: "something else" },
    ]);
  });

  it("leaves ignoredSettings empty when the provider accepts everything", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.repeats = 1;
    const { model } = mockModel([textResult("no tools needed")]);
    const [c] = await loadCases(path.join(example, "cases.jsonl"));
    const summary = await runEval({ loaded, cases: [c!], outDir, model, mcp: { stderr: "ignore" } });
    const [t] = await readTraces(summary.outFile);
    expect(t!.model.ignoredSettings).toEqual([]);
    expect(t!.model.settings).not.toHaveProperty("temperature");
  });

  it("on a failure, stops new runs but finishes and writes in-flight ones", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.repeats = 3;
    loaded.config.concurrency = 2;
    const { model } = mockModel([textResult("a"), textResult("b"), textResult("c")]);
    const [c] = await loadCases(path.join(example, "cases.jsonl"));
    const seen: number[] = [];
    const run = runEval({
      loaded,
      cases: [c!],
      outDir,
      model,
      mcp: { stderr: "ignore" },
      onTrace: (t) => {
        seen.push(t.repeat);
        throw new Error("callback failed");
      },
    });
    await expect(run).rejects.toThrow("callback failed");
    // both in-flight runs completed; the third never started
    expect(seen.toSorted((a, b) => a - b)).toEqual([0, 1]);
    const file = (await readdir(outDir)).find((f) => f.endsWith(".jsonl"));
    expect(await readTraces(path.join(outDir, file!))).toHaveLength(2);
  });

  it("abort stops new runs but lets the in-flight run finish normally", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.repeats = 3;
    loaded.config.concurrency = 1;
    const abort = new AbortController();
    // Abort while the first run's model call is in flight.
    const { model } = mockModel([textResult("a"), textResult("b")]);
    const generate = model.generate.bind(model);
    model.generate = async (req) => {
      abort.abort();
      return generate(req);
    };
    const [c] = await loadCases(path.join(example, "cases.jsonl"));
    const summary = await runEval({
      loaded,
      cases: [c!],
      outDir,
      model,
      abortSignal: abort.signal,
      mcp: { stderr: "ignore" },
    });
    expect(summary).toMatchObject({ traces: 1, errors: 0 });
    const [t] = await readTraces(summary.outFile);
    expect(t).toMatchObject({ stopReason: "end_turn", finalAnswer: "a" });
  });

  it("fails before any model call when the server reports a different snapshot", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.snapshot = { id: "stub-design-system", version: "1999-01-01" };
    const { model, mock } = mockModel([]);
    const cases = await loadCases(path.join(example, "cases.jsonl"));
    await expect(runEval({ loaded, cases, outDir, model, mcp: { stderr: "ignore" } })).rejects.toThrow(
      'mcp server "graph" reports snapshot stub-design-system@2026-11-14, but the config says stub-design-system@1999-01-01',
    );
    expect(mock.doGenerateCalls).toHaveLength(0);
  });

  it("runs but marks the snapshot unverified when no server reports one", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.repeats = 1;
    loaded.config.mcpServers[0]!.env.SNAPSHOT_RESOURCE = "off";
    const { model } = mockModel([textResult("done")]);
    const [c] = await loadCases(path.join(example, "cases.jsonl"));
    const summary = await runEval({ loaded, cases: [c!], outDir, model, mcp: { stderr: "ignore" } });
    const [t] = await readTraces(summary.outFile);
    expect(t).toMatchObject({ snapshotStatus: "unverified", stopReason: "end_turn", error: null });
    expect(t!.mcpServers[0]!.snapshot).toBeNull();
  });

  it("fails before any model call when an allow-listed tool doesn't exist", async () => {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.mcpServers[0]!.allowTools = ["search_nodes", "find_everything"];
    const { model, mock } = mockModel([]);
    const cases = await loadCases(path.join(example, "cases.jsonl"));
    await expect(runEval({ loaded, cases, outDir, model, mcp: { stderr: "ignore" } })).rejects.toThrow(
      /allowTools not offered by server: find_everything/,
    );
    expect(mock.doGenerateCalls).toHaveLength(0);
  });

  it("fails fast when a server can't start", async () => {
    const loaded = parseConfig(
      {
        schemaVersion: 1,
        model: "anthropic:x",
        mcpServers: [{ name: "bad", command: "definitely-not-a-command-xyz" }],
      },
      example,
    );
    const { model } = mockModel([]);
    await expect(
      runEval({
        loaded,
        cases: [{ schemaVersion: 1, id: "a", turns: [{ role: "user", content: "q" }] }],
        outDir,
        model,
        mcp: { stderr: "ignore" },
      }),
    ).rejects.toThrow(/mcp server "bad" failed to start/);
  });

  it("checks the API key when using a real provider", async () => {
    const loaded = parseConfig({ schemaVersion: 1, model: "anthropic:claude-sonnet-5-5" });
    const saved = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      await expect(runEval({ loaded, cases: [], outDir })).rejects.toThrow(/ANTHROPIC_API_KEY is not set/);
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
    }
  });
});
