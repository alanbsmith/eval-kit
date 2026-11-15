import { MockLanguageModelV4 } from "ai/test";
import { fromLanguageModel } from "../src/model/ai-sdk.js";
import type { Model } from "../src/model/types.js";

type MockResult = ConstructorParameters<typeof MockLanguageModelV4>[0] extends infer O
  ? O extends { doGenerate?: infer G }
    ? Extract<G, unknown[]>[number]
    : never
  : never;

const usage = (input: number, output: number) => ({
  inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: output, text: output, reasoning: 0 },
});

export function textResult(text: string, warnings: unknown[] = []): MockResult {
  return {
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "end_turn" },
    usage: usage(100, 20),
    warnings,
    response: { modelId: "mock-model-2026" },
  } as MockResult;
}

export function toolResult(
  calls: Array<{ id: string; name: string; args: unknown }>,
  text = "",
  warnings: unknown[] = [],
): MockResult {
  return {
    content: [
      ...(text ? [{ type: "text" as const, text }] : []),
      ...calls.map((c) => ({
        type: "tool-call" as const,
        toolCallId: c.id,
        toolName: c.name,
        input: JSON.stringify(c.args),
      })),
    ],
    finishReason: { unified: "tool-calls", raw: "tool_use" },
    usage: usage(50, 10),
    warnings,
    response: { modelId: "mock-model-2026" },
  } as MockResult;
}

/**
 * A Model backed by the AI SDK's mock, going through the real adapter code.
 * Each call returns the next scripted result, or throws it if it's an Error.
 */
export function mockModel(results: (MockResult | Error)[]): { model: Model; mock: MockLanguageModelV4 } {
  const queue = [...results];
  const mock = new MockLanguageModelV4({
    provider: "mock",
    modelId: "mock-model",
    doGenerate: async () => {
      const next = queue.shift();
      if (!next) throw new Error("mock model: no more scripted responses");
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { model: fromLanguageModel(mock, "mock", "mock-model"), mock };
}
