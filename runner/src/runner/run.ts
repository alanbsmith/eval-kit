import { randomUUID } from "node:crypto";
import { mkdir, open, writeFile } from "node:fs/promises";
import path from "node:path";
import { BuiltInAgent, type AgentTurn } from "../agent/loop.js";
import type { LoadedConfig } from "../config/load.js";
import { McpHost, type McpHostOptions } from "../mcp/host.js";
import { resolveModel } from "../model/ai-sdk.js";
import { costOf, priceFor, sumCosts } from "../model/pricing.js";
import type { Message, Model } from "../model/types.js";
import type { EvalCase } from "../schemas/case.js";
import type { ModelSettings } from "../schemas/config.js";
import {
  TRACE_SCHEMA_VERSION,
  TraceSchema,
  type ErrorTrace,
  type SnapshotStatus,
  type Trace,
  type TurnTrace,
} from "../schemas/trace.js";
import { initialBreaker, nextBreaker } from "./breaker.js";
import { SnapshotCheckError, checkSnapshot } from "./snapshot.js";
import { emptyUsage, stepsOf, sumUsage, toErrorTrace } from "../trace/helpers.js";

export interface RunOptions {
  loaded: LoadedConfig;
  cases: EvalCase[];
  /** Directory for the run's JSONL file. */
  outDir: string;
  /** Override the configured model (tests). Skips the API key check. */
  model?: Model;
  mcp?: Partial<Omit<McpHostOptions, "baseDir">>;
  /** Called once startup checks pass, before any run starts. */
  onStart?: (start: RunStart) => void;
  onTrace?: (trace: Trace) => void;
  /** Stops new runs from starting. In-flight runs finish and are written. */
  abortSignal?: AbortSignal;
  /**
   * Stop starting new runs once recorded spend reaches this many US dollars.
   * Runs already in flight finish, so the total can exceed it by up to
   * `concurrency` runs. Requires a price for the model.
   */
  maxCostUsd?: number;
}

export interface RunStart {
  runId: string;
  outFile: string;
  /** Result of the startup snapshot check; `unverified` deserves a warning. */
  snapshotStatus: SnapshotStatus;
}

export interface RunSummary {
  runId: string;
  outFile: string;
  configFile: string;
  traces: number;
  errors: number;
  /** Total USD across written traces; null if any was unpriced. */
  costUsd: number | null;
  /** Runs that never started. */
  notStarted: number;
  /** Why runs were left unstarted; null when every run started. */
  stopped: RunStop | null;
}

/** Why a batch stopped starting runs: the spend cap, an interrupt, or the circuit breaker (with its error). */
export type RunStop = { by: "max-cost" } | { by: "abort" } | { by: "errors"; error: ErrorTrace };

/**
 * Run every case `repeats` times. Each run gets freshly started MCP servers so
 * no state leaks between runs. Writes one JSONL line per run as it finishes.
 */
export async function runEval(opts: RunOptions): Promise<RunSummary> {
  const { loaded, cases, outDir } = opts;
  const { config, hash } = loaded;
  const hostOpts: McpHostOptions = { baseDir: loaded.baseDir, ...opts.mcp };

  const model = opts.model ?? resolveModel(config.model);
  const price = priceFor(model.modelId, config.pricing);
  if (opts.maxCostUsd !== undefined && !price) {
    throw new Error(
      `can't enforce a spend cap: no price for model "${model.modelId}"; add it under "pricing" in the config`,
    );
  }

  // Fail before spending tokens: servers start, allow-lists match, no tool name
  // clashes, and any snapshot a server reports matches the config.
  let startSnapshotStatus: SnapshotStatus;
  const probe = await McpHost.start(config.mcpServers, hostOpts);
  try {
    startSnapshotStatus = checkSnapshot(config.snapshot, probe.servers);
  } finally {
    await probe.close();
  }

  const runId = randomUUID();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = `${stamp}_${hash.slice(0, 12)}`;
  await mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, `${base}.jsonl`);
  const configFile = path.join(outDir, `${base}.config.json`);
  await writeFile(configFile, JSON.stringify({ runId, configHash: hash, config }, null, 2) + "\n");
  const out = await open(outFile, "a");

  const jobs = cases.flatMap((c) => Array.from({ length: config.repeats }, (_, repeat) => ({ evalCase: c, repeat })));
  let next = 0;
  let traces = 0;
  let errors = 0;
  const costs: (number | null)[] = [];
  // The cap counts what's known: a run with an unknown cost (tokens not reported)
  // must not reset the total to "unknown" and switch the cap off.
  let knownSpendUsd = 0;
  const capReached = () => opts.maxCostUsd !== undefined && knownSpendUsd >= opts.maxCostUsd;
  // Circuit breaker (eval-kit#6): see ./breaker.ts.
  let breaker = initialBreaker;
  const agent = new BuiltInAgent({
    model,
    system: config.system,
    settings: config.settings,
    maxSteps: config.maxSteps,
  });

  // Workers never throw: the first failure stops new runs, in-flight runs still
  // finish and get written, and the failure is re-thrown once all workers are done.
  let failure: { error: unknown } | undefined;
  const worker = async () => {
    while (next < jobs.length && !failure && !opts.abortSignal?.aborted && !breaker.trippedBy && !capReached()) {
      const job = jobs[next++]!;
      try {
        const trace = await runOne(job.evalCase, job.repeat);
        TraceSchema.parse(trace); // a malformed trace is a runner bug; fail loudly
        await out.write(JSON.stringify(trace) + "\n");
        traces++;
        if (trace.error) errors++;
        costs.push(trace.costUsd);
        knownSpendUsd += trace.costUsd ?? 0;
        breaker = nextBreaker(breaker, trace.error, config.maxConsecutiveErrors);
        opts.onTrace?.(trace);
      } catch (error) {
        failure ??= { error };
      }
    }
  };

  const runOne = async (evalCase: EvalCase, repeat: number): Promise<Trace> => {
    const startedAt = new Date();
    const t0 = performance.now();
    const turns: AgentTurn[] = [];
    let host: McpHost | undefined;
    let error: Trace["error"] = null;
    let stage: ErrorTrace["stage"] = "mcp";
    let snapshotStatus: SnapshotStatus = config.snapshot ? "unverified" : "none";
    try {
      host = await McpHost.start(config.mcpServers, hostOpts);
      // Each run gets fresh servers, so check again: the data could change mid-batch.
      snapshotStatus = checkSnapshot(config.snapshot, host.servers);
      stage = "runner";
      const history: Message[] = [];
      for (const [index, turn] of evalCase.turns.entries()) {
        const t = await agent.runTurn({ index, turn, history, tools: host });
        turns.push(t);
        if (t.error) break;
      }
    } catch (err) {
      if (err instanceof SnapshotCheckError) snapshotStatus = err.status;
      error = toErrorTrace(stage, err);
    } finally {
      await host?.close();
    }
    const last = turns.at(-1);
    error ??= last?.error ?? null;
    const pricedTurns: TurnTrace[] = turns.map((t) => ({
      ...t,
      steps: t.steps.map((s) => ({ ...s, costUsd: costOf(s.usage, price) })),
    }));
    return {
      schemaVersion: TRACE_SCHEMA_VERSION,
      runId,
      traceId: randomUUID(),
      configHash: hash,
      configName: config.name ?? null,
      caseId: evalCase.id,
      repeat,
      startedAt: startedAt.toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: performance.now() - t0,
      model: {
        requested: config.model,
        provider: model.provider,
        modelId: model.modelId,
        settings: config.settings,
        ignoredSettings: ignoredSettings(turns, config.settings),
        price,
        maxSteps: config.maxSteps,
        system: config.system,
      },
      snapshot: config.snapshot ?? null,
      snapshotStatus,
      mcpServers: host?.servers ?? [],
      tools: host?.toolInfo ?? [],
      turns: pricedTurns,
      finalAnswer: last?.output ?? null,
      stopReason: error ? "error" : (last?.stopReason ?? "error"),
      usage: turns.length ? sumUsage(turns.map((t) => t.usage)) : emptyUsage(),
      costUsd: price ? sumCosts(stepsOf(pricedTurns).map((s) => s.costUsd)) : null,
      error,
    };
  };

  try {
    opts.onStart?.({ runId, outFile, snapshotStatus: startSnapshotStatus });
    await Promise.all(Array.from({ length: Math.min(config.concurrency, jobs.length) }, worker));
  } finally {
    await out.close();
  }
  if (failure) throw failure.error;
  const notStarted = jobs.length - next;
  const stopped = (): RunStop | null => {
    if (!notStarted) return null;
    if (opts.abortSignal?.aborted) return { by: "abort" };
    if (breaker.trippedBy) return { by: "errors", error: breaker.trippedBy };
    return capReached() ? { by: "max-cost" } : null;
  };
  return {
    runId,
    outFile,
    configFile,
    traces,
    errors,
    costUsd: sumCosts(costs),
    notStarted,
    stopped: stopped(),
  };
}

/** Configured settings the provider reported as unsupported in any step, sorted. */
function ignoredSettings(turns: AgentTurn[], settings: ModelSettings): string[] {
  const configured = new Set(Object.keys(settings));
  const ignored = new Set<string>();
  for (const step of stepsOf(turns))
    for (const w of step.warnings)
      if (w.type === "unsupported" && w.feature && configured.has(w.feature)) ignored.add(w.feature);
  return [...ignored].toSorted();
}
