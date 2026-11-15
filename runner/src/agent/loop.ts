import type { UserTurn } from "../schemas/case.js";
import type { ModelSettings } from "../schemas/config.js";
import type { ErrorTrace, StepTrace, StopReason, TurnTrace } from "../schemas/trace.js";
import { sumUsage, toErrorTrace } from "../trace/helpers.js";
import type { ToolExecutor } from "./tools.js";
import type { Message, Model, ModelResponse } from "../model/types.js";

/** Agent adapter: turns + tools in, turn traces out. The built-in loop is one implementation. */
export interface AgentAdapter {
  runTurn(input: TurnInput): Promise<TurnTrace>;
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

  async runTurn({ index, turn, history, tools, abortSignal }: TurnInput): Promise<TurnTrace> {
    const { model, system, settings, maxSteps } = this.opts;
    history.push({ role: "user", content: turn.content });
    const steps: StepTrace[] = [];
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

      const step: StepTrace = {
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
        stopReason = stopReasonFor(res.finishReason);
        break;
      }

      // Sequential, in the order the model asked: deterministic order and clean per-call latency.
      const results = [];
      for (const call of res.toolCalls) {
        const r = await tools.call(call.name, call.args);
        step.toolCalls.push({
          id: call.id,
          name: call.name,
          server: r.server,
          args: call.args,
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

function stopReasonFor(finish: ModelResponse["finishReason"]): StopReason {
  switch (finish) {
    case "stop":
      return "end_turn";
    case "length":
      return "length";
    case "content-filter":
      return "content_filter";
    case "error":
      return "error";
    default:
      return "other";
  }
}
