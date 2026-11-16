import type { ToolSpec } from "../model/types.js";
import type { ToolCallTrace } from "../schemas/trace.js";

/**
 * What an agent needs from its tools. Owned by the agent side so adapters and
 * test fakes can implement it without depending on MCP; `McpHost` is one implementation.
 */
export interface ToolExecutor {
  readonly tools: ToolSpec[];
  /** Never throws: failures come back as `isError` records the model can see. */
  call(name: string, args: unknown): Promise<ToolCallRecord>;
}

/** What a tool backend reports for one call: the trace's outcome fields, plus what the model sees. */
export type ToolCallRecord = Pick<ToolCallTrace, "server" | "result" | "isError" | "error" | "latencyMs"> & {
  /** What the model sees. */
  output: string;
};
