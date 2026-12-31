import { resetCountdown } from "../lib/usageTime";
import { clockOptions } from "../lib/clockFormat";
import { useRollingNumber } from "../hooks/useRollingNumber";
import { t } from "../i18n";
import type { UsageInfo } from "../types";
import { limitWindows, remaining, tightestWindow, toneOf, type LimitWindow } from "../lib/usageTone";
import { formatProviderUsageError, formatUsageError } from "../lib/usageError";

interface UsageBarProps {
  usage?: UsageInfo;
  loading?: boolean;
  /** The account is of another provider than Codex. */
  isProvider?: boolean;
  /** On the color field of the active account, with the tightest limit in large type. */
  onField?: boolean;
  onRetry?: () => void;
}

export function formatExactResetTime(resetAt: number | null | undefined): string {
  if (!resetAt) return "";

  const date = new Date(resetAt * 1000);
  const isToday = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(undefined, {
    ...(isToday ? {} : { month: "short", day: "numeric" }),
    ...clockOptions(),
  }).format(date);
}

/** The time for today, and only the day for later: a forecast is no more exact than that. */
export function formatDay(at: number): string {
  const date = new Date(at * 1000);
  if (date.toDateString() === new Date().toDateString()) return formatExactResetTime(at);
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(date);
}

function formatWindowDuration(minutes: number | null | undefined): string {
  if (!minutes) return "";
  if (minutes < 60) return t("{0}m", minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("{0}h", hours);
  return t("{0}d", Math.floor(hours / 24));
}

const BAR = { ok: "lit lit-ok", low: "lit lit-low", out: "lit lit-out", none: "bg-gray-400" };
const VALUE = {
  ok: "",
  low: "text-[#7429b8] dark:text-[#dfa8ff]",
  out: "text-[#a3175f] dark:text-[#ff94cb]",
  none: "",
};

export function windowLabel(limit: LimitWindow): string {
  if (limit.name) return t(limit.name);
  if (limit.minutes === 300 || (!limit.minutes && limit.id === "primary")) return t("5-hour");
  if (limit.minutes === 10080 || !limit.minutes) return t("Weekly");
  return t("{0} limit", formatWindowDuration(limit.minutes));
}

export function Reset({ limit, isShort = false }: { limit: LimitWindow; isShort?: boolean }) {
  const reset = resetCountdown(limit.resetsAt);
  const exact = formatExactResetTime(limit.resetsAt);
  if (!reset) return null;
  // Days away, the date says more than the hours left
  // and in a narrow column the time says more than both
  if (exact && (isShort || limit.resetsAt! * 1000 - Date.now() > 86_400_000)) {
    const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(limit.resetsAt! * 1000));
    const isToday = new Date(limit.resetsAt! * 1000).toDateString() === new Date().toDateString();
    return (
      <span title={`${reset} (${exact})`} className="whitespace-nowrap">
        <span className="reset-full">{t("Resets {0}", exact)}</span>
        <span className="reset-day">{t("Resets {0}", isToday ? exact : day)}</span>
      </span>
    );
  }
  return <><span className="whitespace-nowrap">{reset}</span>{exact && <> <span className="whitespace-nowrap max-[719px]:hidden">({exact})</span></>}</>;
}

export function Track({ limit, onField }: { limit: LimitWindow; onField: boolean }) {
  const left = remaining(limit.used);
  return (
    <div
      role="meter" aria-label={windowLabel(limit)} aria-valuenow={Math.round(left)} aria-valuemin={0} aria-valuemax={100}
      className={`track mt-1.5 rounded-full ${onField ? "h-3 bg-white/25" : "h-2 bg-white/15"}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ease-out ${BAR[toneOf(left)]}`}
        style={{ width: `${left}%`, minWidth: left < 0.5 ? 0 : undefined }}
      />
    </div>
  );
}

function Meter({ limit }: { limit: LimitWindow }) {
  const left = remaining(limit.used);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-1.5">
        <span className={`shrink-0 ${VALUE[toneOf(left)]}`}>
          <span className="num text-2xl font-extrabold leading-none">{left.toFixed(0)}%</span> <span className="row-left text-sm">{t("left")}</span>
        </span>
        <span className="ml-auto truncate text-sm text-gray-600 dark:text-gray-300">{windowLabel(limit)}</span>
      </div>
      <Track limit={limit} onField={false} />
      <p className="row-extra mt-1.5 text-xs text-gray-300"><Reset limit={limit} isShort /></p>
    </div>
  );
}

export function BigNumber({ value }: { value: number }) {
  // It counts together with the ring, once the light of the new account has landed (FLIGHT_MS in Scene.tsx)
  const shown = useRollingNumber(value, 340);
  return (
    <p className="hero-num num font-extrabold" data-full={value >= 99.5 ? "" : undefined}>
      <span className="sr-only">{value.toFixed(0)}%</span>
      <span aria-hidden="true">{shown.toFixed(0)}<span className="text-[0.55em]">%</span></span>
    </p>
  );
}

export function UsageBar({
  usage,
  loading,
  isProvider = false,
  onField = false,
  onRetry,
}: UsageBarProps) {
  const quiet = onField ? "text-white/85" : "text-gray-500 dark:text-gray-400";

  if (!usage) {
    return (
      onField ? <div className="hero-center"><p role="status" className={`text-sm font-medium ${loading === false ? "" : "animate-pulse"}`}>{t("Fetching usage...")}</p></div> :
      <div role="status" aria-label={t("Fetching usage...")} className={`grid gap-6 sm:grid-cols-2 ${loading === false ? "" : "animate-pulse"}`}>
        {[0, 1].map((item) => (
          <div key={item} className="space-y-2">
            <div className={`h-6 w-24 rounded ${onField ? "bg-white/20" : "bg-gray-200 dark:bg-gray-800"}`} />
            <div className={`h-3 rounded ${onField ? "bg-white/20" : "bg-gray-200 dark:bg-gray-800"}`} />
          </div>
        ))}
      </div>
    );
  }

  if (usage.error) {
    const { title, message } = isProvider
      ? formatProviderUsageError(usage.error)
      : formatUsageError(usage.error);
    return (
      <div className={onField ? "" : `text-sm ${quiet}`} role="status">
        <p className={onField ? "verdict mb-1.5 text-white" : "font-semibold text-gray-900 dark:text-gray-100"}>{t(title)}</p>
        <p className="text-pretty">{message === usage.error ? message : t(message)}</p>
        {onRetry && (
          <button onClick={onRetry} disabled={loading} className={`btn mt-2 ${onField ? "btn-white" : "btn-line"}`}>{t("Try again")}</button>
        )}
      </div>
    );
  }

  const windows = limitWindows(usage);
  if (windows.length === 0) return <p className={`text-sm ${quiet}`}>{t("No rate limit data")}</p>;

  const credits = usage.credits_balance && (
    <p className={`text-xs ${quiet}`}>{t("Credits:")} {usage.credits_balance}</p>
  );
  if (!onField) {
    return (
      <div className="grid grid-cols-2 gap-x-5 gap-y-4">
        {windows.map((limit) => <Meter key={limit.id} limit={limit} />)}
        {credits}
      </div>
    );
  }

  // The big number sits in the ring, the limits stand on both sides of it
  const tightest = tightestWindow(usage)!;
  const side = (items: LimitWindow[], className: string) => (
    <div className={`hero-side hero-meters space-y-4 ${className}`}>
      {items.map((limit) => (
        <div key={limit.id}>
          <p className="truncate font-semibold">{windowLabel(limit)}</p>
          <p className="whitespace-nowrap"><span className="num text-3xl font-bold leading-none">{remaining(limit.used).toFixed(0)}%</span> {t("left")}</p>
          <Track limit={limit} onField />
          <p className="mt-1.5 text-xs text-white/90"><Reset limit={limit} /></p>
        </div>
      ))}
    </div>
  );
  return (
    <>
      {side(windows.filter((_, index) => index % 2 === 0), "left-4 sm:left-6")}
      <div className="hero-center">
        <BigNumber value={remaining(tightest.used)} />
        <p className="mt-3 text-sm font-medium">
          {tightest.minutes === 300 ? t("left right now")
            : tightest.minutes === 10080 ? t("left for this week")
            : t("left on the {0}", windowLabel(tightest))}
        </p>
        {credits}
      </div>
      {side(windows.filter((_, index) => index % 2 === 1), "right-4 sm:right-6")}
    </>
  );
}
