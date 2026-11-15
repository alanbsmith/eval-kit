import { writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCases, loadConfig } from "../src/config/load.js";
import { runEval, type RunStart } from "../src/runner/run.js";
import { TraceSchema, type Trace } from "../src/schemas/trace.js";
import { mockModel, textResult } from "./helpers.js";

// End-to-end snapshot checks against the stub graph server and its test hooks
// (see examples/stub-graph/server.mjs).

const example = path.resolve(import.meta.dirname, "../examples/stub-graph");
const reported = { id: "stub-design-system", version: "2026-11-14" };
let dir: string;
let reportFile: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "eval-runner-snapshot-"));
  reportFile = path.join(dir, "report.json");
  await writeFile(reportFile, JSON.stringify(reported));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Example config, one run per case, with the stub serving its report from `reportFile`. */
async function setup() {
  const loaded = await loadConfig(path.join(example, "run.json"));
  loaded.config.repeats = 1;
  loaded.config.mcpServers[0]!.env.SNAPSHOT_REPORT_FILE = reportFile;
  const [evalCase] = await loadCases(path.join(example, "cases.jsonl"));
  return { loaded, cases: [evalCase!], outDir: path.join(dir, "runs"), mcp: { stderr: "ignore" as const } };
}

/** Two copies of the stub, splitting the tools; `bEnv` adds env for the second. */
async function twoServers(bEnv: Record<string, string>) {
  const opts = await setup();
  const [a] = opts.loaded.config.mcpServers;
  opts.loaded.config.mcpServers = [
    { ...a!, name: "graph-a", allowTools: ["search_nodes"] },
    { ...a!, name: "graph-b", allowTools: ["get_node", "get_related"], env: { ...a!.env, ...bEnv } },
  ];
  return opts;
}

async function readTraces(file: string): Promise<Trace[]> {
  const text = await readFile(file, "utf8");
  return text
    .trim()
    .split("\n")
    .map((l) => TraceSchema.parse(JSON.parse(l)));
}

describe("snapshot check at startup", () => {
  it("fails before any model call when a server's report is malformed", async () => {
    await writeFile(reportFile, JSON.stringify({ id: "stub-design-system" }));
    const { model, mock } = mockModel([]);
    await expect(runEval({ ...(await setup()), model })).rejects.toThrow(
      /mcp server "graph": resource eval-kit:\/\/snapshot: must be \{"id", "version"\}/,
    );
    expect(mock.doGenerateCalls).toHaveLength(0);
  });

  it("fails when a server reports a snapshot the config doesn't record", async () => {
    const opts = await setup();
    delete opts.loaded.config.snapshot;
    const { model, mock } = mockModel([]);
    await expect(runEval({ ...opts, model })).rejects.toThrow(/but the config has no snapshot/);
    expect(mock.doGenerateCalls).toHaveLength(0);
  });

  it("treats a server that can't list resources as not reporting (unverified, not a failure)", async () => {
    const opts = await setup();
    opts.loaded.config.mcpServers[0]!.env.SNAPSHOT_RESOURCE = "list-error";
    const starts: RunStart[] = [];
    const { model } = mockModel([textResult("done")]);
    const summary = await runEval({ ...opts, model, onStart: (s) => starts.push(s) });
    expect(starts.map((s) => s.snapshotStatus)).toEqual(["unverified"]);
    const [t] = await readTraces(summary.outFile);
    expect(t).toMatchObject({ snapshotStatus: "unverified", stopReason: "end_turn", error: null });
    expect(t!.mcpServers[0]).toMatchObject({ snapshot: null, snapshotError: null });
  });

  it("reports the startup status through onStart before any run", async () => {
    const starts: RunStart[] = [];
    const { model } = mockModel([textResult("done")]);
    const summary = await runEval({ ...(await setup()), model, onStart: (s) => starts.push(s) });
    expect(starts).toEqual([{ runId: summary.runId, outFile: summary.outFile, snapshotStatus: "verified" }]);
  });
});

describe("snapshot changes mid-batch", () => {
  it("records mismatch with the server's report and makes no model call", async () => {
    const { model, mock } = mockModel([]);
    const summary = await runEval({
      ...(await setup()),
      model,
      // Startup checks have passed; change what the server reports before the run
      // starts its fresh server. onStart is synchronous, so write synchronously.
      onStart: () => writeFileSync(reportFile, JSON.stringify({ ...reported, version: "2026-12-01" })),
    });
    expect(summary).toMatchObject({ traces: 1, errors: 1 });
    expect(mock.doGenerateCalls).toHaveLength(0);
    const [t] = await readTraces(summary.outFile);
    expect(t).toMatchObject({ snapshotStatus: "mismatch", stopReason: "error", turns: [] });
    expect(t!.error).toMatchObject({ stage: "mcp" });
    expect(t!.error!.message).toContain("reports snapshot stub-design-system@2026-12-01");
    expect(t!.mcpServers[0]!.snapshot).toEqual({ ...reported, version: "2026-12-01" });
  });

  it("records invalid, keeping the server details, when the report becomes unreadable", async () => {
    const { model, mock } = mockModel([]);
    const summary = await runEval({ ...(await setup()), model, onStart: () => writeFileSync(reportFile, "not json") });
    expect(mock.doGenerateCalls).toHaveLength(0);
    const [t] = await readTraces(summary.outFile);
    expect(t).toMatchObject({ snapshotStatus: "invalid", error: { stage: "mcp" } });
    expect(t!.mcpServers[0]).toMatchObject({ name: "graph", serverName: "stub-graph", snapshot: null });
    expect(t!.mcpServers[0]!.snapshotError).toMatch(/^resource eval-kit:\/\/snapshot: is not JSON/);
  });
});

describe("several MCP servers", () => {
  it("is verified when every reporting server matches", async () => {
    const { model } = mockModel([textResult("done")]);
    const [t] = await readTraces((await runEval({ ...(await twoServers({})), model })).outFile);
    expect(t!.snapshotStatus).toBe("verified");
    expect(t!.mcpServers.map((s) => [s.name, s.snapshot?.version])).toEqual([
      ["graph-a", "2026-11-14"],
      ["graph-b", "2026-11-14"],
    ]);
  });

  it("is verified when one server matches and the other doesn't report", async () => {
    const { model } = mockModel([textResult("done")]);
    const [t] = await readTraces(
      (await runEval({ ...(await twoServers({ SNAPSHOT_RESOURCE: "off" })), model })).outFile,
    );
    expect(t!.snapshotStatus).toBe("verified");
  });

  it("fails when one server reports a different snapshot", async () => {
    const other = path.join(dir, "other.json");
    await writeFile(other, JSON.stringify({ ...reported, version: "2026-12-01" }));
    const { model } = mockModel([]);
    await expect(runEval({ ...(await twoServers({ SNAPSHOT_REPORT_FILE: other })), model })).rejects.toThrow(
      /mcp server "graph-b" reports snapshot stub-design-system@2026-12-01/,
    );
  });
});
