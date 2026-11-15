import { z } from "zod";

export const CASE_SCHEMA_VERSION = 1 as const;

export const UserTurnSchema = z.strictObject({
  role: z.literal("user"),
  content: z.string().min(1),
});
export type UserTurn = z.infer<typeof UserTurnSchema>;

/**
 * One eval case. `turns` is always an array so multi-turn cases need no format
 * change later; the runner currently accepts exactly one turn.
 * Unknown keys (capability, tags, source, ...) are kept so other tools can add
 * fields without breaking the runner.
 */
export const EvalCaseSchema = z.looseObject({
  schemaVersion: z.literal(CASE_SCHEMA_VERSION).default(CASE_SCHEMA_VERSION),
  id: z.string().min(1),
  turns: z.array(UserTurnSchema).min(1).max(1, "multi-turn cases are not supported yet; use exactly one turn"),
  /** Reference answer or facts for graders. The runner never reads it. */
  expected: z.unknown().optional(),
});
export type EvalCase = z.infer<typeof EvalCaseSchema>;

/**
 * The case's `shape`: what it takes to answer (lookup, comparison, relational,
 * aggregation, disambiguation, unanswerable). Optional and free-form; null when absent.
 */
export function caseShape(c: EvalCase): string | null {
  return typeof c.shape === "string" ? c.shape : null;
}

/** Where the case came from (e.g. developer, team, generated). Optional and free-form; null when absent. */
export function caseSource(c: EvalCase): string | null {
  return typeof c.source === "string" ? c.source : null;
}
