import type { Price } from "../schemas/config.js";
import type { Usage } from "../schemas/trace.js";

/** When `DEFAULT_PRICING` was last checked against Anthropic's published prices. */
export const DEFAULT_PRICING_AS_OF = "2026-11-03";

/**
 * USD per million tokens, Anthropic first-party API rates. Cache writes assume
 * the 5-minute cache (1.25x input). Override or add models under `pricing` in
 * the run config; check these before quoting dollar figures.
 */
export const DEFAULT_PRICING: Readonly<Record<string, Price>> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    // Cache rates aren't published separately; assumed at the usual 0.1x / 1.25x of input.
    cacheRead: 0.01,
    cacheWrite: 0.125,
    longContext: { aboveInputTokens: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
};

/** The price for a model id: the config's override, else the default, else null. */
export function priceFor(modelId: string, overrides: Readonly<Record<string, Price>> = {}): Price | null {
  return overrides[modelId] ?? DEFAULT_PRICING[modelId] ?? null;
}

/**
 * Cost of one model call in USD, or null when there's no price or the provider
 * didn't report input/output tokens (null keeps reports from showing a wrong $0).
 * `inputTokens` includes cached tokens, so the uncached part is what's left.
 */
export function costOf(usage: Usage, price: Price | null): number | null {
  if (!price || usage.inputTokens === null || usage.outputTokens === null) return null;
  const cacheRead = usage.cacheReadTokens ?? 0;
  const cacheWrite = usage.cacheWriteTokens ?? 0;
  const uncached = Math.max(0, usage.inputTokens - cacheRead - cacheWrite);
  const rate = price.longContext && usage.inputTokens > price.longContext.aboveInputTokens ? price.longContext : price;
  return (
    (uncached * rate.input +
      cacheRead * rate.cacheRead +
      cacheWrite * rate.cacheWrite +
      usage.outputTokens * rate.output) /
    1_000_000
  );
}

/** Sum of costs, or null if any is unknown. An empty list costs 0. */
export function sumCosts(costs: (number | null)[]): number | null {
  let total = 0;
  for (const c of costs) {
    if (c === null) return null;
    total += c;
  }
  return total;
}
