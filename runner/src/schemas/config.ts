import { z } from "zod";

export const CONFIG_SCHEMA_VERSION = 1 as const;

/** `provider:model`, e.g. `anthropic:claude-sonnet-5-5`. */
export const ModelSpecSchema = z
  .string()
  .regex(/^[a-z0-9-]+:[^\s:][^\s]*$/, 'model must look like "provider:model"');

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
});
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

export const SnapshotSchema = z.looseObject({
  /** Identifies the data the tools read, e.g. a graph snapshot. */
  id: z.string().min(1),
  /**
   * Version of that data. Required because it is part of the config hash:
   * bumping it when the data changes gives the new runs a new hash.
   * Not checked against the server yet.
   */
  version: z.string().min(1),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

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
  mcpServers: z.array(McpServerConfigSchema).default([]),
  snapshot: SnapshotSchema.optional(),
});
export type RunConfig = z.infer<typeof RunConfigSchema>;
export type RunConfigInput = z.input<typeof RunConfigSchema>;
