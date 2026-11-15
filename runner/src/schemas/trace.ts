import { z } from "zod";
import { ModelSettingsSchema, PriceSchema, SnapshotSchema } from "./config.js";
import { UserTurnSchema } from "./case.js";

/**
 * 2: adds `costUsd` (per step and per run) and `model.price`.
 * 1: the first format. Traces written before snapshot verification also lack
 *    `snapshotStatus` and `mcpServers[].snapshot` but still say 1.
 */
export const TRACE_SCHEMA_VERSION = 2 as const;

const nullableInt = z.number().int().nonnegative().nullable();

export const UsageSchema = z.strictObject({
  inputTokens: nullableInt,
  outputTokens: nullableInt,
  totalTokens: nullableInt,
  cacheReadTokens: nullableInt,
  cacheWriteTokens: nullableInt,
  reasoningTokens: nullableInt,
});
export type Usage = z.infer<typeof UsageSchema>;

export const ToolCallTraceSchema = z.strictObject({
  /** Provider-assigned tool call id. */
  id: z.string(),
  name: z.string(),
  /** MCP server that handled the call; null if the tool was unknown, not allowed, or not run. */
  server: z.string().nullable(),
  args: z.unknown(),
  /**
   * False when the model asked for the call on the last allowed step: the
   * turn ended at `maxSteps`, so it was not run and `result` is null.
   */
  executed: z.boolean(),
  /** Raw MCP `CallToolResult`, unmodified. Null when the call threw or was not run. */
  result: z.unknown().nullable(),
  /** True if the server reported `isError` or the call threw. */
  isError: z.boolean(),
  /** Message when the call threw (protocol error, timeout, unknown tool). */
  error: z.string().nullable(),
  latencyMs: z.number().nonnegative(),
});
export type ToolCallTrace = z.infer<typeof ToolCallTraceSchema>;

/** Normalized finish reason of one model call. */
export const FinishReasonSchema = z.enum(["stop", "tool-calls", "length", "content-filter", "error", "other"]);
export type FinishReason = z.infer<typeof FinishReasonSchema>;

/** A provider warning for one model call, e.g. an ignored setting. */
export const WarningSchema = z.strictObject({
  type: z.enum(["unsupported", "compatibility", "deprecated", "other"]),
  /** Setting or feature it is about, e.g. `temperature`. */
  feature: z.string().nullable(),
  message: z.string(),
});
export type Warning = z.infer<typeof WarningSchema>;

export const StepTraceSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  text: z.string(),
  reasoning: z.string().nullable(),
  finishReason: FinishReasonSchema,
  /** Provider's own finish reason string, e.g. `end_turn`. */
  rawFinishReason: z.string().nullable(),
  /** Model id the provider reported for this call. */
  responseModelId: z.string().nullable(),
  usage: UsageSchema,
  /** USD for this model call at `model.price`; null if unpriced or tokens weren't reported. */
  costUsd: z.number().nonnegative().nullable(),
  /** Latency of the model call alone. */
  latencyMs: z.number().nonnegative(),
  toolCalls: z.array(ToolCallTraceSchema),
  warnings: z.array(WarningSchema),
});
export type StepTrace = z.infer<typeof StepTraceSchema>;

/** Why a turn (and so a single-turn run) ended. */
export const StopReasonSchema = z.enum([
  /** Model answered without calling more tools. */
  "end_turn",
  /** Hit `maxSteps` while the model still wanted tools. */
  "max_steps",
  /** Output token limit. */
  "length",
  "content_filter",
  /** Model call or runner failed; see `error`. */
  "error",
  "other",
]);
export type StopReason = z.infer<typeof StopReasonSchema>;

export const ErrorTraceSchema = z.strictObject({
  /** Where it failed: `model`, `mcp`, or `runner`. */
  stage: z.enum(["model", "mcp", "runner"]),
  name: z.string(),
  message: z.string(),
  /**
   * True when retrying can't succeed (authentication, permission, unknown
   * model), so the batch stops at once; absent otherwise. Optional, so traces
   * without it stay valid at the same `schemaVersion`.
   */
  fatal: z.boolean().optional(),
});
export type ErrorTrace = z.infer<typeof ErrorTraceSchema>;

export const TurnTraceSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  input: UserTurnSchema,
  steps: z.array(StepTraceSchema),
  /** Text of the last step, or null if the turn produced no answer. */
  output: z.string().nullable(),
  stopReason: StopReasonSchema,
  usage: UsageSchema,
  error: ErrorTraceSchema.nullable(),
});
export type TurnTrace = z.infer<typeof TurnTraceSchema>;

export const ToolInfoSchema = z.strictObject({
  server: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** JSON Schema of the tool input, as the server reported it. */
  inputSchema: z.record(z.string(), z.unknown()),
});
export type ToolInfo = z.infer<typeof ToolInfoSchema>;

export const SnapshotStatusSchema = z.enum(["verified", "unverified", "none", "mismatch", "invalid"]);
export type SnapshotStatus = z.infer<typeof SnapshotStatusSchema>;

export const McpServerInfoSchema = z.strictObject({
  name: z.string(),
  /** What the server reported in `initialize`. */
  serverName: z.string().nullable(),
  serverVersion: z.string().nullable(),
  /** Snapshot the server reported through the `eval-kit://snapshot` resource; null if it doesn't report one. */
  snapshot: SnapshotSchema.nullable(),
  /** Why the server's snapshot report couldn't be read (unreadable or malformed); null otherwise. */
  snapshotError: z.string().nullable(),
});
export type McpServerInfo = z.infer<typeof McpServerInfoSchema>;

/** One run of one case: one JSONL line. */
export const TraceSchema = z.strictObject({
  schemaVersion: z.literal(TRACE_SCHEMA_VERSION),
  /** Shared by every trace from one runner invocation. */
  runId: z.string(),
  traceId: z.string(),
  configHash: z.string(),
  configName: z.string().nullable(),
  caseId: z.string(),
  /** 0-based repeat index. */
  repeat: z.number().int().nonnegative(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  durationMs: z.number().nonnegative(),
  model: z.strictObject({
    /** As written in the config. */
    requested: z.string(),
    provider: z.string(),
    modelId: z.string(),
    /** Settings from the config, as passed to the provider. */
    settings: ModelSettingsSchema,
    /**
     * Keys of `settings` the provider reported as unsupported and ignored in
     * any step of this run. Effective settings = `settings` minus these.
     */
    ignoredSettings: z.array(z.string()),
    /** Rates used for `costUsd` (USD per million tokens); null if the model has no price. */
    price: PriceSchema.nullable(),
    maxSteps: z.number().int().positive(),
    system: z.string(),
  }),
  snapshot: SnapshotSchema.nullable(),
  /**
   * Whether the MCP servers confirmed the config's snapshot:
   * - `verified`: every server that reports a snapshot matches the config
   * - `unverified`: the config names a snapshot, but no server reports one
   * - `none`: no snapshot configured or reported
   * - `mismatch`: a server reports a different snapshot, or one the config lacks
   * - `invalid`: a server offers a snapshot report that can't be read
   * `mismatch` and `invalid` stop the batch before any model call. They only
   * appear in a trace when a server's report changes mid-batch; that run then
   * has an `mcp` error and no model calls.
   */
  snapshotStatus: SnapshotStatusSchema,
  mcpServers: z.array(McpServerInfoSchema),
  /** Exact tool list the model saw, after allow-lists. */
  tools: z.array(ToolInfoSchema),
  turns: z.array(TurnTraceSchema),
  finalAnswer: z.string().nullable(),
  stopReason: StopReasonSchema,
  usage: UsageSchema,
  /** USD for the whole run (sum of step costs); null if any step is unpriced. */
  costUsd: z.number().nonnegative().nullable(),
  error: ErrorTraceSchema.nullable(),
});
export type Trace = z.infer<typeof TraceSchema>;
