import { readFile } from "node:fs/promises";
import { z } from "zod";
import { caseShape, caseSource, type EvalCase } from "../schemas/case.js";
import { TRACE_SCHEMA_VERSION } from "../schemas/trace.js";
import { errorMessage } from "../trace/helpers.js";
import { compareStrings } from "../util.js";

/** What one earlier run (usually from a pilot) actually cost. */
export interface MeasuredRun {
  caseId: string;
  costUsd: number;
}

/**
 * Where a group's cost figures come from: its own measured runs, runs of the
 * same shape from other sources, or every measured run.
 */
export type EstimateBasis = "measured" | "same-shape" | "all-runs";

export interface GroupEstimate {
  /** The cases' `shape` and `source` (null when absent). */
  shape: string | null;
  source: string | null;
  /** Planned runs in this group (cases × repeats). */
  plannedRuns: number;
  /** Runs behind `meanUsd` and `maxUsd`, from the source `basis` names. */
  measuredRuns: number;
  basis: EstimateBasis;
  meanUsd: number;
  maxUsd: number;
}

export interface CostEstimate {
  groups: GroupEstimate[];
  /** Planned runs × the mean cost of their group. */
  likelyUsd: number;
  /** Planned runs × the most expensive run of their group. */
  ceilingUsd: number;
  /** Measured runs left out because their case isn't in the known cases. */
  unknownCaseRuns: number;
}

export interface EstimatePlan {
  /** Cases the run will cover. */
  cases: EvalCase[];
  repeats: number;
  /**
   * Every case the measured runs may refer to, to look up their shape and
   * source. Defaults to `cases`; pass the whole case file when `cases` is filtered.
   */
  knownCases?: EvalCase[];
}

const groupKey = (c: EvalCase) => JSON.stringify([caseShape(c), caseSource(c)]);
function append<K>(map: Map<K, number[]>, key: K, value: number): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const stats = (xs: number[]) => ({ mean: xs.reduce((a, b) => a + b, 0) / xs.length, max: Math.max(...xs) });

/**
 * Project the cost of a planned run from measured runs, by case shape × source:
 * agent costs are heavy-tailed and differ most by what it takes to answer (an
 * aggregation question re-reads far more than a lookup) and by who wrote it.
 * A group with no measured runs uses runs of the same shape, then all runs.
 */
export function estimateCost(measured: MeasuredRun[], plan: EstimatePlan): CostEstimate {
  const known = new Map((plan.knownCases ?? plan.cases).map((c) => [c.id, c]));
  const byGroup = new Map<string, number[]>();
  const byShape = new Map<string | null, number[]>();
  const all: number[] = [];
  let unknownCaseRuns = 0;
  for (const r of measured) {
    const c = known.get(r.caseId);
    if (!c) {
      unknownCaseRuns++;
      continue;
    }
    append(byGroup, groupKey(c), r.costUsd);
    append(byShape, caseShape(c), r.costUsd);
    all.push(r.costUsd);
  }
  if (!all.length) throw new Error("none of the measured runs are for known cases");

  const planned = new Map<string, { shape: string | null; source: string | null; runs: number }>();
  for (const c of plan.cases) {
    const g = planned.get(groupKey(c)) ?? { shape: caseShape(c), source: caseSource(c), runs: 0 };
    g.runs += plan.repeats;
    planned.set(groupKey(c), g);
  }

  const groups: GroupEstimate[] = [...planned]
    .map(([key, g]) => {
      const exact = byGroup.get(key);
      const sameShape = byShape.get(g.shape);
      const [basis, costs]: [EstimateBasis, number[]] = exact
        ? ["measured", exact]
        : sameShape
          ? ["same-shape", sameShape]
          : ["all-runs", all];
      const { mean, max } = stats(costs);
      return {
        shape: g.shape,
        source: g.source,
        plannedRuns: g.runs,
        measuredRuns: costs.length,
        basis,
        meanUsd: mean,
        maxUsd: max,
      };
    })
    .toSorted((a, b) => compareStrings(JSON.stringify([a.shape, a.source]), JSON.stringify([b.shape, b.source])));
  return {
    groups,
    likelyUsd: groups.reduce((sum, g) => sum + g.plannedRuns * g.meanUsd, 0),
    ceilingUsd: groups.reduce((sum, g) => sum + g.plannedRuns * g.maxUsd, 0),
    unknownCaseRuns,
  };
}

/** The fields of a trace the estimate needs, checked against the current trace format. */
const TraceCostLineSchema = z.looseObject({
  schemaVersion: z.literal(TRACE_SCHEMA_VERSION),
  caseId: z.string(),
  configHash: z.string(),
  costUsd: z.number().nonnegative().nullable(),
});

export interface MeasuredRuns {
  runs: MeasuredRun[];
  /** Traces with no cost (unpriced model, or tokens not reported), left out. */
  unpricedRuns: number;
  configHashes: Set<string>;
}

/** Read measured costs from a traces JSONL file, with line-numbered errors. */
export async function readMeasuredRuns(file: string): Promise<MeasuredRuns> {
  const result: MeasuredRuns = { runs: [], unpricedRuns: 0, configHashes: new Set() };
  const lines = (await readFile(file, "utf8")).split("\n");
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const where = `${file}:${i + 1}`;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch (err) {
      throw new Error(`${where}: invalid JSON: ${errorMessage(err)}`, { cause: err });
    }
    const parsed = TraceCostLineSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `${where}: not a trace in the current format (schemaVersion ${TRACE_SCHEMA_VERSION}): ${z.prettifyError(parsed.error)}`,
      );
    }
    const t = parsed.data;
    result.configHashes.add(t.configHash);
    if (t.costUsd === null) result.unpricedRuns++;
    else result.runs.push({ caseId: t.caseId, costUsd: t.costUsd });
  }
  return result;
}
