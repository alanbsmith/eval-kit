import { writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { APICallError, RetryError } from "ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCases, loadConfig, parseConfig } from "../src/config/load.js";
import { ModelError } from "../src/model/types.js";
import { initialBreaker, nextBreaker, type BreakerState } from "../src/runner/breaker.js";
import { runEval } from "../src/runner/run.js";
import type { ErrorTrace, Trace } from "../src/schemas/trace.js";
import { mockModel, textResult, toolResult } from "./helpers.js";

const apiError = (statusCode: number) =>
  new APICallError({
    message: `HTTP ${statusCode}`,
    url: "https://api.example.test/v1/messages",
    requestBodyValues: {},
    statusCode,
    isRetryable: statusCode === 429 || statusCode >= 500,
  });

/** One model call (no SDK retries) that throws `err`. */
const generate = async (err: Error) =>
  mockModel([err]).model.generate({
    system: "",
    messages: [{ role: "user", content: "q" }],
    tools: [],
    settings: { maxRetries: 0 },
  });

/** A text result the provider marks as finishing with reason `error`. */
const finishedWithError = () => ({ ...textResult(""), finishReason: { unified: "error" as const, raw: "error" } });

describe("model error classification", () => {
  it.each([401, 403, 404])("treats HTTP %i as fatal", async (status) => {
    await expect(generate(apiError(status))).rejects.toMatchObject({ fatal: true, message: `HTTP ${status}` });
  });

  it.each([400, 429, 500, 529])("counts HTTP %i instead of stopping at once", async (status) => {
    await expect(generate(apiError(status))).rejects.toMatchObject({ fatal: false });
  });

  it("looks through the SDK's retry wrapper to the last error", async () => {
    const wrapped = new RetryError({
      message: "failed after retries",
      reason: "maxRetriesExceeded",
      errors: [apiError(401)],
    });
    const err = await generate(wrapped).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect(err).toMatchObject({ fatal: true, message: "failed after retries" });
  });

  it("keeps the original error's name and message for traces", async () => {
    const err = await generate(new TypeError("socket hang up")).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "TypeError", message: "socket hang up", fatal: false });
  });
});

const failed: ErrorTrace = { stage: "model", name: "Error", message: "HTTP 500" };
const fatalError: ErrorTrace = { ...failed, message: "HTTP 401", fatal: true };
/** The breaker after a sequence of run outcomes (null = a run without an error). */
const breakerAfter = (outcomes: (ErrorTrace | null)[], max = 3): BreakerState =>
  outcomes.reduce((s, e) => nextBreaker(s, e, max), initialBreaker);

describe("nextBreaker", () => {
  it("trips after max failed runs in a row, keeping the error that tripped it", () => {
    expect(breakerAfter([failed, failed])).toEqual({ consecutiveErrors: 2, trippedBy: null });
    expect(breakerAfter([failed, failed, failed]).trippedBy).toBe(failed);
  });

  it("resets the count after a run without an error", () => {
    expect(breakerAfter([failed, failed, null, failed, failed])).toEqual({ consecutiveErrors: 2, trippedBy: null });
  });

  it("trips at once on a fatal error", () => {
    expect(breakerAfter([fatalError]).trippedBy).toBe(fatalError);
  });

  it("stays tripped, keeping the first error", () => {
    const later = { ...failed, message: "later" };
    expect(breakerAfter([fatalError, null, later, later, later]).trippedBy).toBe(fatalError);
  });

  it("never trips when turned off (0), fatal errors included", () => {
    expect(breakerAfter([fatalError, failed, failed, failed, failed], 0).trippedBy).toBeNull();
  });
});

describe("circuit breaker in a batch", () => {
  const example = path.resolve(import.meta.dirname, "../examples/stub-graph");
  let outDir: string;
  beforeEach(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), "eval-runner-breaker-"));
  });
  afterEach(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  /** Example config, 5 runs one at a time, no SDK retries (they'd add backoff delays). */
  async function setup(maxConsecutiveErrors?: number) {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.repeats = 5;
    loaded.config.concurrency = 1;
    loaded.config.settings.maxRetries = 0;
    if (maxConsecutiveErrors !== undefined) loaded.config.maxConsecutiveErrors = maxConsecutiveErrors;
    const [evalCase] = await loadCases(path.join(example, "cases.jsonl"));
    return { loaded, cases: [evalCase!], outDir, mcp: { stderr: "ignore" as const } };
  }

  it("stops after 3 consecutive failed runs by default", async () => {
    const { model } = mockModel(Array.from({ length: 5 }, () => apiError(500)));
    const summary = await runEval({ ...(await setup()), model });
    expect(summary).toMatchObject({ traces: 3, errors: 3, notStarted: 2 });
    expect(summary.stopped).toEqual({
      by: "errors",
      error: { stage: "model", name: "AI_APICallError", message: "HTTP 500" },
    });
  });

  it("stops at once on a fatal error and marks it in the trace", async () => {
    const traces: Trace[] = [];
    const { model } = mockModel(Array.from({ length: 5 }, () => apiError(401)));
    const summary = await runEval({ ...(await setup()), model, onTrace: (t) => traces.push(t) });
    expect(summary).toMatchObject({ traces: 1, notStarted: 4, stopped: { by: "errors", error: { fatal: true } } });
    expect(traces[0]!.error).toMatchObject({ stage: "model", fatal: true });
  });

  it("counts runs where the model finishes with reason error", async () => {
    const { model } = mockModel(Array.from({ length: 5 }, finishedWithError));
    const summary = await runEval({ ...(await setup()), model });
    expect(summary).toMatchObject({ traces: 3, notStarted: 2, stopped: { by: "errors", error: { stage: "model" } } });
  });

  it("counts MCP failures, such as a snapshot that changes mid-batch", async () => {
    const opts = await setup();
    const report = path.join(outDir, "report.json");
    await writeFile(report, JSON.stringify({ id: "stub-design-system", version: "2026-11-14" }));
    opts.loaded.config.mcpServers[0]!.env.SNAPSHOT_REPORT_FILE = report;
    const { model, mock } = mockModel([]);
    const summary = await runEval({
      ...opts,
      model,
      // Startup checks passed; every run's fresh server now reports a different snapshot.
      onStart: () => writeFileSync(report, JSON.stringify({ id: "stub-design-system", version: "2026-12-01" })),
    });
    expect(summary).toMatchObject({ traces: 3, notStarted: 2, stopped: { by: "errors", error: { stage: "mcp" } } });
    expect(mock.doGenerateCalls).toHaveLength(0);
  });

  it("resets the count after a successful run", async () => {
    const { model } = mockModel([apiError(500), apiError(500), textResult("ok"), apiError(500), apiError(500)]);
    const summary = await runEval({ ...(await setup()), model });
    expect(summary).toMatchObject({ traces: 5, errors: 4, notStarted: 0, stopped: null });
  });

  it("never counts tool errors", async () => {
    const opts = await setup();
    opts.loaded.config.maxSteps = 2;
    // Each run calls a tool that doesn't exist (a tool error the model sees), then answers.
    const oneRun = [toolResult([{ id: "x", name: "no_such_tool", args: {} }]), textResult("answered anyway")];
    const { model } = mockModel(Array.from({ length: 5 }, () => oneRun).flat());
    const traces: Trace[] = [];
    const summary = await runEval({ ...opts, model, onTrace: (t) => traces.push(t) });
    expect(summary).toMatchObject({ traces: 5, errors: 0, stopped: null });
    const calls = traces.flatMap((t) => t.turns.flatMap((turn) => turn.steps.flatMap((s) => s.toolCalls)));
    expect(calls).toHaveLength(5);
    expect(calls.every((c) => c.executed && c.isError)).toBe(true);
    expect(traces.every((t) => t.stopReason === "end_turn" && t.error === null)).toBe(true);
  });

  it("never counts a tool call that times out", async () => {
    const opts = await setup();
    opts.loaded.config.maxSteps = 2;
    // The server answers after 3s but the config allows 300ms.
    const server = opts.loaded.config.mcpServers[0]!;
    server.env.TOOL_DELAY_MS = "3000";
    server.toolTimeoutMs = 300;
    const oneRun = [toolResult([{ id: "s", name: "search_nodes", args: { query: "x" } }]), textResult("gave up")];
    const { model } = mockModel(Array.from({ length: 5 }, () => oneRun).flat());
    const traces: Trace[] = [];
    const summary = await runEval({ ...opts, model, onTrace: (t) => traces.push(t) });
    expect(summary).toMatchObject({ traces: 5, errors: 0, stopped: null });
    const calls = traces.flatMap((t) => t.turns.flatMap((turn) => turn.steps.flatMap((s) => s.toolCalls)));
    expect(calls).toHaveLength(5);
    for (const call of calls) {
      expect(call).toMatchObject({ executed: true, isError: true, error: expect.stringMatching(/timed out/i) });
      expect(call.latencyMs).toBeGreaterThanOrEqual(200);
      expect(call.latencyMs).toBeLessThan(2000);
    }
    expect(traces.every((t) => t.stopReason === "end_turn" && t.error === null)).toBe(true);
  });

  it("never counts runs that end at max_steps", async () => {
    const opts = await setup();
    opts.loaded.config.maxSteps = 1;
    const { model } = mockModel(
      Array.from({ length: 5 }, () => toolResult([{ id: "s", name: "search_nodes", args: { query: "x" } }])),
    );
    const traces: Trace[] = [];
    const summary = await runEval({ ...opts, model, onTrace: (t) => traces.push(t) });
    expect(summary).toMatchObject({ traces: 5, errors: 0, stopped: null });
    expect(traces.every((t) => t.stopReason === "max_steps" && t.error === null)).toBe(true);
  });

  it("lets in-flight runs finish when running several at once", async () => {
    const opts = await setup();
    opts.loaded.config.repeats = 8;
    opts.loaded.config.concurrency = 2;
    const { model } = mockModel(Array.from({ length: 8 }, () => apiError(500)));
    const summary = await runEval({ ...opts, model });
    // Trips on the 3rd failure; the run already in flight may finish too.
    expect(summary.traces).toBeGreaterThanOrEqual(3);
    expect(summary.traces).toBeLessThanOrEqual(4);
    expect(summary).toMatchObject({ notStarted: 8 - summary.traces, stopped: { by: "errors" } });
  });

  it("reports the breaker when it trips together with the spend cap", async () => {
    const opts = await setup(1);
    opts.loaded.config.pricing = { "mock-model": { input: 1, output: 10, cacheRead: 0.1, cacheWrite: 1.25 } };
    // A run that costs money and fails: the cap (tiny) and the breaker (1 failure) both trip on it.
    const { model } = mockModel(Array.from({ length: 5 }, finishedWithError));
    const summary = await runEval({ ...opts, model, maxCostUsd: 0.000_001 });
    expect(summary).toMatchObject({ traces: 1, notStarted: 4, stopped: { by: "errors" } });
  });

  it("can be turned off", async () => {
    const { model } = mockModel([...Array.from({ length: 4 }, () => apiError(500)), apiError(401)]);
    const summary = await runEval({ ...(await setup(0)), model });
    expect(summary).toMatchObject({ traces: 5, errors: 5, stopped: null });
  });

  it("isn't part of the config hash", () => {
    const base = { schemaVersion: 1, model: "anthropic:claude-sonnet-5-5" };
    expect(parseConfig({ ...base, maxConsecutiveErrors: 10 }).hash).toBe(parseConfig(base).hash);
  });
});
