import type { ModelSettings } from "../schemas/config.js";
import type { FinishReason, Usage, Warning } from "../schemas/trace.js";

/** The runner's own model interface. Nothing outside src/model sees AI SDK types. */

export interface ToolSpec {
  name: string;
  description?: string;
  /** JSON Schema for the tool input, as the MCP server reported it. */
  inputSchema: Record<string, unknown>;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  args: unknown;
}

export interface ToolCallOutcome {
  id: string;
  name: string;
  /** Text the model sees as the tool result. */
  output: string;
  isError: boolean;
}

export type Message =
  | { role: "user"; content: string }
  | {
      role: "assistant";
      text: string;
      toolCalls: ToolCallRequest[];
      /**
       * Opaque provider-native form of this message (e.g. with reasoning
       * signatures). Only the model module that produced it reads it back.
       */
      native?: unknown;
    }
  | { role: "tool"; results: ToolCallOutcome[] };

export interface ModelRequest {
  system: string;
  messages: Message[];
  tools: ToolSpec[];
  settings: ModelSettings;
  abortSignal?: AbortSignal;
}

export interface ModelResponse {
  text: string;
  reasoning: string | null;
  toolCalls: ToolCallRequest[];
  finishReason: FinishReason;
  rawFinishReason: string | null;
  responseModelId: string | null;
  usage: Usage;
  warnings: Warning[];
  /** Goes into `Message.native` for the assistant message. */
  native?: unknown;
}

/** A resolved model: one call = one step, no tool execution. */
export interface Model {
  readonly provider: string;
  readonly modelId: string;
  generate(request: ModelRequest): Promise<ModelResponse>;
}

/**
 * A model call that failed. `fatal` means retrying can't succeed, so every
 * run would fail the same way: an authentication or permission failure, an
 * unknown model, or a missing API key. Keeps the original error's name and
 * message for traces.
 */
export class ModelError extends Error {
  readonly fatal: boolean;

  constructor(cause: unknown, opts: { fatal: boolean }) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = cause instanceof Error ? cause.name : "Error";
    this.fatal = opts.fatal;
  }
}
