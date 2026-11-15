import type { ErrorTrace } from "../schemas/trace.js";

/** Circuit-breaker state (decided in eval-kit#6): failed runs in a row, and the error that tripped it. */
export interface BreakerState {
  consecutiveErrors: number;
  trippedBy: ErrorTrace | null;
}

export const initialBreaker: BreakerState = { consecutiveErrors: 0, trippedBy: null };

/**
 * The breaker after one more finished run. Only failed runs (a trace `error`)
 * count, and a run without one resets the count. It trips after
 * `maxConsecutiveErrors` in a row, or at once on a fatal error; 0 turns it off.
 * Once tripped it stays tripped and keeps the first error that tripped it.
 */
export function nextBreaker(state: BreakerState, error: ErrorTrace | null, maxConsecutiveErrors: number): BreakerState {
  if (!error) return { ...state, consecutiveErrors: 0 };
  const consecutiveErrors = state.consecutiveErrors + 1;
  const trips = maxConsecutiveErrors > 0 && (error.fatal === true || consecutiveErrors >= maxConsecutiveErrors);
  return { consecutiveErrors, trippedBy: state.trippedBy ?? (trips ? error : null) };
}
