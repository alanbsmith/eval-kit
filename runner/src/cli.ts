#!/usr/bin/env node
import { parseArgs } from "node:util";
import { loadCases, loadConfig } from "./config/load.js";
import { runEval } from "./runner/run.js";
import { SNAPSHOT_RESOURCE_URI } from "./schemas/config.js";
import type { Trace } from "./schemas/trace.js";
import { errorMessage } from "./trace/helpers.js";

const USAGE = `Usage: eval-run --config <run.json> --cases <cases.jsonl> [--out runs] [--case <id>]...

  --config  Run config (JSON)
  --cases   Eval cases (JSONL, one case per line)
  --out     Output directory (default: runs)
  --case    Only run these case ids (repeatable)
  --quiet   No per-trace progress lines`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      cases: { type: "string" },
      out: { type: "string", default: "runs" },
      case: { type: "string", multiple: true },
      quiet: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help || !values.config || !values.cases) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }

  const loaded = await loadConfig(values.config);
  let cases = await loadCases(values.cases);
  if (values.case?.length) {
    const want = new Set(values.case);
    const unknown = [...want].filter((id) => !cases.some((c) => c.id === id));
    if (unknown.length) throw new Error(`unknown case ids: ${unknown.join(", ")}`);
    cases = cases.filter((c) => want.has(c.id));
  }

  const abort = new AbortController();
  process.once("SIGINT", () => {
    console.error("\ninterrupted: finishing in-flight runs, starting no new ones (Ctrl-C again to quit now)");
    abort.abort();
  });

  // Provider warnings repeat on every call; show each distinct one once (all are in the traces).
  const seenWarnings = new Set<string>();
  const printNewWarnings = (t: Trace) => {
    for (const turn of t.turns)
      for (const step of turn.steps)
        for (const w of step.warnings) {
          const key = `${w.type}:${w.feature}:${w.message}`;
          if (seenWarnings.has(key)) continue;
          seenWarnings.add(key);
          console.error(`  warning (${w.type}${w.feature ? `: ${w.feature}` : ""}): ${w.message}`);
        }
  };

  console.error(
    `config ${loaded.hash.slice(0, 12)} · ${loaded.config.model} · ${cases.length} cases × ${loaded.config.repeats} repeats`,
  );
  const summary = await runEval({
    loaded,
    cases,
    outDir: values.out,
    abortSignal: abort.signal,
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
          const calls = t.turns.reduce((n, turn) => n + turn.steps.reduce((m, s) => m + s.toolCalls.length, 0), 0);
          console.error(
            `  ${t.caseId}#${t.repeat}  ${t.stopReason}  ${calls} tool calls  ${t.usage.totalTokens ?? "?"} tok  ${Math.round(t.durationMs)}ms` +
              (t.error ? `  ERROR ${t.error.stage}: ${t.error.message}` : ""),
          );
        },
  });
  console.error(`wrote ${summary.traces} traces (${summary.errors} errors) to ${summary.outFile}`);
  console.log(summary.outFile);
  return summary.errors ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`error: ${errorMessage(err)}`);
    process.exit(2);
  },
);
