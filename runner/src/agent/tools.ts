import type { ToolSpec } from "../model/types.js";

/**
 * What an agent needs from its tools. Owned by the agent side so adapters and
 * test fakes can implement it without depending on MCP; `McpHost` is one implementation.
 */
export interface ToolExecutor {
  readonly tools: ToolSpec[];
  /** Never throws: failures come back as `isError` records the model can see. */
  call(name: string, args: unknown): Promise<ToolCallRecord>;
}

export interface ToolCallRecord {
  /** Server that handled the call; null if the tool was unknown. */
  server: string | null;
  /** Raw result from the tool backend, unmodified. Null if the call never returned one. */
  result: unknown | null;
  isError: boolean;
  /** Set when the call failed without a result (timeout, protocol error, bad args). */
  error: string | null;
  latencyMs: number;
  /** What the model sees. */
  output: string;
}
