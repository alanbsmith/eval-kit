/**
 * The only file that imports the Vercel AI SDK. Swap this file to change the
 * model layer; the rest of the runner talks to the `Model` interface.
 */
import { anthropic } from "@ai-sdk/anthropic";
import {
  APICallError,
  LoadAPIKeyError,
  RetryError,
  createProviderRegistry,
  dynamicTool,
  generateText,
  jsonSchema,
  type CallWarning,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
} from "ai";
import type { FinishReason, Usage, Warning } from "../schemas/trace.js";
import { ModelError, type Message, type Model, type ModelRequest, type ModelResponse } from "./types.js";

// Warnings are recorded per step in the trace; the CLI prints each distinct one once.
// Respect a logger the host app set itself.
if (globalThis.AI_SDK_LOG_WARNINGS === undefined) globalThis.AI_SDK_LOG_WARNINGS = false;

/**
 * Supported providers: the `provider` prefix of a model spec → the AI SDK
 * provider and the env var holding its API key. To add a provider, add an
 * entry here and the same key to `registry` below; `satisfies` makes a
 * missing registry key a compile error.
 */
const PROVIDERS = {
  anthropic: { sdk: anthropic, apiKeyEnv: "ANTHROPIC_API_KEY" },
};
type ProviderName = keyof typeof PROVIDERS;

const registry = createProviderRegistry({ anthropic: PROVIDERS.anthropic.sdk } satisfies {
  [K in ProviderName]: (typeof PROVIDERS)[K]["sdk"];
});

function isProviderName(name: string): name is ProviderName {
  return Object.hasOwn(PROVIDERS, name);
}

function parseModelSpec(spec: string): { provider: string; modelId: string } {
  const i = spec.indexOf(":");
  if (i <= 0 || i === spec.length - 1) throw new Error(`model "${spec}" must look like "provider:model"`);
  return { provider: spec.slice(0, i), modelId: spec.slice(i + 1) };
}

/**
 * Resolve `provider:model` through the provider registry. Fails here, before
 * any work starts, if the provider is unknown or its API key env var is unset.
 */
export function resolveModel(spec: string): Model {
  const { provider, modelId } = parseModelSpec(spec);
  if (!isProviderName(provider)) {
    throw new Error(`unknown provider "${provider}"; supported: ${Object.keys(PROVIDERS).join(", ")}`);
  }
  const { apiKeyEnv } = PROVIDERS[provider];
  if (!process.env[apiKeyEnv]) throw new Error(`${apiKeyEnv} is not set (needed for ${spec})`);
  const lm = registry.languageModel(`${provider}:${modelId}`);
  return fromLanguageModel(lm, provider, modelId);
}

/** Wrap any AI SDK language model (also used by tests with a mock model). */
export function fromLanguageModel(lm: LanguageModel, provider: string, modelId: string): Model {
  return {
    provider,
    modelId,
    async generate(req: ModelRequest): Promise<ModelResponse> {
      const tools: ToolSet = {};
      for (const t of req.tools) {
        // No `execute`: the SDK returns tool calls and our loop runs them.
        tools[t.name] = dynamicTool({
          description: t.description,
          inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
        });
      }
      const { maxRetries, ...callSettings } = req.settings;
      const result = await generateText({
        model: lm,
        instructions: req.system || undefined,
        messages: toModelMessages(req.messages),
        tools: req.tools.length ? tools : undefined,
        maxRetries,
        abortSignal: req.abortSignal,
        ...callSettings,
      }).catch((err: unknown) => {
        throw toModelError(err);
      });
      return {
        text: result.text,
        reasoning: result.reasoningText ?? null,
        toolCalls: result.toolCalls.map((c) => ({ id: c.toolCallId, name: c.toolName, args: c.input })),
        finishReason: normalizeFinishReason(result.finishReason),
        rawFinishReason: result.rawFinishReason ?? null,
        responseModelId: result.response.modelId ?? null,
        usage: toUsage(result.usage),
        warnings: (result.warnings ?? []).map(toWarning),
        native: result.responseMessages.filter((m) => m.role === "assistant"),
      };
    },
  };
}

/** Statuses where retrying can't succeed: authentication, permission, unknown model. */
const FATAL_STATUS = new Set([401, 403, 404]);

/**
 * Wrap an AI SDK error so the runner can tell a setup failure (every run would
 * fail the same way) from one worth counting. 400 isn't fatal: some depend on
 * the case, like a prompt that's too long.
 */
function toModelError(err: unknown): ModelError {
  const last = RetryError.isInstance(err) ? err.lastError : err;
  const statusCode = APICallError.isInstance(last) ? (last.statusCode ?? null) : null;
  const fatal = LoadAPIKeyError.isInstance(last) || (statusCode !== null && FATAL_STATUS.has(statusCode));
  return new ModelError(err, { fatal });
}

function toModelMessages(messages: Message[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      out.push({ role: "user", content: m.content });
    } else if (m.role === "assistant") {
      if (Array.isArray(m.native) && m.native.length) {
        out.push(...(m.native as ModelMessage[]));
        continue;
      }
      out.push({
        role: "assistant",
        content: [
          ...(m.text ? [{ type: "text" as const, text: m.text }] : []),
          ...m.toolCalls.map((c) => ({
            type: "tool-call" as const,
            toolCallId: c.id,
            toolName: c.name,
            input: c.args,
          })),
        ],
      });
    } else {
      out.push({
        role: "tool",
        content: m.results.map((r) => ({
          type: "tool-result" as const,
          toolCallId: r.id,
          toolName: r.name,
          output: { type: r.isError ? ("error-text" as const) : ("text" as const), value: r.output },
        })),
      });
    }
  }
  return out;
}

function normalizeFinishReason(r: string): FinishReason {
  switch (r) {
    case "stop":
    case "tool-calls":
    case "length":
    case "content-filter":
    case "error":
      return r;
    default:
      return "other";
  }
}

function toWarning(w: CallWarning): Warning {
  switch (w.type) {
    case "unsupported":
      return { type: w.type, feature: w.feature, message: w.details ?? `${w.feature} is not supported` };
    case "compatibility":
      return { type: w.type, feature: w.feature, message: w.details ?? `${w.feature} runs in compatibility mode` };
    case "deprecated":
      return { type: w.type, feature: w.setting, message: w.message };
    case "other":
      return { type: w.type, feature: null, message: w.message };
    default:
      return { type: "other", feature: null, message: JSON.stringify(w) };
  }
}

function toUsage(u: LanguageModelUsage): Usage {
  return {
    inputTokens: u.inputTokens ?? null,
    outputTokens: u.outputTokens ?? null,
    totalTokens: u.totalTokens ?? null,
    cacheReadTokens: u.inputTokenDetails?.cacheReadTokens ?? null,
    cacheWriteTokens: u.inputTokenDetails?.cacheWriteTokens ?? null,
    reasoningTokens: u.outputTokenDetails?.reasoningTokens ?? null,
  };
}
