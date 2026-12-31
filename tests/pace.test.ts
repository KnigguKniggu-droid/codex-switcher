import assert from "node:assert/strict";
import test from "node:test";
import { paceOf } from "../src/lib/pace.ts";
import type { UsageInfo } from "../src/types";

const now = 1_000_000;
const usage = (used: number, minutes: number, resetsIn: number, weekly?: [number, number]) => ({
  primary_used_percent: used, primary_window_minutes: minutes, primary_resets_at: now + resetsIn,
  secondary_used_percent: weekly?.[0] ?? null, secondary_window_minutes: weekly ? 10080 : null,
  secondary_resets_at: weekly ? now + weekly[1] : null, error: null,
}) as unknown as UsageInfo;

test("half used at half time lasts", () => {
  assert.deepEqual(paceOf(usage(50, 300, 9000), now), { limit: null, at: null });
});
test("fast use runs out before the reset", () => {
  // 80% in 2.5 hours: the last 20% take 2250 seconds
  const pace = paceOf(usage(80, 300, 9000), now)!;
  assert.equal(pace.limit?.id, "primary");
  assert.equal(Math.round(pace.at! - now), 2250);
});
test("names the limit that runs out first", () => {
  const pace = paceOf(usage(10, 300, 9000, [90, 302_400]), now)!;
  assert.equal(pace.limit?.id, "secondary");
});
test("says nothing about a window that has just begun or is unused", () => {
  assert.equal(paceOf(usage(5, 300, 17_900), now), null);
  assert.equal(paceOf(usage(1, 300, 9000), now), null);
  assert.equal(paceOf(undefined, now), null);
});
test("ignores a window that is over", () => {
  assert.equal(paceOf(usage(80, 300, -5), now), null);
});
