import { shownWindows, type ShownWindow } from "./lib/trayWindows";
import { formatClock } from "./lib/clockFormat";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "./i18n";
import type {
  AntigravityAuto,
  AntigravityQuota,
  AccountInfo,
  AccountUsageStats,
  DockDisplayMode,
  ExternalProvider,
  ProviderAccountInfo,
  ProviderTab,
  UsageInfo,
} from "./types";
import trayOk from "./assets/scene/tray-ok.webp";
import trayLow from "./assets/scene/tray-low.webp";
import trayOut from "./assets/scene/tray-out.webp";
import { Ring } from "./components/Ring";
import { Icon } from "./components/Icon";
import { shortName } from "./lib/accountName";
import { remaining as percentLeft, tightestWindow, toneOf, usageTone } from "./lib/usageTone";
import { PROVIDER_LABELS, PROVIDER_TABS, RUNNING_GUARD_PREFIX } from "./lib/providers";
import { allowQuotaReads, antigravityUsage, readsQuotaAlone } from "./lib/antigravity";
import { useClaudeAutoWarmup } from "./hooks/useClaudeAutoWarmup";
import { PROVIDER_ACCOUNTS_CHANGED_EVENT } from "./hooks/useProviderAccounts";
import { readCarryChats } from "./lib/claudeChats";
import { selectTrayTab } from "./lib/trayTitle";
import { invokeBackend, isTauriRuntime } from "./lib/platform";
import { switchNeedsLogin } from "./lib/switchRetry";
import { readProviderMaskedIds } from "./lib/providerMasks";
import { describeSides, findActive, isTerminalSwitch } from "./lib/providerSides";
import {
  applyTheme,
  syncThemeFromStorage,
  THEME_CHANGED_EVENT,
  type ThemeMode,
} from "./lib/theme";
import { useWarmupPolicy } from "./hooks/useWarmupPolicy";

const TRAY_REFRESH_EVENT = "tray-refresh";
const ACCOUNTS_CHANGED_EVENT = "accounts-changed";
const SWITCH_ACCOUNT_BLOCKED_EVENT = "switch-account-blocked";

const TRAY_IMAGE = { ok: trayOk, low: trayLow, out: trayOut, none: trayOk };

function formatError(err: unknown): string {
  if (!err) return t("Unknown error");
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return t("Unknown error");
  }
}

// "plus" -> "Plus". Returns null when there is no usable plan label.
// Color classes for a rate-limit window based on remaining %, matching the main app.
function formatExactResetTime(
  resetAt: number | null | undefined,
  isLongWindow: boolean,
): string | null {
  if (!resetAt) return null;

  const date = new Date(resetAt * 1000);
  const diff = resetAt - Math.floor(Date.now() / 1000);

  if (isLongWindow && diff > 86_400) {
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
  }

  return formatClock(date);
}

function formatTokens(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens)) return "--";
  const abs = Math.abs(tokens);
  if (abs >= 1_000_000_000) return `${(tokens / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return `${tokens}`;
}

function dayKey(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sumDailyTokens(stats: AccountUsageStats, days: number): number {
  const keys = new Set(Array.from({ length: days }, (_, index) => dayKey(index)));
  return stats.daily.reduce((total, day) => (keys.has(day.date) ? total + day.tokens : total), 0);
}

function retainUsageForAccounts<T extends { id: string }>(
  usageById: Record<string, UsageInfo>,
  accounts: T[]
): Record<string, UsageInfo> {
  return Object.fromEntries(
    accounts.flatMap((account) =>
      usageById[account.id] ? [[account.id, usageById[account.id]]] : []
    )
  );
}

function TrayMenu() {
  const [activeTab, setActiveTab] = useState<ProviderTab>("codex");
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [providerAccounts, setProviderAccounts] = useState<ProviderAccountInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [usageById, setUsageById] = useState<Record<string, UsageInfo>>({});
  const [providerUsageById, setProviderUsageById] = useState<Record<string, UsageInfo>>({});
  const [statsById, setStatsById] = useState<Record<string, AccountUsageStats>>({});
  const [refreshing, setRefreshing] = useState(false);
  const { state: warmup, reload: reloadWarmup, save: saveWarmup, saving: savingWarmup, error: warmupError } = useWarmupPolicy();
  const visibleError = error ?? (activeTab === "codex" ? warmupError : null);
  const [dockDisplayMode, setDockDisplayMode] = useState<DockDisplayMode | null>(null);

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const openingsRef = useRef(0);
  const tabPicksRef = useRef(0);
  const providerRequestRef = useRef(0);
  const [maskedIds, setMaskedIds] = useState(readProviderMaskedIds);
  const claudeAuto = useClaudeAutoWarmup(activeTab === "claude");
  const [antigravityQuota, setAntigravityQuota] = useState<AntigravityQuota | null>(null);
  /** Another account may be signed in since the last reading. */
  const [isAntigravityCurrent, setIsAntigravityCurrent] = useState(false);
  const antigravityLoadRef = useRef(0);
  const [antigravityAuto, setAntigravityAuto] = useState<AntigravityAuto | null>(null);

  const loadUsage = useCallback(async (list: AccountInfo[]) => {
    await Promise.all(
      list.map(async (account) => {
        try {
          const usage = await invokeBackend<UsageInfo>("get_usage", {
            accountId: account.id,
          });
          setUsageById((prev) => ({ ...prev, [account.id]: usage }));
        } catch (err) {
          setUsageById((prev) => ({
            ...prev,
            [account.id]: {
              account_id: account.id,
              plan_type: account.plan_type,
              primary_used_percent: null,
              primary_window_minutes: null,
              primary_resets_at: null,
              secondary_used_percent: null,
              secondary_window_minutes: null,
              secondary_resets_at: null,
              has_credits: null,
              unlimited_credits: null,
              credits_balance: null,
              error: formatError(err),
            },
          }));
        }
      })
    );
  }, []);

  const loadProviderUsage = useCallback(
    async (provider: ExternalProvider, list: ProviderAccountInfo[]) => {
      await Promise.all(
        list.map(async (account) => {
          try {
            const usage = await invokeBackend<UsageInfo>("provider_get_usage", {
              provider,
              accountId: account.id,
            });
            setProviderUsageById((prev) => ({ ...prev, [account.id]: usage }));
            if (usage.plan_type) {
              setProviderAccounts((prev) =>
                prev.map((a) =>
                  a.id === account.id ? { ...a, plan_type: usage.plan_type } : a
                )
              );
            }
          } catch (err) {
            setProviderUsageById((prev) => ({
              ...prev,
              [account.id]: {
                account_id: account.id,
                plan_type: account.plan_type,
                primary_used_percent: null,
                primary_window_minutes: null,
                primary_resets_at: null,
                secondary_used_percent: null,
                secondary_window_minutes: null,
                secondary_resets_at: null,
                has_credits: null,
                unlimited_credits: null,
                credits_balance: null,
                error: formatError(err),
              },
            }));
          }
        })
      );
    },
    []
  );

  const loadActiveStats = useCallback(async (list: AccountInfo[]) => {
    const active = list.find((account) => account.is_active);
    if (!active) return;

    try {
      const stats = await invokeBackend<AccountUsageStats>("get_account_usage_stats", {
        accountId: active.id,
      });
      setStatsById((prev) => ({ ...prev, [active.id]: stats }));
    } catch (err) {
      setStatsById((prev) => ({
        ...prev,
        [active.id]: {
          account_id: active.id,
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
          error: formatError(err),
        },
      }));
    }
  }, []);

  const loadDockDisplayMode = useCallback(async () => {
    try {
      const mode = await invokeBackend<DockDisplayMode | null>("get_dock_display_mode");
      setDockDisplayMode(mode);
    } catch {
      setDockDisplayMode(null);
    }
  }, []);

  const loadCodex = useCallback(async () => {
    try {
      void loadDockDisplayMode();
      const list = await invokeBackend<AccountInfo[]>("list_accounts");
      setAccounts(list);
      setUsageById((prev) => retainUsageForAccounts(prev, list));
      setError(null);
      void loadUsage(list);
      void loadActiveStats(list);
    } catch (err) {
      setError(formatError(err));
    } finally {
      if (activeTabRef.current === "codex") setLoading(false);
    }
  }, [loadActiveStats, loadDockDisplayMode, loadUsage]);

  /** Returns null when the tab changed or a newer list was asked for meanwhile. */
  const fetchProviderAccounts = useCallback(async (provider: ExternalProvider) => {
    const request = ++providerRequestRef.current;
    const isCurrent = () =>
      request === providerRequestRef.current && activeTabRef.current === provider;
    try {
      const list = await invokeBackend<ProviderAccountInfo[]>("provider_list_accounts", {
        provider,
      });
      if (!isCurrent()) return null;
      setMaskedIds(readProviderMaskedIds());
      setProviderAccounts(list);
      setProviderUsageById((prev) => retainUsageForAccounts(prev, list));
      setError(null);
      return list;
    } catch (err) {
      if (isCurrent()) setError(formatError(err));
      return null;
    }
  }, []);

  const loadProvider = useCallback(
    async (provider: ExternalProvider) => {
      // A switch can end after another tab was opened
      if (activeTabRef.current !== provider) return;
      setLoading(true);
      const list = await fetchProviderAccounts(provider);
      if (list) void loadProviderUsage(provider, list);
      if (activeTabRef.current === provider) setLoading(false);
    },
    [fetchProviderAccounts, loadProviderUsage]
  );

  /** Runs Google's agy, so without a click only once the user has read the usage before. */
  const loadAntigravity = useCallback(async (isAsked: boolean) => {
    const request = ++antigravityLoadRef.current;
    // An older answer can come in after a newer one
    const isLatest = () => request === antigravityLoadRef.current;
    const isShown = () => isLatest() && activeTabRef.current === "antigravity";
    setMaskedIds(readProviderMaskedIds());
    setIsAntigravityCurrent(false);
    try {
      const auto = await invokeBackend<AntigravityAuto>("antigravity_auto");
      if (!isLatest()) return;
      setAntigravityAuto(auto);
      if (!isAsked && (!isShown() || !readsQuotaAlone())) return;
      if (isAsked) allowQuotaReads();
      const quota = await invokeBackend<AntigravityQuota>("antigravity_read_quota", { isAsked });
      if (!isLatest()) return;
      setAntigravityQuota(quota);
      setIsAntigravityCurrent(true);
      if (isShown()) setError(null);
    } catch (err) {
      if (isShown()) setError(formatError(err));
    } finally {
      if (isShown()) setLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    if (activeTab === "codex") {
      await loadCodex();
    } else if (activeTab === "antigravity") {
      await loadAntigravity(false);
    } else {
      await loadProvider(activeTab);
    }
  }, [activeTab, loadAntigravity, loadCodex, loadProvider]);

  useEffect(() => {
    void load();
  }, [load]);

  const openTab = useCallback((tab: ProviderTab) => {
    tabPicksRef.current++;
    if (tab === activeTabRef.current) return;
    setError(null);
    // The other provider's accounts must not show under this tab
    setProviderAccounts([]);
    if (tab === "antigravity") setLoading(true);
    setActiveTab(tab);
  }, []);

  /** The tab comes first: loading Claude's can make macOS ask for its keychain entries. */
  const handleOpened = useCallback(async () => {
    const opening = ++openingsRef.current;
    antigravityLoadRef.current++;
    setIsAntigravityCurrent(false);
    const picks = tabPicksRef.current;
    const shownTab = activeTabRef.current;
    const tab = await invokeBackend<ProviderTab | null>("get_only_app_tab", {
      usesAntigravity: readsQuotaAlone(),
    }).catch(() => null);
    if (opening !== openingsRef.current) return;
    const isPicked = picks !== tabPicksRef.current;
    if (!isPicked && tab && tab !== shownTab) openTab(tab);
    else if (activeTabRef.current === shownTab) await load();
  }, [load, openTab]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (activeTab === "codex") {
        const list = await invokeBackend<AccountInfo[]>("list_accounts");
        setAccounts(list);
        setUsageById((prev) => retainUsageForAccounts(prev, list));
        setError(null);
        await Promise.all([loadUsage(list), loadActiveStats(list)]);
      } else if (activeTab === "antigravity") {
        await loadAntigravity(true);
      } else {
        const list = await fetchProviderAccounts(activeTab);
        if (list) await loadProviderUsage(activeTab, list);
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRefreshing(false);
    }
  }, [activeTab, fetchProviderAccounts, loadActiveStats, loadAntigravity, loadProviderUsage, loadUsage]);

  const handleDockDisplayMode = useCallback(
    async (mode: DockDisplayMode) => {
      const previous = dockDisplayMode;
      setDockDisplayMode(mode);
      try {
        const next = await invokeBackend<DockDisplayMode | null>("set_dock_display_mode", {
          mode,
        });
        setDockDisplayMode(next);
      } catch (err) {
        setDockDisplayMode(previous);
        setError(formatError(err));
      }
    },
    [dockDisplayMode]
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      // The tab can change while a listener is still being set up
      const keep = (unlisten: () => void) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      };
      keep(
        await listen(TRAY_REFRESH_EVENT, () => {
          syncThemeFromStorage();
          void reloadWarmup();
          void handleOpened();
        })
      );
      keep(
        await listen(ACCOUNTS_CHANGED_EVENT, () => {
          if (activeTabRef.current === "codex") void load();
        })
      );
      keep(
        await listen<AntigravityAuto>("antigravity-auto-changed", ({ payload }) =>
          setAntigravityAuto(payload)
        )
      );
      keep(
        await listen<ThemeMode>(THEME_CHANGED_EVENT, ({ payload }) => {
          if (payload === "light" || payload === "dark") {
            applyTheme(payload);
          }
        })
      );
    })();

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [load, handleOpened, reloadWarmup]);

  const handleSwitch = useCallback(
    async (account: { id: string; is_active: boolean }) => {
      const provider = activeTab === "claude" ? activeTab : undefined;
      if (account.is_active) {
        void invokeBackend("hide_tray_window");
        return;
      }
      try {
        setSwitchingId(account.id);
        setError(null);
        const { emit } = await import("@tauri-apps/api/event");
        if (provider) {
          const note = await invokeBackend<string | null>("provider_switch_account", {
            provider,
            accountId: account.id,
            carryChats: readCarryChats(),
          });
          await emit(PROVIDER_ACCOUNTS_CHANGED_EVENT);
          await loadProvider(provider);
          if (note) {
            setError(note);
            return;
          }
        } else {
          await invokeBackend("switch_account", { accountId: account.id });
          await emit(ACCOUNTS_CHANGED_EVENT);
        }
        void invokeBackend("hide_tray_window");
      } catch (err) {
        const message = formatError(err);
        if (message.startsWith(RUNNING_GUARD_PREFIX) || (!provider && switchNeedsLogin(message))) {
          const { emit } = await import("@tauri-apps/api/event");
          await emit(SWITCH_ACCOUNT_BLOCKED_EVENT, {
            provider,
            accountId: account.id,
            error: message,
          });
          void invokeBackend("open_main_window");
          return;
        }
        setError(message);
      } finally {
        setSwitchingId(null);
      }
    },
    [activeTab, loadProvider]
  );

  const renderWindowBars = (windows: ShownWindow[]) => (
    <span className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1.5">
      {windows.map((w) => {
        const left = percentLeft(w.used);
        const reset = formatExactResetTime(w.resetAt, w.isLongWindow);
        return (
          <span key={w.label} className="block min-w-0 text-xs" title={reset ? t("Resets {0}", reset) : undefined}>
            <span className="flex items-baseline gap-1.5">
              <span className="shrink-0"><span className="num text-base font-extrabold">{left.toFixed(0)}%</span> {t("left")}</span>
              <span className="ml-auto min-w-0 truncate text-[0.75rem] text-gray-300">{w.label}</span>
            </span>
            <span className="mt-1 block h-2 w-full rounded-full bg-white/15">
              <span className={`block h-full rounded-full lit lit-${toneOf(left)}`} style={{ width: `${left}%` }} />
            </span>
          </span>
        );
      })}
    </span>
  );

  // The other account with the most left on the limit that would stop it first
  const candidates = activeTab === "codex"
    ? accounts.filter((account) => !account.is_active).map(({ id }) => ({ id, usage: usageById[id] }))
    : providerAccounts.filter((account) => account !== findActive(providerAccounts)).map(({ id }) => ({ id, usage: providerUsageById[id] }));
  const bestId = candidates.reduce<{ id?: string; left: number }>((best, { id, usage }) => {
    const tightest = tightestWindow(usage);
    const left = tightest ? percentLeft(tightest.used) : 0;
    return left > best.left ? { id, left } : best;
  }, { left: 10 }).id;

  const renderRow = (
    account: Pick<AccountInfo, "id" | "name" | "email" | "plan_type" | "is_active">,
    usage: UsageInfo | undefined,
    {
      isCurrent,
      isMasked = false,
      details,
      stats,
    }: {
      isCurrent: boolean;
      isMasked?: boolean;
      details?: string | null;
      stats?: AccountUsageStats;
    }
  ) => {
    const masked = isMasked ? "blur-sm select-none" : "";
    const windows = shownWindows(usage);
    const tightest = tightestWindow(usage);
    const left = tightest && percentLeft(tightest.used);

    const switchTitle = isCurrent && stats?.available
      ? `${formatTokens(sumDailyTokens(stats, 1))} ${t("tokens")} ${t("today")} · ${formatTokens(sumDailyTokens(stats, 7))} ${t("last 7 days")}`
      : undefined;

    if (isCurrent) {
      // Laid out like the main window: the limits stand on both sides of the ring
      return (
        <button key={account.id} onClick={() => void handleSwitch(account)} disabled={switchingId !== null} title={switchTitle}
          className="relative mb-1.5 block h-42 w-full rounded-lg text-left">
          <Ring left={left} className="absolute left-1/2 top-[72px] size-[126px] -translate-1/2 text-[2.5rem]" />
          {windows.slice(0, 2).map((w, index) => (
            <span key={w.label} title={t("Resets {0}", formatExactResetTime(w.resetAt, w.isLongWindow) ?? "")} className={`absolute top-[42px] w-20 text-xs ${index ? "right-1.5 text-right" : "left-1.5"}`}>
              <span className="block truncate font-semibold">{w.label}</span>
              <span className="block whitespace-nowrap"><span className="num text-2xl font-extrabold leading-7">{percentLeft(w.used).toFixed(0)}%</span> {t("left")}</span>
              <span className="block whitespace-nowrap text-[0.75rem] leading-4">{t("Resets {0}", formatExactResetTime(w.resetAt, w.isLongWindow) ?? "")}</span>
            </span>
          ))}
          <span className="absolute inset-x-1.5 bottom-0 flex items-end justify-between gap-2">
            <span className={`min-w-0 text-lg font-bold leading-6 ${masked}`}><span className="block truncate">{shortName(account.name)}</span></span>
            <span className="flex shrink-0 items-center gap-1 text-sm font-medium"><Icon name="check" className="size-4" />{t("In use")}</span>
          </span>
          {windows.length === 0 && usage?.error && <span className="absolute left-1.5 top-2 text-xs">{t("Usage unavailable")}</span>}
          {details && <span className="absolute inset-x-1.5 top-0 truncate text-xs">{details}</span>}
        </button>
      );
    }

    return (
      <button key={account.id} onClick={() => void handleSwitch(account)} disabled={switchingId !== null}
        className="tray-row block w-full rounded-xl px-3 py-2 text-left transition-colors disabled:opacity-60">
        <span className="flex items-center gap-3">
          <Ring left={left} className="size-11 text-xs" />
          <span className="block min-w-0 flex-1">
            <span className="flex min-h-7 items-center gap-2">
              <span className={`min-w-0 flex-1 font-semibold ${masked}`}><span className="block truncate">{shortName(account.name)}</span></span>
              <span className={`btn min-h-7 shrink-0 px-2.5 text-xs ${account.id === bestId ? "btn-solid" : "btn-line"}`}>
                {switchingId === account.id ? t("Switching...") : t("Switch")}
              </span>
            </span>
            {windows.length > 0 ? null
              : usage?.error ? <span className="block truncate text-xs">{t("Usage unavailable")}</span>
              : account.email ? <span className={`block truncate text-xs text-gray-300 ${masked}`}>{account.email}</span> : null}
            {details && <span className="mt-1 block text-xs text-gray-200">{details}</span>}
          </span>
        </span>
        {windows.length > 0 && renderWindowBars(windows)}
      </button>
    );
  };

  const activeProviderAccount = findActive(providerAccounts);
  const auto =
    activeTab === "codex"
      ? {
          isOn: !!warmup?.enabledAll,
          isDisabled: !warmup || savingWarmup || (!warmup.enabledAll && accounts.length === 0),
          onToggle: () => void saveWarmup({ enabledAll: !warmup?.enabledAll }),
        }
      : activeTab === "antigravity"
        ? antigravityAuto && {
            isOn: antigravityAuto.enabled,
            isDisabled: !antigravityAuto.enabled && !(isAntigravityCurrent && antigravityQuota?.email),
            onToggle: () =>
              void invokeBackend<AntigravityAuto>("antigravity_auto", {
                enabled: !antigravityAuto.enabled,
                email: antigravityQuota?.email,
              })
                .then(setAntigravityAuto)
                .catch((err) => setError(formatError(err))),
          }
        : claudeAuto.config && {
          isOn: claudeAuto.config.enabled_all,
          isDisabled: providerAccounts.length === 0,
          onToggle: () =>
            void claudeAuto
              .change({ enabledAll: !claudeAuto.config?.enabled_all })
              .catch((err) => setError(formatError(err))),
        };

  const shownTone = usageTone(activeTab === "codex" ? usageById[accounts.find((account) => account.is_active)?.id ?? ""]
    : activeTab === "antigravity" ? (antigravityQuota ? antigravityUsage(antigravityQuota) : undefined)
    : activeProviderAccount && providerUsageById[activeProviderAccount.id]);

  return (
    <div className="tray dark flex h-screen w-screen flex-col overflow-hidden rounded-xl text-gray-100" style={{ backgroundImage: `url(${TRAY_IMAGE[shownTone]})` }}>
      {/* Provider tabs */}
      <div className="flex items-center gap-0.5 p-1.5">
        {PROVIDER_TABS.map((tab) => {
          const selected = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => {
                openTab(tab);
                selectTrayTab(tab, true);
              }}
              aria-current={selected ? "page" : undefined}
              className="btn btn-field tab min-h-8 px-2.5"
            >
              {PROVIDER_LABELS[tab]}
            </button>
          );
        })}
        <button
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          title={t("Refresh usage")}
          className="btn btn-icon btn-field ml-auto min-h-8 w-8"
        >
          <Icon name="refresh" className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto px-1.5">
        {loading ? (
          <div className="px-2 py-6 text-center text-xs text-gray-200">
            {t("Loading...")}
          </div>
        ) : activeTab === "codex" ? (
          accounts.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-gray-200">
              {t("No accounts yet")}
            </div>
          ) : (
            [...accounts].sort((a, b) => Number(b.is_active) - Number(a.is_active)).map((account) =>
              renderRow(account, usageById[account.id], {
                isCurrent: account.is_active,
                isMasked: account.is_masked,
                stats: statsById[account.id],
              })
            )
          )
        ) : activeTab === "antigravity" ? (
          antigravityQuota ? (
            renderRow(
              {
                id: "antigravity",
                name: antigravityQuota.email ?? t("Account signed in to Antigravity"),
                email: null,
                plan_type: null,
                is_active: true,
              },
              antigravityUsage(antigravityQuota),
              { isCurrent: true, isMasked: maskedIds.has("antigravity") }
            )
          ) : (
            <div className="px-2 py-6 text-center text-xs text-gray-200">
              {t("Usage not read yet. Select ↻ to read it.")}
            </div>
          )
        ) : providerAccounts.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-gray-200">
            {t("No accounts yet")}
          </div>
        ) : (
          [...providerAccounts].sort((a, b) => Number(b === activeProviderAccount) - Number(a === activeProviderAccount)).map((account) => {
            const sides = describeSides(account);
            return renderRow(account, providerUsageById[account.id], {
              isCurrent: account === activeProviderAccount,
              isMasked: maskedIds.has(account.id),
              details: sides && account.desktop && isTerminalSwitch(account)
                  ? t("{0} (click to switch terminal)", sides)
                  : sides,
            });
          })
        )}
      </div>

      {visibleError && (
        <div role="alert" className="border-t border-gray-100 px-3 py-2 text-xs text-red-600 dark:border-gray-800 dark:text-red-400">
          {visibleError}
        </div>
      )}

      {dockDisplayMode && (
        <div role="group" aria-label={t("Dock Icon")} className="grid grid-cols-2 gap-1 border-t border-gray-100 px-2 py-1.5 dark:border-gray-800">
          <button
            onClick={() => void handleDockDisplayMode("show_in_dock")}
            aria-pressed={dockDisplayMode === "show_in_dock"}
            className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
              dockDisplayMode === "show_in_dock"
                ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            }`}
          >
            {t("Show in Dock")}
          </button>
          <button
            onClick={() => void handleDockDisplayMode("menu_bar_only")}
            aria-pressed={dockDisplayMode === "menu_bar_only"}
            className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
              dockDisplayMode === "menu_bar_only"
                ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            }`}
          >
            {t("Menu Bar Only")}
          </button>
        </div>
      )}

      <div className="flex items-center gap-0.5 p-1.5">
        <button onClick={() => void invokeBackend("open_main_window")} className="btn btn-field min-h-8 px-2">
          {t("Open window")}
        </button>
        {auto && (
          <button
            onClick={auto.onToggle}
            disabled={auto.isDisabled}
            aria-pressed={auto.isOn}
            title={
              t("{0} auto warm-up{1}", auto.isOn ? t("Disable") : t("Enable"), activeTab === "antigravity" ? "" : t(" for all accounts"))
            }
            className="btn btn-field ml-auto min-h-8 px-2"
          >
            <Icon name="bolt" className="size-4" />
            {activeTab === "codex" && !auto.isOn && warmup?.accountIds.length
              ? t("Warm-up: {0}", `${warmup.accountIds.length}/${accounts.length}`)
              : t("Warm-up: {0}", auto.isOn ? t("on") : t("off"))}
          </button>
        )}
        <button onClick={() => void invokeBackend("quit_app")} className="btn btn-field min-h-8 px-2">
          {t("Quit")}
        </button>
      </div>
    </div>
  );
}

export default TrayMenu;
