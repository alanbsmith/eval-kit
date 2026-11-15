import { caseShape, caseSource, type EvalCase } from "../schemas/case.js";
import { compareStrings } from "../util.js";

/**
 * A pilot set: the first case (by id) of each shape × source combination, so a
 * cheap first run still covers every kind of question. Run it with one repeat.
 * Cases without `shape` or `source` form their own groups.
 */
export function selectPilot(cases: EvalCase[]): EvalCase[] {
  const picked = new Map<string, EvalCase>();
  for (const c of cases.toSorted((a, b) => compareStrings(a.id, b.id))) {
    const key = JSON.stringify([caseShape(c), caseSource(c)]);
    if (!picked.has(key)) picked.set(key, c);
  }
  return [...picked.values()];
}
