import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import type {
  AccountDailyUsage,
  AccountTopInvocation,
  AccountUsageStats as AccountUsageStatsInfo,
  UsageInfo,
} from "../types";
import { invokeBackend } from "../lib/platform";
import { Icon } from "./Icon";

interface AccountUsageStatsProps {
  accountId: string;
  enabled: boolean;
  open: boolean;
  usage?: UsageInfo;
  usageLoading?: boolean;
}

function emptyStats(accountId: string, error: string): AccountUsageStatsInfo {
  return {
    account_id: accountId,
    available: false,
    source: "Codex usage stats via ChatGPT backend",
    generated_at: null,
    stats_as_of: null,
    summary: {
      lifetime_tokens: null,
      peak_daily_tokens: null,
      longest_task_seconds: null,
      current_streak_days: null,
      longest_streak_days: null,
    },
    activity: {
      fast_mode_percent: null,
      reasoning_effort: null,
      reasoning_effort_percent: null,
      skills_explored: null,
      total_skills_used: null,
      total_threads: null,
    },
    daily: [],
    top_invocations: [],
    reset_credits: null,
    error,
  };
}

function formatTokens(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return "--";
  const abs = Math.abs(tokens);
  if (abs >= 1_000_000_000) return `${(tokens / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return `${tokens}`;
}

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  return new Intl.NumberFormat().format(value);
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "--";
  return `${Math.round(value)}%`;
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "--";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

function formatDateLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parsed);
}

function formatGeneratedAt(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return t("just now");
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)}${t("m ago")}`;
  if (diff < 24 * 60 * 60_000) return `${Math.floor(diff / (60 * 60_000))}${t("h ago")}`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function dayKey(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sumDays(daily: AccountDailyUsage[], days: number): number {
  const keys = new Set(Array.from({ length: days }, (_, index) => dayKey(index)));
  return daily.reduce((total, day) => (keys.has(day.date) ? total + day.tokens : total), 0);
}

type ActivityRange = 30 | 90 | 180 | "all";

const ACTIVITY_RANGE_OPTIONS: { value: ActivityRange; label: string }[] = [
  { value: 30, label: "30d" },
  { value: 90, label: "3 mo" },
  { value: 180, label: "6 mo" },
  { value: "all", label: "All" },
];

function activityRangeLabel(range: ActivityRange): string {
  switch (range) {
    case 30:
      return t("Last 30 days");
    case 90:
      return t("Last 3 months");
    case 180:
      return t("Last 6 months");
    case "all":
      return t("All reported");
  }
}

interface Bar {
  date: string;
  /** `null` when nothing was reported, which is not the same as zero. */
  tokens: number | null;
}

const WEEK = 7;

/** Days, or whole weeks once days would be too thin to read. */
function activityBars(daily: AccountDailyUsage[], range: ActivityRange): { bars: Bar[]; isWeekly: boolean } {
  const byDate = new Map(daily.map((day) => [day.date, day.tokens]));
  const oldest = daily.reduce((first, day) => (day.date < first ? day.date : first), dayKey(0));
  const span = range !== "all" ? range
    : Math.max(30, Math.round((new Date(dayKey(0)).getTime() - new Date(oldest).getTime()) / 86_400_000) + 1);
  const days: Bar[] = Array.from({ length: span }, (_, index) => {
    const date = dayKey(span - index - 1);
    return { date, tokens: byDate.get(date) ?? null };
  });
  if (span <= 45) return { bars: days, isWeekly: false };
  const weeks: Bar[] = [];
  for (let end = days.length; end > 0; end -= WEEK) {
    const week = days.slice(Math.max(0, end - WEEK), end);
    const known = week.filter((day) => day.tokens !== null);
    weeks.unshift({ date: week[0].date, tokens: known.length ? known.reduce((sum, day) => sum + day.tokens!, 0) : null });
  }
  return { bars: weeks, isWeekly: true };
}

function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-sm text-gray-300">{label}</dt>
      <dd className="num mt-1 truncate text-[clamp(1.375rem,3.2vw,2.25rem)] font-bold leading-none" title={sub}>{value}</dd>
    </div>
  );
}

function TokenActivity({ daily }: { daily: AccountDailyUsage[] }) {
  const [range, setRange] = useState<ActivityRange>(30);
  const [picked, setPicked] = useState<number | null>(null);
  const { bars, isWeekly } = useMemo(() => activityBars(daily, range), [daily, range]);
  const maxTokens = Math.max(1, ...bars.map((bar) => bar.tokens ?? 0));
  const highest = bars.findIndex((bar) => bar.tokens === maxTokens);
  const read = Math.min(picked ?? highest, bars.length - 1);

  if (highest < 0) {
    return <p className="flex min-h-24 items-center text-sm text-gray-300">{t("Daily activity unavailable")}</p>;
  }

  const day = formatDateLabel(bars[read].date);
  const label = isWeekly ? t("Week of {0}", day) : day;
  const value = bars[read].tokens === null ? t("No report for this day") : formatTokens(bars[read].tokens);

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h3 className="text-sm text-gray-300">{isWeekly ? t("Tokens per week") : t("Tokens per day")}</h3>
          <p className="mt-0.5 text-lg"><span className="num font-bold">{value}</span> <span className="text-gray-200">{label}</span></p>
        </div>
        <div role="group" aria-label={t("Token activity range")} className="flex rounded-lg bg-black/35 p-1">
          {ACTIVITY_RANGE_OPTIONS.map((option) => (
            <button key={option.label} type="button" aria-pressed={range === option.value} title={activityRangeLabel(option.value)}
              onClick={() => { setRange(option.value); setPicked(null); }}
              className={`btn min-h-8 ${range === option.value ? "btn-white" : "btn-field"}`}>
              {t(option.label)}
            </button>
          ))}
        </div>
      </div>
      <div className="tide mt-3" onPointerLeave={() => setPicked(null)}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setPicked(Math.max(0, Math.min(bars.length - 1, Math.floor((event.clientX - box.left) / box.width * bars.length))));
        }}>
        {bars.map((bar, index) => (
          <span key={bar.date} className="tide-slot" data-read={index === read ? "" : undefined}>
            {bar.tokens === null
              ? <span className="tide-gap" />
              : <span className="tide-bar" style={{ height: bar.tokens === 0 ? "2px" : `${Math.max(2, bar.tokens / maxTokens * 100)}%` }} />}
          </span>
        ))}
        <input type="range" className="tide-read" min={0} max={bars.length - 1} value={read}
          aria-label={isWeekly ? t("Tokens per week") : t("Tokens per day")} aria-valuetext={`${label}, ${value}`}
          onChange={(event) => setPicked(Number(event.target.value))} />
      </div>
      <div className="mt-1.5 flex justify-between text-sm text-gray-300">
        <span>{formatDateLabel(bars[0].date)}</span>
        <span>{formatDateLabel(bars[bars.length - 1].date)}</span>
      </div>
    </div>
  );
}

function DetailPanel({
  activity,
  thirtyDayTokens,
  summary,
  topInvocations,
}: {
  activity: AccountUsageStatsInfo["activity"];
  thirtyDayTokens: number | null;
  summary: AccountUsageStatsInfo["summary"];
  topInvocations: AccountTopInvocation[];
}) {
  const hasActivity =
    activity.fast_mode_percent !== null ||
    activity.reasoning_effort !== null ||
    activity.skills_explored !== null ||
    activity.total_threads !== null;
  const [open, setOpen] = useState(false);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="border-t border-white/15"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-sm font-semibold">
        {t("More usage details")}
        <span className="flex h-6 w-6 items-center justify-center text-gray-300">
          <svg
            className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      </summary>
      <div className="grid gap-x-10 gap-y-4 pb-2 sm:grid-cols-2">
        <dl className="grid grid-cols-3 gap-4 sm:col-span-2">
          <StatTile label={t("Last 30 days")} value={formatTokens(thirtyDayTokens)} sub={t("reported")} />
          <StatTile label={t("Longest task")} value={formatDuration(summary.longest_task_seconds)} />
          <StatTile label={t("Longest streak")} value={`${formatNumber(summary.longest_streak_days)} ${t("days")}`} />
        </dl>

        {hasActivity && (
          <div className="space-y-1.5">
            <div className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">
              {t("Activity insights")}
            </div>
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-gray-300">{t("Fast mode")}</span>
              <span className="text-gray-800 dark:text-gray-100">{formatPercent(activity.fast_mode_percent)}</span>
            </div>
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-gray-300">{t("Reasoning")}</span>
              <span className="text-gray-800 dark:text-gray-100">
                {activity.reasoning_effort ?? "--"}
                {activity.reasoning_effort_percent !== null && ` · ${formatPercent(activity.reasoning_effort_percent)}`}
              </span>
            </div>
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-gray-300">{t("Skills explored")}</span>
              <span className="text-gray-800 dark:text-gray-100">{formatNumber(activity.skills_explored)}</span>
            </div>
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-gray-300">{t("Total threads")}</span>
              <span className="text-gray-800 dark:text-gray-100">{formatNumber(activity.total_threads)}</span>
            </div>
          </div>
        )}

        {topInvocations.length > 0 && (
          <div className="space-y-1.5">
            <div className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">
              {t("Most used plugins")}
            </div>
            {topInvocations.slice(0, 5).map((invocation) => (
              <InvocationRow
                key={`${invocation.kind}-${invocation.display_name}-${invocation.usage_count}`}
                invocation={invocation}
              />
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

function InvocationRow({ invocation }: { invocation: AccountTopInvocation }) {
  const prefix = invocation.kind === "plugin" ? "@" : "$";
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="min-w-0 truncate text-gray-700 dark:text-gray-200">
        {prefix}{invocation.display_name}
      </span>
      <span className="shrink-0 text-gray-300">
        {formatNumber(invocation.usage_count)} {t("runs")}
      </span>
    </div>
  );
}

export function AccountUsageStats({
  accountId,
  enabled,
  open,
  usage,
  usageLoading = false,
}: AccountUsageStatsProps) {
  const [stats, setStats] = useState<AccountUsageStatsInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);
  const backgroundInFlight = useRef(false);
  const lastObservedUsage = useRef<UsageInfo | undefined>(usage);

  const loadStats = useCallback(async (background = false) => {
    if (background && backgroundInFlight.current) return;
    const requestId = ++requestSeq.current;

    if (!enabled) {
      if (background) return;
      const next = emptyStats(accountId, t("Usage stats are available for ChatGPT accounts only."));
      setStats(next);
      setLoading(false);
      return;
    }

    if (background) {
      backgroundInFlight.current = true;
    } else {
      setLoading(true);
    }
    try {
      const next = await invokeBackend<AccountUsageStatsInfo>("get_account_usage_stats", {
        accountId,
      });
      if (requestId !== requestSeq.current) return;
      if (background && (!next.available || next.error)) return;
      setStats(next);
    } catch (err) {
      if (background || requestId !== requestSeq.current) return;
      const next = emptyStats(accountId, err instanceof Error ? err.message : String(err));
      setStats(next);
    } finally {
      if (background) {
        backgroundInFlight.current = false;
      } else if (requestId === requestSeq.current) {
        setLoading(false);
      }
    }
  }, [accountId, enabled]);

  useEffect(() => {
    requestSeq.current += 1;
    // Also a card that opens with a known usage, after another tab, loads its stats
    lastObservedUsage.current = undefined;
    backgroundInFlight.current = false;
    setStats(null);
    setLoading(false);
  }, [accountId]);

  useEffect(() => {
    if (!enabled || !open || usageLoading || !usage || usage.error) return;
    if (usage === lastObservedUsage.current) return;
    lastObservedUsage.current = usage;
    void loadStats(true);
  }, [enabled, loadStats, open, usage, usageLoading]);

  const currentStats = stats?.account_id === accountId ? stats : null;
  const generatedAt = currentStats ? formatGeneratedAt(currentStats.generated_at) : "";
  const hasToday = !!currentStats?.daily.some((day) => day.date === dayKey(0));
  const todayTokens = currentStats && hasToday ? sumDays(currentStats.daily, 1) : null;
  const sevenDayTokens = currentStats ? sumDays(currentStats.daily, 7) : null;
  const thirtyDayTokens = currentStats ? sumDays(currentStats.daily, 30) : null;

  if (!open) return null;

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="truncate text-xs text-gray-300">
            {currentStats?.stats_as_of ? `${t("Stats as of")} ${currentStats.stats_as_of}` : currentStats?.source ?? t("ChatGPT backend")}
            {generatedAt && ` · ${t("updated")} ${generatedAt}`}
          </p>
          <button
            onClick={() => void loadStats()}
            disabled={loading || !enabled}
            className="btn btn-icon btn-quiet"
            title={t("Refresh usage stats")}
          >
            <Icon name="refresh" className={`size-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {loading && !currentStats ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[0, 1, 2, 3, 4].map((item) => (
              <div key={item} className="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
            ))}
          </div>
        ) : currentStats?.available ? (
          <div className="flex flex-1 flex-col gap-5">
            <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5">
              <StatTile label={t("Lifetime")} value={formatTokens(currentStats.summary.lifetime_tokens)} sub="tokens" />
              <StatTile label={t("Today")} value={hasToday ? formatTokens(todayTokens) : t("No report yet")} sub={t("reported")} />
              <StatTile label={t("Last 7 days")} value={formatTokens(sevenDayTokens)} sub={t("reported")} />
              <StatTile label={t("Current streak")} value={`${formatNumber(currentStats.summary.current_streak_days)} ${t("days")}`} />
              <StatTile label={t("All-time peak")} value={formatTokens(currentStats.summary.peak_daily_tokens)} sub="tokens" />
            </dl>

            <TokenActivity daily={currentStats.daily} />

            <DetailPanel
              activity={currentStats.activity}
              thirtyDayTokens={thirtyDayTokens}
              summary={currentStats.summary}
              topInvocations={currentStats.top_invocations}
            />
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-gray-200 px-3 py-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
            {currentStats?.error ?? t("Usage stats unavailable.")}
          </div>
        )}
      </div>
    </div>
  );
}
