import { z } from "zod";

export const CONFIG_SCHEMA_VERSION = 1 as const;

const MODEL_SPEC = /^(?<provider>[a-z0-9-]+):(?<modelId>[^\s:][^\s]*)$/;

/** Split `provider:model`; null if it isn't one. The only definition of the format. */
export function parseModelSpec(spec: string): { provider: string; modelId: string } | null {
  const groups = MODEL_SPEC.exec(spec)?.groups;
  return groups ? { provider: groups.provider!, modelId: groups.modelId! } : null;
}

/** `provider:model`, e.g. `anthropic:claude-sonnet-5-5`. */
export const ModelSpecSchema = z
  .string()
  .refine((spec) => parseModelSpec(spec) !== null, 'model must look like "provider:model"');

export const ModelSettingsSchema = z.strictObject({
  temperature: z.number().min(0).optional(),
  topP: z.number().min(0).max(1).optional(),
  topK: z.number().int().positive().optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  stopSequences: z.array(z.string()).optional(),
  seed: z.number().int().optional(),
  /** Retries on transient API errors, per model call. */
  maxRetries: z.number().int().min(0).default(2),
});
export type ModelSettings = z.infer<typeof ModelSettingsSchema>;

const RatesSchema = z.strictObject({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
});

/** USD per million tokens for one model. */
export const PriceSchema = RatesSchema.extend({
  /** Different rates when a call's input (cached included) exceeds `aboveInputTokens`. */
  longContext: RatesSchema.extend({ aboveInputTokens: z.number().int().positive() }).optional(),
});
export type Price = z.infer<typeof PriceSchema>;

export const McpServerConfigSchema = z.strictObject({
  /** Unique name, recorded on every tool call. */
  name: z.string().regex(/^[A-Za-z0-9_-]+$/),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  /**
   * Extra env for the server process. Values may reference the runner's env as
   * `${VAR}`; they are expanded at launch, so secrets never enter the hash.
   */
  env: z.record(z.string(), z.string()).default({}),
  /** Working directory; relative paths resolve against the config file. */
  cwd: z.string().optional(),
  /** If set, only these tools are exposed to the model. */
  allowTools: z.array(z.string().min(1)).min(1).optional(),
  /**
   * How long one tool call may take before it fails with a timeout error (the
   * run continues). It changes what a run can do, so it is part of the hash.
   */
  toolTimeoutMs: z.number().int().positive().default(60_000),
});
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

export const SnapshotSchema = z.looseObject({
  /** Identifies the data the tools read, e.g. a graph snapshot. */
  id: z.string().min(1),
  /**
   * Version of that data. Required because it is part of the config hash:
   * bumping it when the data changes gives the new runs a new hash. Checked
   * against any MCP server that reports its snapshot (`SNAPSHOT_RESOURCE_URI`).
   */
  version: z.string().min(1),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

/**
 * MCP resource a server exposes to report which snapshot it loaded, as JSON
 * `{ "id": string, "version": string }`. The runner reads it at startup and
 * compares it with the config's `snapshot`. It's a resource, not a tool, so the
 * model never sees it.
 */
export const SNAPSHOT_RESOURCE_URI = "eval-kit://snapshot";

export const RunConfigSchema = z.strictObject({
  schemaVersion: z.literal(CONFIG_SCHEMA_VERSION),
  name: z.string().optional(),
  model: ModelSpecSchema,
  system: z.string().default(""),
  settings: ModelSettingsSchema.prefault({}),
  /** Max model calls within one turn. */
  maxSteps: z.number().int().positive().default(10),
  repeats: z.number().int().positive().default(1),
  /** Runs (case × repeat) executed at once. */
  concurrency: z.number().int().positive().default(1),
  /**
   * Stop starting runs after this many consecutive failed runs (traces with an
   * `error`), or at once on a fatal error such as a bad API key. 0 turns it off.
   */
  maxConsecutiveErrors: z.number().int().min(0).default(3),
  mcpServers: z.array(McpServerConfigSchema).default([]),
  snapshot: SnapshotSchema.optional(),
  /**
   * Prices by model id, overriding or adding to the built-in table. Used only to
   * compute costs, so it isn't part of the config hash.
   */
  pricing: z.record(z.string(), PriceSchema).default({}),
});
export type RunConfig = z.infer<typeof RunConfigSchema>;
export type RunConfigInput = z.input<typeof RunConfigSchema>;
