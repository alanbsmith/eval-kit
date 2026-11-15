#!/usr/bin/env node
import { parseArgs } from "node:util";
import { loadCases, loadConfig, type LoadedConfig } from "./config/load.js";
import { estimateCost, readMeasuredRuns } from "./runner/estimate.js";
import { selectPilot } from "./runner/pilot.js";
import { runEval, type RunStop } from "./runner/run.js";
import type { EvalCase } from "./schemas/case.js";
import { SNAPSHOT_RESOURCE_URI } from "./schemas/config.js";
import type { Trace } from "./schemas/trace.js";
import { errorMessage, stepsOf } from "./trace/helpers.js";

const USAGE = `Usage: eval-run --config <run.json> --cases <cases.jsonl> [options]

  --config         Run config (JSON)
  --cases          Eval cases (JSONL, one case per line)
  --out            Output directory (default: runs)
  --case           Only run these case ids (repeatable)
  --pilot          Run one case per shape × source, once: a cheap first run
  --max-cost       Stop starting runs once spend reaches this many US dollars
  --estimate-from  Don't run; project the cost of this run from an earlier
                   run's traces (.jsonl), usually a pilot
  --quiet          No per-trace progress lines`;

/** "1 run", "3 runs". */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const usd = (n: number | null) => (n === null ? "$?" : `$${n.toFixed(n < 1 ? 4 : 2)}`);

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      cases: { type: "string" },
      out: { type: "string", default: "runs" },
      case: { type: "string", multiple: true },
      pilot: { type: "boolean", default: false },
      "max-cost": { type: "string" },
      "estimate-from": { type: "string" },
      quiet: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help || !values.config || !values.cases) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }
  const maxCostUsd = values["max-cost"] === undefined ? undefined : Number(values["max-cost"]);
  if (maxCostUsd !== undefined && !(Number.isFinite(maxCostUsd) && maxCostUsd > 0)) {
    throw new Error(`--max-cost must be a positive number of US dollars, got "${values["max-cost"]}"`);
  }
  if (values["estimate-from"] && (values.pilot || maxCostUsd !== undefined)) {
    throw new Error("--estimate-from makes no model calls, so --pilot and --max-cost don't apply to it");
  }

  const loaded = await loadConfig(values.config);
  const allCases = await loadCases(values.cases);
  let cases = allCases;
  if (values.case?.length) {
    const want = new Set(values.case);
    const unknown = [...want].filter((id) => !cases.some((c) => c.id === id));
    if (unknown.length) throw new Error(`unknown case ids: ${unknown.join(", ")}`);
    cases = cases.filter((c) => want.has(c.id));
  }

  if (values["estimate-from"]) return printEstimate(values["estimate-from"], loaded, cases, allCases);

  if (values.pilot) {
    cases = selectPilot(cases);
    loaded.config.repeats = 1; // not part of the config hash, so the pilot keeps it
  }

  const abort = new AbortController();
  process.once("SIGINT", () => {
    console.error("\ninterrupted: finishing in-flight runs, starting no new ones (Ctrl-C again to quit now)");
    abort.abort();
  });

  // Provider warnings repeat on every call; show each distinct one once (all are in the traces).
  const seenWarnings = new Set<string>();
  const printNewWarnings = (t: Trace) => {
    for (const step of stepsOf(t.turns))
      for (const w of step.warnings) {
        const key = `${w.type}:${w.feature}:${w.message}`;
        if (seenWarnings.has(key)) continue;
        seenWarnings.add(key);
        console.error(`  warning (${w.type}${w.feature ? `: ${w.feature}` : ""}): ${w.message}`);
      }
  };

  console.error(
    `config ${loaded.hash.slice(0, 12)} · ${loaded.config.model} · ${count(cases.length, "case")} × ${count(loaded.config.repeats, "repeat")}` +
      (values.pilot ? " (pilot)" : "") +
      (maxCostUsd !== undefined ? ` · cap ${usd(maxCostUsd)}` : ""),
  );
  const summary = await runEval({
    loaded,
    cases,
    outDir: values.out,
    abortSignal: abort.signal,
    maxCostUsd,
    onStart: ({ snapshotStatus }) => {
      const { snapshot } = loaded.config;
      if (snapshotStatus === "unverified" && snapshot) {
        console.error(
          `  warning: snapshot ${snapshot.id}@${snapshot.version} is unverified: no MCP server reports ${SNAPSHOT_RESOURCE_URI}`,
        );
      }
    },
    onTrace: values.quiet
      ? printNewWarnings
      : (t) => {
          printNewWarnings(t);
          const calls = stepsOf(t.turns).reduce((n, s) => n + s.toolCalls.length, 0);
          console.error(
            `  ${t.caseId}#${t.repeat}  ${t.stopReason}  ${calls} tool calls  ${t.usage.totalTokens ?? "?"} tok  ${usd(t.costUsd)}  ${Math.round(t.durationMs)}ms` +
              (t.error ? `  ERROR ${t.error.stage}: ${t.error.message}` : ""),
          );
        },
  });
  console.error(
    `wrote ${count(summary.traces, "trace")} (${count(summary.errors, "error")}, ${usd(summary.costUsd)}) to ${summary.outFile}`,
  );
  if (summary.stopped) {
    const why = describeStop(summary.stopped, { maxCostUsd, maxConsecutiveErrors: loaded.config.maxConsecutiveErrors });
    console.error(`stopped early (${why}): ${count(summary.notStarted, "run")} not started`);
  }
  if (values.pilot) {
    console.error(
      `next: eval-run --config ${values.config} --cases ${values.cases} --estimate-from ${summary.outFile}`,
    );
  }
  console.log(summary.outFile);
  return summary.errors ? 1 : 0;
}

/** Why a batch stopped starting runs, for the summary line. */
function describeStop(stop: RunStop, limits: { maxCostUsd?: number; maxConsecutiveErrors: number }): string {
  if (stop.by === "max-cost") return `spend reached the ${usd(limits.maxCostUsd ?? null)} cap`;
  if (stop.by === "abort") return "interrupted";
  const { stage, message, fatal } = stop.error;
  return fatal
    ? `a ${stage} error that would fail every run: ${message}`
    : `${count(limits.maxConsecutiveErrors, "failed run")} in a row; last: ${stage} error: ${message}`;
}

/** Print a cost projection for `cases` × the config's repeats from earlier traces. */
async function printEstimate(
  tracesFile: string,
  loaded: LoadedConfig,
  cases: EvalCase[],
  allCases: EvalCase[],
): Promise<number> {
  const measured = await readMeasuredRuns(tracesFile);
  if (!measured.runs.length) throw new Error(`${tracesFile}: no traces with a cost to estimate from`);
  const { repeats } = loaded.config;
  const est = estimateCost(measured.runs, { cases, repeats, knownCases: allCases });

  console.error(
    `estimate for ${count(cases.length, "case")} × ${count(repeats, "repeat")}, from ${count(measured.runs.length, "run")} in ${tracesFile}`,
  );
  if ([...measured.configHashes].some((h) => h !== loaded.hash)) {
    console.error("  warning: those traces came from a different config (hash differs), so costs may not carry over");
  }
  if (measured.unpricedRuns) console.error(`  left out ${count(measured.unpricedRuns, "trace")} with no cost`);
  if (est.unknownCaseRuns)
    console.error(`  left out ${count(est.unknownCaseRuns, "run")} of cases not in the case file`);
  const basisNote = {
    measured: "measured",
    "same-shape": "same shape, other sources",
    "all-runs": "all runs",
  } as const;
  for (const g of est.groups) {
    const label = `${g.shape ?? "(no shape)"} / ${g.source ?? "(no source)"}`;
    console.error(
      `  ${label.padEnd(32)} ${count(g.plannedRuns, "run").padStart(10)} × ${usd(g.meanUsd)} mean` +
        `  (max ${usd(g.maxUsd)}; ${count(g.measuredRuns, "run")}, ${basisNote[g.basis]})`,
    );
  }
  console.error(
    `  likely total ${usd(est.likelyUsd)} · ceiling ${usd(est.ceilingUsd)} (every run as costly as its group's worst)`,
  );
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`error: ${errorMessage(err)}`);
    process.exit(2);
  },
);
