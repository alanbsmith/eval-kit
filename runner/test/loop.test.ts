import { describe, expect, it } from "vitest";
import { BuiltInAgent } from "../src/agent/loop.js";
import type { ToolCallRecord, ToolExecutor } from "../src/agent/tools.js";
import type { Message } from "../src/model/types.js";
import { mockModel, textResult, toolResult } from "./helpers.js";

function fakeTools(handlers: Record<string, (args: Record<string, unknown>) => Partial<ToolCallRecord>>): ToolExecutor {
  return {
    tools: Object.keys(handlers).map((name) => ({
      name,
      description: `${name} tool`,
      inputSchema: { type: "object", properties: { id: { type: "string" } } },
    })),
    async call(name, args) {
      const h = handlers[name];
      if (!h) return { server: null, result: null, isError: true, error: "unknown", latencyMs: 0, output: "unknown" };
      return {
        server: "fake",
        result: { content: [] },
        isError: false,
        error: null,
        latencyMs: 1,
        output: "ok",
        ...h(args as Record<string, unknown>),
      };
    },
  };
}

const settings = { maxRetries: 0 };
const searchStep = (id: string) => toolResult([{ id, name: "search", args: { id } }]);
const turn = { role: "user" as const, content: "Which icons does IconButton use?" };

describe("BuiltInAgent", () => {
  it("runs multi-step tool calls and records each step", async () => {
    const { model, mock } = mockModel([
      toolResult([{ id: "t1", name: "search", args: { id: "IconButton" } }], "Looking it up."),
      toolResult([
        { id: "t2", name: "related", args: { id: "c:icon-button" } },
        { id: "t3", name: "related", args: { id: "c:button" } },
      ]),
      textResult("trashIcon and plusIcon."),
    ]);
    const tools = fakeTools({
      search: () => ({ output: '[{"id":"c:icon-button"}]', result: { content: [{ type: "text", text: "hit" }] } }),
      related: (a) => ({ output: `rel ${String(a.id)}` }),
    });
    const agent = new BuiltInAgent({ model, system: "sys", settings, maxSteps: 5 });
    const history: Message[] = [];
    const t = await agent.runTurn({ index: 0, turn, history, tools });

    expect(t.stopReason).toBe("end_turn");
    expect(t.output).toBe("trashIcon and plusIcon.");
    expect(t.steps.map((s) => s.toolCalls.map((c) => c.id))).toEqual([["t1"], ["t2", "t3"], []]);
    expect(t.steps[0]).toMatchObject({
      text: "Looking it up.",
      finishReason: "tool-calls",
      rawFinishReason: "tool_use",
    });
    expect(t.steps[0]!.toolCalls[0]).toMatchObject({
      name: "search",
      server: "fake",
      args: { id: "IconButton" },
      result: { content: [{ type: "text", text: "hit" }] },
      isError: false,
    });
    expect(t.steps[2]!.responseModelId).toBe("mock-model-2026");
    expect(t.usage).toMatchObject({ inputTokens: 200, outputTokens: 40, totalTokens: 240 });

    // The model saw the system prompt and the tool results from earlier steps.
    const last = mock.doGenerateCalls[2]!;
    expect(JSON.stringify(last.prompt)).toContain("rel c:button");
    expect(last.prompt[0]).toMatchObject({ role: "system", content: "sys" });
    expect(history.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant", "tool", "assistant"]);
  });

  it("stops at maxSteps with no answer and doesn't run last-step tools", async () => {
    const { model } = mockModel([searchStep("a"), searchStep("b")]);
    const ran: unknown[] = [];
    const agent = new BuiltInAgent({ model, system: "", settings, maxSteps: 2 });
    const history: Message[] = [];
    const t = await agent.runTurn({ index: 0, turn, history, tools: fakeTools({ search: (a) => (ran.push(a), {}) }) });
    expect(t.stopReason).toBe("max_steps");
    expect(t.output).toBeNull();
    expect(t.error).toBeNull();
    expect(t.steps).toHaveLength(2);
    expect(ran).toEqual([{ id: "a" }]);
    expect(t.steps[0]!.toolCalls[0]).toMatchObject({ executed: true, server: "fake" });
    expect(t.steps[1]!.toolCalls[0]).toMatchObject({
      id: "b",
      args: { id: "b" },
      executed: false,
      server: null,
      result: null,
      isError: false,
      latencyMs: 0,
    });
    // every tool call in history has a matching result, so the conversation stays valid
    expect(history.at(-1)).toMatchObject({ role: "tool", results: [{ id: "b", isError: true }] });
  });

  it("records an error when the model finishes with reason error", async () => {
    const { model } = mockModel([{ ...textResult(""), finishReason: { unified: "error", raw: "overloaded" } }]);
    const agent = new BuiltInAgent({ model, system: "", settings, maxSteps: 3 });
    const t = await agent.runTurn({ index: 0, turn, history: [], tools: fakeTools({}) });
    expect(t.stopReason).toBe("error");
    expect(t.error).toEqual({
      stage: "model",
      name: "ModelFinishError",
      message: 'model finished with reason "error" (overloaded)',
    });
  });

  it("passes tool errors back to the model and keeps going", async () => {
    const { model, mock } = mockModel([
      toolResult([
        { id: "x", name: "nope", args: {} },
        { id: "y", name: "flaky", args: {} },
      ]),
      textResult("Couldn't find it."),
    ]);
    const tools = fakeTools({
      flaky: () => ({ isError: true, error: "timeout", result: null, output: "Error: timeout" }),
    });
    const agent = new BuiltInAgent({ model, system: "", settings, maxSteps: 3 });
    const t = await agent.runTurn({ index: 0, turn, history: [], tools });
    expect(t.stopReason).toBe("end_turn");
    expect(t.steps[0]!.toolCalls.map((c) => [c.name, c.isError, c.error])).toEqual([
      ["nope", true, "unknown"],
      ["flaky", true, "timeout"],
    ]);
    expect(JSON.stringify(mock.doGenerateCalls[1]!.prompt)).toContain("Error: timeout");
  });

  it("records a model error with the steps that ran before it", async () => {
    const { model } = mockModel([toolResult([{ id: "a", name: "search", args: {} }])]);
    const agent = new BuiltInAgent({ model, system: "", settings, maxSteps: 5 });
    const t = await agent.runTurn({ index: 0, turn, history: [], tools: fakeTools({ search: () => ({}) }) });
    expect(t.stopReason).toBe("error");
    expect(t.error).toMatchObject({ stage: "model" });
    expect(t.error!.message).toContain("no more scripted responses");
    expect(t.steps).toHaveLength(1);
  });
});
