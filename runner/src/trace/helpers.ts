import type { ErrorTrace, Usage } from "../schemas/trace.js";

/** Message of anything thrown, which in JS need not be an Error. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function toErrorTrace(stage: ErrorTrace["stage"], err: unknown): ErrorTrace {
  const trace: ErrorTrace = { stage, name: err instanceof Error ? err.name : "Error", message: errorMessage(err) };
  // Any error may say it's fatal (the model layer's ModelError does); no import needed.
  if (typeof err === "object" && err !== null && "fatal" in err && err.fatal === true) trace.fatal = true;
  return trace;
}

export function emptyUsage(): Usage {
  return {
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
  };
}

/** Sum each field; a field stays null only if every input is null. */
export function sumUsage(usages: Usage[]): Usage {
  const total = emptyUsage();
  for (const u of usages) {
    for (const k of Object.keys(total) as (keyof Usage)[]) {
      const v = u[k];
      if (v != null) total[k] = (total[k] ?? 0) + v;
    }
  }
  return total;
}

/** Every step of every turn, in order. */
export function stepsOf<S>(turns: readonly { steps: readonly S[] }[]): S[] {
  return turns.flatMap((t) => t.steps);
}
