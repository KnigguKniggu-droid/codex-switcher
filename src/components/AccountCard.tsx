import type { UsageInfo } from "../types";
import { useCallback, useState, useRef, useEffect, useLayoutEffect } from "react";
import { t } from "../i18n";
import type { AccountResetCredits, AccountWithUsage } from "../types";
import { invokeBackend } from "../lib/platform";
import { AccountUsageStats } from "./AccountUsageStats";
import { ResetCreditsMenu, type AutomaticReset } from "./ResetCreditsMenu";
import { getResetCreditsDisplayCount, queueResetCreditsCheck } from "../lib/resetCredits";
import { needsRelogin } from "../lib/usageError";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { MaskIcon } from "./MaskIcon";
import { formatDay, formatExactResetTime, UsageBar, windowLabel } from "./UsageBar";
import { secondLine, shortName } from "../lib/accountName";
import { Ring } from "./Ring";
import { paceOf } from "../lib/pace";
import { limitWindows, remaining, tightestWindow, usageTone } from "../lib/usageTone";

const RESET_CREDITS_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const USAGE_STATS_OPEN_STORAGE_KEY_PREFIX = "usage-stats-open:";

type CodexOnly = "auth_mode" | "subscription_expires_at";

interface AccountCardProps {
  /** Accounts of other providers than Codex have no auth mode. */
  account: Omit<AccountWithUsage, CodexOnly> & Partial<Pick<AccountWithUsage, CodexOnly>>;
  /** Shown as the active account, though a switch may still have something to do. */
  isCurrent?: boolean;
  /** Has the most usage left of the accounts to switch to. */
  isBest?: boolean;
  /** Shown on the active account: another one with more left. */
  suggestion?: { id: string; name: string; masked: boolean; usage?: UsageInfo; isSwitching: boolean; onSwitch: () => void };
  /** With no account left to switch to: the one that has room again first. */
  wait?: { name: string; masked: boolean; at: number };
  /** There is no other account to compare with */
  isOnly?: boolean;
  appName?: string;
  /** Second line under the name. */
  details?: string | null;
  switchLabel?: string;
  needsSignIn?: boolean;
  onSwitch: () => void;
  onRelogin?: () => void;
  /** Opens the app to sign in there. */
  onOpenApp?: () => void;
  onWarmup: () => Promise<void>;
  /** Removal waits for a second click. */
  isDeleteAsked?: boolean;
  onDelete: () => void;
  onRefresh: () => Promise<unknown>;
  onRename: (newName: string) => Promise<void>;
  switching?: boolean;
  switchDisabled?: boolean;
  /** The switch has to close the app first. */
  appRunning?: boolean;
  warmingUp?: boolean;
  masked?: boolean;
  onToggleMask?: () => void;
  automaticReset?: AutomaticReset;
  autoWarmupSaving?: boolean;
  autoWarmupEnabled?: boolean;
  autoWarmupManagedByAll?: boolean;
  autoWarmupLabel?: string;
  onToggleAutoWarmup?: () => void;
}

function formatLastRefresh(date: Date | null): string {
  if (!date) return t("Never");
  const now = new Date();
  const diff = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diff < 5) return t("Just now");
  if (diff < 60) return `${diff}${t("s ago")}`;
  if (diff < 3600) return `${Math.floor(diff / 60)}${t("m ago")}`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}${t("h ago")}`;
  return date.toLocaleDateString();
}

function planEnd(timestamp: string | null | undefined): string {
  if (!timestamp) return t("Expiry unavailable");
  const date = new Date(timestamp);
  const isPast = date.getTime() <= Date.now();
  const isNear = Math.abs(date.getTime() - Date.now()) < 90 * 86_400_000;
  const formatted = new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", ...(isNear ? {} : { year: "numeric" }),
  }).format(date);
  return isPast ? t("Plan ended {0}", formatted) : t("Plan ends {0}", formatted);
}

function BlurredText({ children, blur }: { children: React.ReactNode; blur: boolean }) {
  return (
    <span
      className={`block min-w-0 transition-[filter] duration-200 select-none ${blur ? "blur-sm" : ""}`}
      style={blur ? { userSelect: "none" } : undefined}
    >
      {children}
    </span>
  );
}

export function AccountCard({
  account,
  isCurrent = account.is_active,
  isBest = false,
  suggestion,
  wait,
  isOnly = false,
  appName = "Codex",
  details,
  switchLabel = t("Switch"),
  needsSignIn = false,
  onSwitch,
  onRelogin,
  onOpenApp,
  onWarmup,
  onDelete,
  isDeleteAsked = false,
  onRefresh,
  onRename,
  switching,
  switchDisabled,
  appRunning = false,
  warmingUp,
  masked = false,
  onToggleMask,
  automaticReset,
  autoWarmupSaving = false,
  autoWarmupEnabled = false,
  autoWarmupManagedByAll = false,
  autoWarmupLabel,
  onToggleAutoWarmup,
}: AccountCardProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(
    account.usage && !account.usage.error ? new Date() : null
  );
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(account.name);
  const [codexResetCredits, setResetCredits] = useState<AccountResetCredits | null>(null);
  const [resetCreditsError, setResetCreditsError] = useState(false);
  const [resetCreditsFailures, setResetCreditsFailures] = useState(0);
  const [resetCreditsLoading, setResetCreditsLoading] = useState(false);
  const [statsOpen, setStatsOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      const stored = window.localStorage.getItem(
        `${USAGE_STATS_OPEN_STORAGE_KEY_PREFIX}${account.id}`
      );
      if (stored !== null) return stored === "1";
    } catch {
      // Fall back to default.
    }
    // A tall window has the room; a short one is for switching
    return account.is_active && window.innerHeight >= 1000;
  });
  const [resetsOpen, setResetsOpen] = useState(false);
  const statsRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resetRequestSeq = useRef(0);

  const toggleStatsOpen = () => {
    // The panel is below the accounts, so go there
    if (!statsOpen) requestAnimationFrame(() => statsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    setStatsOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          `${USAGE_STATS_OPEN_STORAGE_KEY_PREFIX}${account.id}`,
          next ? "1" : "0"
        );
      } catch {
        // Ignore storage errors; stats still toggle for the current session.
      }
      return next;
    });
  };

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (account.usage && !account.usage.error) {
      setLastRefresh(new Date());
    }
  }, [account.usage]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
      void loadResetCredits();
    } finally {
      setIsRefreshing(false);
    }
  };

  // The big card shows whichever account is active, so a switch ends a rename that was meant for the other one
  const renamingId = useRef(account.id);
  useEffect(() => {
    if (renamingId.current === account.id) return;
    renamingId.current = account.id;
    setIsEditing(false);
  }, [account.id]);

  const handleRename = async () => {
    if (renamingId.current !== account.id) return;
    const trimmed = editName.trim();
    if (trimmed && trimmed !== account.name) {
      try {
        await onRename(trimmed);
      } catch {
        setEditName(account.name);
      }
    } else {
      setEditName(account.name);
    }
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleRename();
    } else if (e.key === "Escape") {
      setEditName(account.name);
      setIsEditing(false);
    }
  };

  const planDisplay = account.plan_type
    ? account.plan_type.charAt(0).toUpperCase() + account.plan_type.slice(1)
    : account.auth_mode === "api_key"
      ? "API Key"
      : t("Unknown");

  const showSubscriptionStatus =
    account.auth_mode === "chat_g_p_t" && account.plan_type?.toLowerCase() !== "free";
  // A plan date matters only when it is close
  const planEndsSoon = !!account.subscription_expires_at &&
    new Date(account.subscription_expires_at).getTime() - Date.now() <= 7 * 24 * 60 * 60 * 1000;
  const resetCredits = codexResetCredits ?? account.usage?.reset_credits ?? null;
  const warmupStatus = autoWarmupLabel ?? (autoWarmupEnabled ? t("on") : t("off"));
  const showResetMenu = getResetCreditsDisplayCount(resetCredits) > 0 || !!automaticReset;
  const resetMenu = showResetMenu && (
    <ResetCreditsMenu
      accountName={masked ? null : account.name}
      automatic={automaticReset}
      resetCredits={resetCredits}
      unverified={resetCreditsError}
      onField={isCurrent}
      isOpen={resetsOpen}
      setIsOpen={setResetsOpen}
    />
  );
  const lastReset = automaticReset?.last;
  const previousReset = useRef(lastReset?.at);
  useEffect(() => {
    if (lastReset?.outcome !== "reset" || previousReset.current === lastReset.at) return;
    previousReset.current = lastReset.at;
    void onRefresh().catch(() => {});
  }, [lastReset?.at, lastReset?.outcome, onRefresh]);

  const loadResetCredits = useCallback(async () => {
    const requestId = ++resetRequestSeq.current;

    if (account.auth_mode !== "chat_g_p_t") {
      setResetCredits(null);
      setResetCreditsError(false);
      return;
    }

    setResetCreditsLoading(true);
    try {
      const credits = await queueResetCreditsCheck(() =>
        invokeBackend<AccountResetCredits>("get_account_reset_credits", {
          accountId: account.id,
        })
      );
      if (requestId !== resetRequestSeq.current) return;
      setResetCredits(credits);
      setResetCreditsError(false);
      setResetCreditsFailures(0);
    } catch (error) {
      if (requestId !== resetRequestSeq.current) return;
      console.warn("Could not check reset credits:", error);
      // Preserve the last confirmed count rather than implying zero resets.
      setResetCreditsError(true);
      setResetCreditsFailures((failures) => Math.min(failures + 1, 4));
    } finally {
      if (requestId === resetRequestSeq.current) setResetCreditsLoading(false);
    }
  }, [account.auth_mode, account.id]);

  useEffect(() => {
    setResetCredits(null);
    setResetCreditsError(false);
    setResetCreditsFailures(0);

    void loadResetCredits();
    const timer = window.setInterval(() => {
      void loadResetCredits();
    }, RESET_CREDITS_REFRESH_INTERVAL_MS);

    return () => {
      resetRequestSeq.current += 1;
      window.clearInterval(timer);
    };
  }, [loadResetCredits, lastReset?.at, lastReset?.outcome]);

  useEffect(() => {
    if (!resetCreditsError || resetCreditsFailures < 1 || resetCreditsFailures > 3) return;
    // Bound transient retries (5m, 15m, 30m); the ordinary 6h poll still runs.
    const delays = [5, 15, 30] as const;
    const timer = window.setTimeout(
      () => void loadResetCredits(),
      (delays[resetCreditsFailures - 1] ?? 30) * 60 * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [loadResetCredits, resetCreditsError, resetCreditsFailures]);

  // On a switch the number leaves, and comes back once the light has landed (FLIGHT_MS in Scene.tsx),
  // so the new name never stands beside the old number.
  const center = useRef<HTMLDivElement>(null);
  const shownId = useRef(account.id);
  useLayoutEffect(() => {
    if (shownId.current === account.id) return;
    shownId.current = account.id;
    if (!isCurrent || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const part of center.current?.querySelectorAll(".hero-center, .say-now") ?? []) {
      part.animate([{ opacity: 0 }, { opacity: 0, offset: 0.62 }, { opacity: 1 }], { duration: 560 });
    }
  }, [account.id, isCurrent]);

  const isRejected = account.auth_mode === "chat_g_p_t" && !!onRelogin && needsRelogin(account.usage?.error);
  const quiet = isCurrent ? "text-white/90" : "text-gray-300";
  const subtitle = secondLine(account.name, account.email);
  const startRename = () => {
    if (masked) return;
    setEditName(account.name);
    setIsEditing(true);
  };

  const identity = (
    <div className="min-w-0">
      {isEditing ? (
        <input
          ref={inputRef}
          type="text"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={handleRename}
          onKeyDown={handleKeyDown}
          aria-label={t("Account Name (optional)")}
          className={`w-full min-w-0 rounded-md bg-white px-2 font-semibold text-gray-900 ${isCurrent ? "max-w-sm text-xl" : "text-base dark:bg-gray-800 dark:text-gray-100"}`}
        />
      ) : (
        <div className="flex min-w-0 items-baseline gap-2">
        <h3
          className={`min-w-0 cursor-pointer font-semibold ${isCurrent ? "hero-name" : "text-lg leading-6"}`}
          onClick={startRename}
          title={masked ? undefined : `${account.name} — ${t("click to rename")}`}
        >
          <BlurredText blur={masked}><span className="block truncate">{shortName(account.name)}</span></BlurredText>
        </h3>
        </div>
      )}
      <p className={`flex min-w-0 gap-1.5 text-sm ${quiet}`}>
        <span className="shrink-0">{planDisplay}</span>
        {subtitle && <BlurredText blur={masked}><span className="block truncate">{subtitle}</span></BlurredText>}
        {isBest && subtitle && <span className="sr-only">{t("Most left")}</span>}
      </p>
      {needsSignIn && <p className={`mt-1 text-xs ${quiet}`}>{t("Sign in to this account once in {0}, then it can be switched to", appName)}</p>}
      <div className={`row-extra mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs empty:hidden ${quiet}`}>
        {isBest && !subtitle && <span className="font-semibold text-gray-900 dark:text-white">{t("Most left")}</span>}
        {showSubscriptionStatus && planEndsSoon && (
          <span className={isCurrent ? "font-semibold text-white" : "font-medium text-gray-900 dark:text-gray-100"}>{planEnd(account.subscription_expires_at)}</span>
        )}
        {resetMenu}
      </div>
      {details && <p className={`mt-0.5 text-xs ${quiet}`}>{details}</p>}
      {resetCreditsError && (
        <button
          type="button"
          onClick={() => void loadResetCredits()}
          disabled={resetCreditsLoading}
          title={t("Reset credits could not be checked. Your reset count may be out of date.")}
          className={`mt-1 text-xs underline underline-offset-2 disabled:opacity-50 ${isCurrent ? "text-white" : "text-amber-700 dark:text-amber-300"}`}
        >
          {resetCreditsLoading ? t("Checking resets…") : t("Resets not verified · Retry")}
        </button>
      )}
    </div>
  );

  const signInButton = (
    <button onClick={onRelogin} disabled={switching || switchDisabled} className="btn btn-line">
      {t("Sign in again")}
    </button>
  );

  const usage = isRejected ? (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span role="status" className="min-w-0 flex-[1_1_12rem]">{t("Your session in Switcher expired. Other apps may still be signed in.")}</span>
    </div>
  ) : (
    <UsageBar
      usage={account.usage}
      loading={isRefreshing || account.usageLoading}
      isProvider={!account.auth_mode}
      onRetry={() => void handleRefresh()}
      onField={isCurrent}
    />
  );

  const switchButton = account.is_active ? null : needsSignIn && onOpenApp ? (
    <button onClick={onOpenApp} disabled={switchDisabled} className={`btn ${isCurrent ? "btn-white" : "btn-line"}`}>
      {t("Open {0}", appName)}
    </button>
  ) : (
    <button
      onClick={onSwitch}
      data-go={account.id}
      disabled={switching || switchDisabled || needsSignIn}
      className={`btn min-w-24 ${isCurrent ? "btn-white" : isBest && !needsSignIn ? "btn-solid" : "btn-line"}`}
      title={
        needsSignIn
          ? t("Sign in to this account once in {0}, then it can be switched to", appName)
          : appRunning
            ? `${t("Close running")} ${appName} ${t("processes and switch account")}`
            : undefined
      }
    >
      {switching ? t("Switching...") : needsSignIn ? t("Sign-in needed") : switchLabel}
    </button>
  );

  const warmTitle = warmingUp ? t("Sending warm-up request...") : t("Send minimal warm-up request");
  const autoTitle = autoWarmupManagedByAll
    ? t("Auto warm-up is enabled for all accounts")
    : autoWarmupEnabled
      ? t("Disable auto warm-up for this account")
      : t("Enable auto warm-up for this account");
  const statsLabel = statsOpen ? t("Hide usage statistics") : t("Show usage statistics");
  const updated = t("Last updated: {0}", formatLastRefresh(lastRefresh));

  const menu = (
    <Menu label={t("More actions")} className={isCurrent ? "btn-field" : "btn-quiet"}>
      <button className="menu-item" onClick={handleRefresh} disabled={isRefreshing}>
        <Icon name="refresh" />{t("Refresh usage")}
      </button>
      <button className="menu-item" onClick={() => void onWarmup()} disabled={warmingUp} title={warmTitle}>
        <Icon name="bolt" />{t("Warm up")}
      </button>
      {onToggleAutoWarmup && (
        <button className="menu-item" onClick={onToggleAutoWarmup} aria-pressed={autoWarmupEnabled}
          disabled={autoWarmupManagedByAll || autoWarmupSaving} title={autoTitle}>
          <Icon name="repeat" />{t("Auto warm-up")}<span className="ml-auto text-gray-500 dark:text-gray-300">{warmupStatus}</span>
        </button>
      )}
      {account.auth_mode && !isCurrent && (
        <button className="menu-item" onClick={toggleStatsOpen}>
          <Icon name="chart" />{statsLabel}
        </button>
      )}
      {showResetMenu && (
        <button className="menu-item" onClick={() => setResetsOpen(true)}>
          <Icon name="clock" />{t("Reset credits")}
        </button>
      )}
      {isRejected && !isCurrent && (
        <button className="menu-item" onClick={onSwitch} disabled={switching || switchDisabled}>
          <Icon name="check" />{t("Switch anyway")}
        </button>
      )}
      <hr className="my-1.5 border-gray-200 dark:border-gray-700" />
      <button className="menu-item" onClick={startRename} disabled={masked}>
        <Icon name="pencil" />{t("Rename")}
      </button>
      {onToggleMask && (
        <button className="menu-item" onClick={onToggleMask}>
          <MaskIcon masked={masked} />{masked ? t("Show info") : t("Hide info")}
        </button>
      )}
      <hr className="my-1.5 border-gray-200 dark:border-gray-700" />
      <button className="menu-item text-red-700 dark:text-red-300" data-keep-open onClick={onDelete}>
        <Icon name="trash" />{isDeleteAsked ? t("Click again to remove") : t("Remove account")}
      </button>
      <p className="px-2.5 pb-1 pt-1.5 text-xs text-gray-500 dark:text-gray-300">
        {updated}
        {showSubscriptionStatus && <span className="block">{planEnd(account.subscription_expires_at)}</span>}
      </p>
    </Menu>
  );

  const statsPanel = account.auth_mode && (
    <AccountUsageStats
      accountId={account.id}
      enabled={account.auth_mode === "chat_g_p_t"}
      open={statsOpen}
      usage={account.usage}
      usageLoading={account.usageLoading}
    />
  );

  if (isCurrent) {
    const tone = usageTone(account.usage);
    const isShort = tone === "low" || tone === "out" || isRejected;
    const tightest = tightestWindow(account.usage);
    const left = tightest && remaining(tightest.used);
    const hasFault = isRejected || !!account.usage?.error;
    const pace = tone === "ok" && !hasFault ? paceOf(account.usage) : null;
    const verdict = isRejected ? t("Signed out") : left === null ? null
      : left < 1 ? t("Used up") : tone === "out" ? t("Almost out") : tone === "low" ? t("Running low") : pace?.limit ? t("Enough for now") : t("Good to go");
    return (
      <>
        <div ref={center} className="hero">
          <div className="hero-side left-4 top-2 sm:left-6">{identity}</div>
          <div className="right-3 top-1.5 flex items-center gap-1 sm:right-5">
            {switchButton}
            {account.auth_mode && (
              <button onClick={toggleStatsOpen} aria-expanded={statsOpen} className="btn btn-field" title={statsLabel}>
                <Icon name="chart" />{t("Usage")}
              </button>
            )}
            {menu}
          </div>
          {hasFault ? <div className="hero-center"><p aria-hidden="true" className="hero-num num font-extrabold">?</p></div> : usage}
          <div className="hero-say flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="say-now min-w-0 flex-[1_1_12rem]">
              {verdict && <p className="verdict">{verdict}</p>}
              {isRejected && <p role="status" className="mt-1.5 max-w-xl text-pretty">{t("Your session in Switcher expired. Other apps may still be signed in.")}</p>}
              {hasFault && !isRejected && usage}
              {pace && (
                <p className="mt-1.5">
                  {pace.limit ? t("At this pace, {0} runs out {1}", windowLabel(pace.limit), formatDay(pace.at!)) : t("At this pace it lasts until it resets")}
                </p>
              )}
              {isShort && suggestion ? (
                <p className="mt-1.5 flex min-w-0 flex-wrap gap-x-1.5">
                  <span className="shrink-0">{t("Go to")}</span>
                  <BlurredText blur={suggestion.masked}><span className="block truncate font-semibold">{shortName(suggestion.name)}</span></BlurredText>
                  <span className="text-white/90">
                    {limitWindows(suggestion.usage).map((limit) => `${windowLabel(limit)} ${remaining(limit.used).toFixed(0)}%`).join(", ")}
                  </span>
                </p>
              ) : tone === "out" && wait && (
                <div className="mt-1.5">
                  <p>{t("Every other account is nearly out too")}</p>
                  <p className="flex min-w-0 gap-1.5 font-semibold">
                    <span className="shrink-0">{t("First one back:")}</span>
                    <BlurredText blur={wait.masked}><span className="block truncate">{shortName(wait.name)}</span></BlurredText>
                    <span className="shrink-0">{formatExactResetTime(wait.at)}</span>
                  </p>
                </div>
              ) || isShort && tightest?.resetsAt && (
                <p className="mt-1.5">{t(isOnly ? "Refills {0}" : "Refills {0}. No other account has more left.", formatExactResetTime(tightest.resetsAt))}</p>
              )}
            </div>
            {isRejected && (
              <button onClick={onRelogin} disabled={switching || switchDisabled}
                className={`btn min-h-12 px-6 text-base ${suggestion ? "btn-glass" : "btn-white"}`}>
                {t("Sign in again")}
              </button>
            )}
            {isShort && suggestion && (
              <button data-go={suggestion.id} onClick={suggestion.onSwitch} disabled={suggestion.isSwitching || switchDisabled} className="btn btn-white min-h-12 px-7 text-base">
                {suggestion.isSwitching ? t("Switching...") : t("Switch now")}
              </button>
            )}
          </div>
        </div>
        {statsOpen && statsPanel && (
          <div ref={statsRef} className="order-last flex flex-col px-3 pb-4 pt-2 sm:px-4 [@media(max-height:999px)]:min-h-[calc(100dvh-3rem)] scroll-mt-12">
            <div data-glass="usage" className="slab flex flex-1 flex-col px-5 pb-2 pt-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="flex min-w-0 items-baseline gap-2 text-3xl font-bold tracking-[-0.022em]">
                  {t("Usage")}
                  <BlurredText blur={masked}><span className="block truncate text-base font-normal text-gray-300">{shortName(account.name)}</span></BlurredText>
                </h2>
                <button className="btn btn-line" onClick={() => {
                  toggleStatsOpen();
                  window.scrollTo({ top: 0 });
                }}>{t("Close")}</button>
              </div>
              {statsPanel}
            </div>
          </div>
        )}
      </>
    );
  }

  const rowTightest = tightestWindow(account.usage);
  const rowLeft = rowTightest && remaining(rowTightest.used);

  return (
    <article data-glass={account.id} className="slab px-3 py-2.5 [@media(min-height:1000px)]:py-4">
      <div className="row-grid grid items-center">
        <div className="row-id flex min-w-0 items-center gap-3.5">
          <Ring left={rowLeft} className="row-ring" />
          {identity}
        </div>
        <div className="row-usage min-w-0">{usage}</div>
        <div className="row-go grid">{isRejected ? signInButton : switchButton}</div>
        <div className="row-more flex items-center gap-1">
          {account.auth_mode && (
            <button onClick={toggleStatsOpen} aria-expanded={statsOpen} aria-label={statsLabel} title={statsLabel} className="row-chart btn btn-icon btn-quiet">
              <Icon name="chart" />
            </button>
          )}
          {menu}
        </div>
      </div>
      {statsOpen && statsPanel && <div className="mt-4">{statsPanel}</div>}
    </article>
  );
}
