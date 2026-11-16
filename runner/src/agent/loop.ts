import type { UserTurn } from "../schemas/case.js";
import type { ModelSettings } from "../schemas/config.js";
import type { ErrorTrace, FinishReason, StepTrace, StopReason, TurnTrace } from "../schemas/trace.js";
import { sumUsage, toErrorTrace } from "../trace/helpers.js";
import type { ToolExecutor } from "./tools.js";
import type { Message, Model, ModelResponse } from "../model/types.js";

/** A step as an agent adapter reports it. The runner adds `costUsd`, since only it knows prices. */
export type AgentStep = Omit<StepTrace, "costUsd">;
export type AgentTurn = Omit<TurnTrace, "steps"> & { steps: AgentStep[] };

/** Agent adapter: turns + tools in, turn traces out. The built-in loop is one implementation. */
export interface AgentAdapter {
  runTurn(input: TurnInput): Promise<AgentTurn>;
}

export interface TurnInput {
  index: number;
  turn: UserTurn;
  /** Conversation so far; the loop appends to it. */
  history: Message[];
  tools: ToolExecutor;
  abortSignal?: AbortSignal;
}

export interface BuiltInAgentOptions {
  model: Model;
  system: string;
  settings: ModelSettings;
  maxSteps: number;
}

/** Small loop: call the model, run its tool calls, repeat until it answers or hits maxSteps. */
export class BuiltInAgent implements AgentAdapter {
  constructor(private readonly opts: BuiltInAgentOptions) {}

  async runTurn({ index, turn, history, tools, abortSignal }: TurnInput): Promise<AgentTurn> {
    const { model, system, settings, maxSteps } = this.opts;
    history.push({ role: "user", content: turn.content });
    const steps: AgentStep[] = [];
    let stopReason: StopReason = "max_steps";
    let error: ErrorTrace | null = null;

    for (let i = 0; i < maxSteps; i++) {
      let res: ModelResponse;
      const t0 = performance.now();
      try {
        res = await model.generate({ system, messages: history, tools: tools.tools, settings, abortSignal });
      } catch (err) {
        error = toErrorTrace("model", err);
        stopReason = "error";
        break;
      }
      const latencyMs = performance.now() - t0;
      history.push({ role: "assistant", text: res.text, toolCalls: res.toolCalls, native: res.native });

      const step: AgentStep = {
        index: i,
        text: res.text,
        reasoning: res.reasoning,
        finishReason: res.finishReason,
        rawFinishReason: res.rawFinishReason,
        responseModelId: res.responseModelId,
        usage: res.usage,
        latencyMs,
        toolCalls: [],
        warnings: res.warnings,
      };
      steps.push(step);

      if (res.toolCalls.length === 0) {
        stopReason = STOP_REASON[res.finishReason];
        if (stopReason === "error") {
          error = {
            stage: "model",
            name: "ModelFinishError",
            message: `model finished with reason "error"${res.rawFinishReason ? ` (${res.rawFinishReason})` : ""}`,
          };
        }
        break;
      }

      if (i === maxSteps - 1) {
        // Out of steps: no model call follows, so running the tools would only cost time.
        // Record what was asked for, and give each call a result so history stays valid.
        const reason = `not run: maxSteps (${maxSteps}) reached`;
        for (const call of res.toolCalls) {
          step.toolCalls.push({
            id: call.id,
            name: call.name,
            server: null,
            args: call.args,
            executed: false,
            result: null,
            isError: false,
            error: null,
            latencyMs: 0,
          });
        }
        history.push({
          role: "tool",
          results: res.toolCalls.map((c) => ({ id: c.id, name: c.name, output: `Error: ${reason}`, isError: true })),
        });
        break;
      }

      // Sequential, in the order the model asked: deterministic order and clean per-call latency.
      const results = [];
      for (const call of res.toolCalls) {
        const r = await tools.call(call.name, call.args);
        // Named fields only: a custom executor's extra properties must not reach the trace.
        step.toolCalls.push({
          id: call.id,
          name: call.name,
          server: r.server,
          args: call.args,
          executed: true,
          result: r.result,
          isError: r.isError,
          error: r.error,
          latencyMs: r.latencyMs,
        });
        results.push({ id: call.id, name: call.name, output: r.output, isError: r.isError });
      }
      history.push({ role: "tool", results });
    }

    const last = steps.at(-1);
    const output = stopReason === "max_steps" || !last || !last.text ? null : last.text;
    return { index, input: turn, steps, output, stopReason, usage: sumUsage(steps.map((s) => s.usage)), error };
  }
}

/** How a model call's finish reason ends a turn when it asked for no tools. */
const STOP_REASON: Record<FinishReason, StopReason> = {
  stop: "end_turn",
  length: "length",
  "content-filter": "content_filter",
  error: "error",
  "tool-calls": "other",
  other: "other",
};
