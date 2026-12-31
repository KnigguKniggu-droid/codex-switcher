import type { UsageInfo } from "../types";
import { limitWindows, remaining, type LimitWindow } from "./usageTone.ts";

export interface Pace {
  /** The limit that runs out first at the average speed so far, or `null` when all of them last. */
  limit: LimitWindow | null;
  /** When it runs out, in seconds. */
  at: number | null;
}

/**
 * Carries the average use of each window so far on to its reset.
 * `null` when there is too little to go on: a window that has just begun, or hardly any use.
 */
export function paceOf(usage: UsageInfo | undefined, now = Date.now() / 1000): Pace | null {
  let isKnown = false;
  let first: Pace = { limit: null, at: null };
  for (const limit of limitWindows(usage)) {
    if (!limit.minutes || !limit.resetsAt || limit.resetsAt <= now) continue;
    const length = limit.minutes * 60;
    const gone = length - (limit.resetsAt - now);
    if (gone < length * 0.1 || limit.used < 3) continue;
    isKnown = true;
    const at = now + remaining(limit.used) / (limit.used / gone);
    if (at < limit.resetsAt && (first.at === null || at < first.at)) first = { limit, at };
  }
  return isKnown ? first : null;
}
