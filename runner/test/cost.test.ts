import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCases, loadConfig, parseConfig } from "../src/config/load.js";
import { DEFAULT_PRICING, costOf, priceFor, sumCosts } from "../src/model/pricing.js";
import { estimateCost, readMeasuredRuns } from "../src/runner/estimate.js";
import { selectPilot } from "../src/runner/pilot.js";
import { runEval } from "../src/runner/run.js";
import type { EvalCase } from "../src/schemas/case.js";
import type { Trace, Usage } from "../src/schemas/trace.js";
import { mockModel, textResult, toolResult } from "./helpers.js";

const usage = (u: Partial<Usage>): Usage => ({
  inputTokens: null,
  outputTokens: null,
  totalTokens: null,
  cacheReadTokens: null,
  cacheWriteTokens: null,
  reasoningTokens: null,
  ...u,
});
// $1 / $10 / $0.10 / $1.25 per million tokens: easy to check by hand.
const price = { input: 1, output: 10, cacheRead: 0.1, cacheWrite: 1.25 };

describe("costOf", () => {
  it("prices uncached input, cache reads, cache writes and output separately", () => {
    // 1,000,000 input of which 600,000 cache reads and 100,000 cache writes; 100,000 output
    const u = usage({
      inputTokens: 1_000_000,
      cacheReadTokens: 600_000,
      cacheWriteTokens: 100_000,
      outputTokens: 100_000,
    });
    expect(costOf(u, price)).toBeCloseTo(0.3 + 0.06 + 0.125 + 1, 10);
  });

  it("uses long-context rates above the threshold", () => {
    const tiered = {
      ...price,
      longContext: { aboveInputTokens: 100, input: 5, output: 50, cacheRead: 0.5, cacheWrite: 6.25 },
    };
    expect(costOf(usage({ inputTokens: 100, outputTokens: 0 }), tiered)).toBeCloseTo(100 / 1e6, 12);
    expect(costOf(usage({ inputTokens: 101, outputTokens: 0 }), tiered)).toBeCloseTo((101 * 5) / 1e6, 12);
  });

  it("is null without a price or without reported tokens, never a wrong $0", () => {
    expect(costOf(usage({ inputTokens: 10, outputTokens: 10 }), null)).toBeNull();
    expect(costOf(usage({ inputTokens: 10 }), price)).toBeNull();
  });

  it("looks up config overrides before the built-in table", () => {
    expect(priceFor("claude-sonnet-5-5")).toEqual(DEFAULT_PRICING["claude-sonnet-5-5"]);
    expect(priceFor("claude-sonnet-5-5", { "claude-sonnet-5-5": price })).toEqual(price);
    expect(priceFor("unknown-model")).toBeNull();
  });

  it("sums costs, null if any is unknown", () => {
    expect(sumCosts([])).toBe(0);
    expect(sumCosts([0.1, 0.2])).toBeCloseTo(0.3, 12);
    expect(sumCosts([0.1, null])).toBeNull();
  });

  it("leaves pricing out of the config hash", () => {
    const base = { schemaVersion: 1, model: "anthropic:claude-sonnet-5-5" };
    expect(parseConfig({ ...base, pricing: { "claude-sonnet-5-5": price } }).hash).toBe(parseConfig(base).hash);
  });
});

const c = (id: string, extra: Record<string, unknown> = {}): EvalCase => ({
  schemaVersion: 1,
  id,
  turns: [{ role: "user", content: id }],
  ...extra,
});

describe("selectPilot", () => {
  it("keeps the first case by id of each shape × source", () => {
    const cases = [
      c("b-lookup", { shape: "lookup", source: "team" }),
      c("a-lookup", { shape: "lookup", source: "team" }),
      c("c-lookup", { shape: "lookup", source: "developer" }),
      c("d-agg", { shape: "aggregation", source: "team" }),
      c("e-none"),
      c("f-none"),
    ];
    expect(selectPilot(cases).map((x) => x.id)).toEqual(["a-lookup", "c-lookup", "d-agg", "e-none"]);
  });
});

/** One group of an estimate. */
const group = (est: ReturnType<typeof estimateCost>, shape: string, source: string) =>
  est.groups.find((g) => g.shape === shape && g.source === source);

/** One trace line, as readMeasuredRuns sees it. */
const line = (o: Record<string, unknown>) =>
  JSON.stringify({ schemaVersion: 2, caseId: "l1", configHash: "h", costUsd: 0.01, ...o });

describe("estimateCost", () => {
  const cases = [
    c("l1", { shape: "lookup", source: "team" }),
    c("l2", { shape: "lookup", source: "team" }),
    c("l3", { shape: "lookup", source: "developer" }),
    c("a1", { shape: "aggregation", source: "team" }),
    c("r1", { shape: "relational", source: "team" }),
  ];
  const measured = [
    { caseId: "l1", costUsd: 0.01 },
    { caseId: "l1", costUsd: 0.03 },
    { caseId: "a1", costUsd: 0.2 },
  ];

  it("projects planned runs by shape × source, falling back to the same shape, then all runs", () => {
    const est = estimateCost(measured, { cases, repeats: 3 });
    expect(group(est, "lookup", "team")).toMatchObject({
      plannedRuns: 6,
      measuredRuns: 2,
      basis: "measured",
      meanUsd: 0.02,
      maxUsd: 0.03,
    });
    // no developer lookup was measured: use team lookups (same shape)
    expect(group(est, "lookup", "developer")).toMatchObject({ plannedRuns: 3, basis: "same-shape", meanUsd: 0.02 });
    expect(group(est, "aggregation", "team")).toMatchObject({ plannedRuns: 3, basis: "measured", meanUsd: 0.2 });
    // no relational run at all: mean (0.08) and max (0.2) of every run
    expect(group(est, "relational", "team")).toMatchObject({
      plannedRuns: 3,
      basis: "all-runs",
      measuredRuns: 3,
      maxUsd: 0.2,
    });
    expect(group(est, "relational", "team")!.meanUsd).toBeCloseTo(0.08, 10);
    expect(est.likelyUsd).toBeCloseTo(6 * 0.02 + 3 * 0.02 + 3 * 0.2 + 3 * 0.08, 10);
    expect(est.ceilingUsd).toBeCloseTo(6 * 0.03 + 3 * 0.03 + 3 * 0.2 + 3 * 0.2, 10);
  });

  it("looks up shapes in all known cases, so a narrowed plan doesn't misfile measured runs", () => {
    const est = estimateCost(measured, { cases: [cases[1]!], repeats: 1, knownCases: cases });
    // l2 is planned alone; l1's measured runs still count as team lookups
    expect(est.groups).toEqual([
      {
        shape: "lookup",
        source: "team",
        plannedRuns: 1,
        measuredRuns: 2,
        basis: "measured",
        meanUsd: 0.02,
        maxUsd: 0.03,
      },
    ]);
  });

  it("leaves out runs of unknown cases and says how many", () => {
    const est = estimateCost([...measured, { caseId: "gone", costUsd: 9 }], { cases, repeats: 1 });
    expect(est.unknownCaseRuns).toBe(1);
    expect(est.ceilingUsd).toBeLessThan(9);
  });

  it("needs at least one run of a known case", () => {
    expect(() => estimateCost([{ caseId: "gone", costUsd: 1 }], { cases, repeats: 1 })).toThrow(/known cases/);
  });
});

describe("readMeasuredRuns", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "eval-runner-measured-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads costs, leaves out traces with no cost, and collects config hashes", async () => {
    const file = path.join(dir, "t.jsonl");
    await writeFile(
      file,
      [line({}), line({ costUsd: null }), "", line({ configHash: "other", costUsd: 0.02 })].join("\n"),
    );
    const r = await readMeasuredRuns(file);
    expect(r.runs).toEqual([
      { caseId: "l1", costUsd: 0.01 },
      { caseId: "l1", costUsd: 0.02 },
    ]);
    expect(r.unpricedRuns).toBe(1);
    expect([...r.configHashes]).toEqual(["h", "other"]);
  });

  it("rejects bad lines with their line number", async () => {
    const old = path.join(dir, "old.jsonl");
    await writeFile(old, [line({}), line({ schemaVersion: 1 })].join("\n"));
    await expect(readMeasuredRuns(old)).rejects.toThrow(/old\.jsonl:2: not a trace in the current format/);
    const broken = path.join(dir, "broken.jsonl");
    await writeFile(broken, "{not json");
    await expect(readMeasuredRuns(broken)).rejects.toThrow(/broken\.jsonl:1: invalid JSON/);
  });
});

describe("runEval cost tracking", () => {
  const example = path.resolve(import.meta.dirname, "../examples/stub-graph");
  let outDir: string;
  beforeEach(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), "eval-runner-cost-"));
  });
  afterEach(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  async function setup(repeats: number) {
    const loaded = await loadConfig(path.join(example, "run.json"));
    loaded.config.repeats = repeats;
    loaded.config.pricing = { "mock-model": price };
    const [evalCase] = await loadCases(path.join(example, "cases.jsonl"));
    return { loaded, cases: [evalCase!], outDir, mcp: { stderr: "ignore" as const } };
  }

  it("records cost per step and per run, with the price used", async () => {
    const traces: Trace[] = [];
    const { model } = mockModel([
      toolResult([{ id: "s", name: "search_nodes", args: { query: "x" } }]),
      textResult("done"),
    ]);
    const summary = await runEval({ ...(await setup(1)), model, onTrace: (t) => traces.push(t) });
    const [t] = traces;
    // mock usage: tool step 50 in / 10 out, text step 100 in / 20 out
    expect(t!.turns[0]!.steps.map((s) => s.costUsd)).toEqual([(50 + 100) / 1e6, (100 + 200) / 1e6]);
    expect(t!.costUsd).toBeCloseTo(450 / 1e6, 12);
    expect(t!.model.price).toEqual(price);
    expect(summary.costUsd).toBeCloseTo(450 / 1e6, 12);
  });

  it("records null cost for a model with no price", async () => {
    const opts = await setup(1);
    opts.loaded.config.pricing = {};
    const { model } = mockModel([textResult("done")]);
    const traces: Trace[] = [];
    const summary = await runEval({ ...opts, model, onTrace: (t) => traces.push(t) });
    expect(traces[0]).toMatchObject({ costUsd: null, model: { price: null } });
    expect(summary.costUsd).toBeNull();
  });

  it("stops starting runs once spend reaches --max-cost", async () => {
    // each run costs 300/1e6 = $0.0003; a $0.0005 cap allows two runs (the second crosses it)
    const { model, mock } = mockModel(Array.from({ length: 5 }, () => textResult("done")));
    const opts = await setup(5);
    // One at a time; with concurrency N, up to N in-flight runs can finish past the cap.
    opts.loaded.config.concurrency = 1;
    const summary = await runEval({ ...opts, model, maxCostUsd: 0.0005 });
    expect(summary).toMatchObject({ traces: 2, notStarted: 3, stopped: { by: "max-cost" } });
    expect(mock.doGenerateCalls).toHaveLength(2);
  });

  it("keeps enforcing the cap after a run whose cost is unknown", async () => {
    // First run: the provider reports no token counts, so its cost is unknown (null).
    const unreported = { ...textResult("done"), usage: { inputTokens: {}, outputTokens: {} } } as ReturnType<
      typeof textResult
    >;
    const { model } = mockModel([unreported, ...Array.from({ length: 4 }, () => textResult("done"))]);
    const opts = await setup(5);
    opts.loaded.config.concurrency = 1;
    const traces: Trace[] = [];
    const summary = await runEval({ ...opts, model, maxCostUsd: 0.0005, onTrace: (t) => traces.push(t) });
    expect(traces[0]!.costUsd).toBeNull();
    // known spend: 0, then 0.0003, then 0.0006 >= cap, so 3 runs and 2 never start
    expect(summary).toMatchObject({ traces: 3, notStarted: 2, stopped: { by: "max-cost" }, costUsd: null });
  });

  it("refuses a spend cap it can't enforce, before any model call", async () => {
    const opts = await setup(1);
    opts.loaded.config.pricing = {};
    const { model, mock } = mockModel([]);
    await expect(runEval({ ...opts, model, maxCostUsd: 1 })).rejects.toThrow(/no price for model "mock-model"/);
    expect(mock.doGenerateCalls).toHaveLength(0);
  });
});
