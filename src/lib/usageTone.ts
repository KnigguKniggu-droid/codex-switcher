import type { UsageInfo } from "../types";

export type UsageTone = "ok" | "low" | "out" | "none";

export interface LimitWindow {
  id: string;
  /** Set for the windows a provider names itself. */
  name?: string;
  used: number;
  minutes: number | null;
  resetsAt: number | null;
}

export function limitWindows(usage: UsageInfo | undefined): LimitWindow[] {
  if (!usage || usage.error) return [];
  if (usage.windows?.length) {
    return usage.windows.map((w) => ({
      id: w.id, name: w.label, used: w.used_percent, minutes: w.window_minutes, resetsAt: w.resets_at,
    }));
  }
  const windows: LimitWindow[] = [];
  if (usage.primary_used_percent != null) {
    windows.push({ id: "primary", used: usage.primary_used_percent, minutes: usage.primary_window_minutes, resetsAt: usage.primary_resets_at });
  }
  if (usage.secondary_used_percent != null) {
    windows.push({ id: "secondary", used: usage.secondary_used_percent, minutes: usage.secondary_window_minutes, resetsAt: usage.secondary_resets_at });
  }
  return windows;
}

export const remaining = (used: number) => Math.min(100, Math.max(0, 100 - used));

export function toneOf(percentLeft: number | null): UsageTone {
  if (percentLeft === null) return "none";
  return percentLeft <= 10 ? "out" : percentLeft <= 30 ? "low" : "ok";
}

/** The limit that stops work first. */
export function tightestWindow(usage: UsageInfo | undefined): LimitWindow | null {
  return limitWindows(usage).reduce<LimitWindow | null>(
    (tightest, w) => (!tightest || w.used > tightest.used ? w : tightest), null);
}

export function usageTone(usage: UsageInfo | undefined): UsageTone {
  const tightest = tightestWindow(usage);
  return toneOf(tightest && remaining(tightest.used));
}
