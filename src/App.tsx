import { Menu } from "./components/Menu";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { t } from "./i18n";
import { switchNeedsLogin, retryRenewedSwitch, type PendingSwitch } from "./lib/switchRetry";
import { useQuotaAutoSwitch } from "./hooks/useQuotaAutoSwitch";
import { AUTO_SWITCH_STORAGE_KEY, readAutoSwitchEnabled, runAutomaticDesktopSwitch } from "./lib/quotaAutoSwitch";
import { useAccounts } from "./hooks/useAccounts";
import { useProviderAccounts } from "./hooks/useProviderAccounts";
import { useAntigravity } from "./hooks/useAntigravity";
import { useClaudeAutoWarmup } from "./hooks/useClaudeAutoWarmup";
import { useProviderTimedWarmup } from "./hooks/useProviderTimedWarmup";
import { useDesktopReopen } from "./hooks/useDesktopReopen";
import { useCodexClosePreference } from "./hooks/useCodexClosePreference";
import { canLockWebSession, lockWebSession } from "./lib/webSession";
import { Modal } from "./components/Modal";
import { BackupDialog, type BackupAction } from "./components/BackupDialog";
import { AccountRecovery } from "./components/AccountRecovery";
import { SessionRecoveryPanel } from "./components/SessionRecoveryPanel";
import { SettingsModal } from "./components/SettingsModal";
import { readsQuotaAlone } from "./lib/antigravity";
import { selectTrayTab } from "./lib/trayTitle";
import { PROVIDER_LABELS, PROVIDER_TABS } from "./lib/providers";
import { CLAUDE_REOPEN_STORAGE_KEY, desktopReopenArgs, finishForceClose } from "./lib/desktopReopen";
import { ANTIGRAVITY_CLOSE_PREFERENCE_STORAGE_KEY, CLAUDE_CLOSE_PREFERENCE_STORAGE_KEY } from "./lib/codexClosePreference";
import { useForceCloseCodexProcesses } from "./hooks/useForceCloseCodexProcesses";
import { AccountList, type AccountSort } from "./components/AccountList";
import { AccountCard, AddAccountModal, UpdateChecker, WindowResizeBorders } from "./components";
import { AntigravityTab } from "./components/AntigravityTab";
import { groupUsage } from "./lib/antigravity";
import { BetaBadge } from "./components/BetaBadge";
import { CloseAppDialog } from "./components/CloseAppDialog";
import { ProviderTabView } from "./components/ProviderTabView";
import { WarmupActions } from "./components/WarmupActions";
import type { AccountInfo, CodexProcessInfo, DockDisplayMode, ExternalProvider, ProviderTab, ProviderWarmupSummary, UsageInfo, WarmupOutcome } from "./types";
import {
  exportFullBackupFile,
  importFullBackupFile,
  pickFullBackupFile,
  isTauriRuntime,
  invokeBackend,
} from "./lib/platform";
import {
  applyTheme,
  readStoredTheme,
  THEME_CHANGED_EVENT,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from "./lib/theme";
import { useWarmupPolicy } from "./hooks/useWarmupPolicy";
import { getAutoWarmupWindowKind } from "./lib/autoWarmupPolicy";
import { readProviderMaskedIds, toggleAllMasks, writeProviderMaskedIds } from "./lib/providerMasks";
import { Icon } from "./components/Icon";
import { shortName } from "./lib/accountName";
import { remaining, tightestWindow, usageTone } from "./lib/usageTone";
import { Scene } from "./components/Scene";
import { useIsScrolled } from "./hooks/useIsScrolled";
import { findActive } from "./lib/providerSides";
import { getTauriWindow } from "./lib/tauriWindow";
import { finishSessionRecovery, readAutoResumeSessions, writeAutoResumeSessions, type RecoveryState } from "./lib/sessionRecovery";
import "./App.css";

const LIMIT_FULL_THRESHOLD = 99.5;
const ACCOUNT_SEARCH_THRESHOLD = 8;
const SWITCH_ACCOUNT_BLOCKED_EVENT = "switch-account-blocked";
const CLOSE_BEHAVIOR_REQUESTED_EVENT = "close-behavior-requested";
interface SwitchAccountBlockedPayload {
  /** Left out for Codex. */
  provider?: ExternalProvider;
  accountId?: string;
  error?: string;
}
interface CloseBehaviorRequestedPayload {
  requestId?: number;
}
interface NativeWarmupEvent {
  accountId: string;
  kind: "session" | "weekly" | "timed";
  error?: string | null;
}
const isMacOs =
  typeof navigator !== "undefined" &&
  /(Mac|iPhone|iPod|iPad)/i.test(navigator.userAgent);

const PROVIDER_AUTO_WARMUP_FINISHED_EVENT = "provider-auto-warmup-finished";
interface ProviderAutoWarmupFinishedPayload {
  provider: ExternalProvider;
  accountId: string;
  accountName: string;
  outcome: WarmupOutcome | null;
  error: string | null;
}

const isLinux = typeof navigator !== "undefined" && /Linux/i.test(navigator.userAgent);

function describeDetails(summary: ProviderWarmupSummary): string {
  const { unconfirmed_accounts: unconfirmed, skipped_accounts: skipped } = summary;
  return (
    (unconfirmed > 0 ? t(", {0} without a confirmed window", unconfirmed) : "") +
    (skipped > 0 ? t(", {0} skipped (window already open, week used up or no Claude Code)", skipped) : "")
  );
}

function isLimitFull(usedPercent: number | null | undefined): boolean {
  return usedPercent !== null && usedPercent !== undefined && usedPercent >= LIMIT_FULL_THRESHOLD;
}

interface ListState {
  /** `null` while the search is closed. */
  searchQuery: string | null;
  sort: AccountSort;
}
const INITIAL_LIST_STATE: ListState = { searchQuery: null, sort: "best_first" };

function App() {
  const {
    accounts,
    loading,
    error,
    loadAccounts,
    refreshUsage,
    refreshSingleUsage,
    warmupAccount,
    warmupAllAccounts,
    switchAccount,
    deleteAccount,
    renameAccount,
    importFromFiles,
    finishReplacement,
    exportAccountsSlimText,
    importAccountsSlimText,
    startOAuthLogin,
    completeOAuthLogin,
    cancelOAuthLogin,
    saveAccountMask,
  } = useAccounts();

  const [peekId, setPeekId] = useState<string>();
  const peekTimer = useRef(0);
  const [onlyAppTab, setOnlyAppTab] = useState<ProviderTab | null>(null);
  const [pickedTab, setActiveProvider] = useState<ProviderTab | null>(null);
  const activeProvider = pickedTab ?? onlyAppTab ?? "codex";
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void invokeBackend<ProviderTab | null>("get_only_app_tab", { usesAntigravity: readsQuotaAlone() })
      .then(setOnlyAppTab)
      .catch(() => {});
  }, []);
  // A click reports its tab itself, also one on the tab already shown
  const shownAlone = pickedTab === null ? activeProvider : null;
  useEffect(() => {
    if (shownAlone) selectTrayTab(shownAlone, false);
  }, [shownAlone]);
  const pickTab = (tab: ProviderTab) => {
    setActiveProvider(tab);
    selectTrayTab(tab, true);
  };
  const activeExternalProvider = activeProvider === "claude" ? activeProvider : null;
  // Its account is chosen in Antigravity itself, so there is no list to manage
  const isAntigravity = activeProvider === "antigravity";
  const [antigravityGroup, setAntigravityGroup] = useState<string | null>(null);
  const providerState = useProviderAccounts(activeExternalProvider);
  const claudeAuto = useClaudeAutoWarmup(activeProvider === "claude");
  const [providerMaskedIds, setProviderMaskedIds] = useState(readProviderMaskedIds);
  useEffect(() => writeProviderMaskedIds(providerMaskedIds), [providerMaskedIds]);
  const [providerAddOpen, setProviderAddOpen] = useState(false);
  const [providerCloseOpen, setProviderCloseOpen] = useState(false);
  const [antigravityCloseOpen, setAntigravityCloseOpen] = useState(false);
  const [antigravityOpening, setAntigravityOpening] = useState(false);
  const [providerPendingSwitchId, setProviderPendingSwitchId] = useState<string | null>(null);
  const [providerRefreshing, setProviderRefreshing] = useState(false);
  const [providerWarmingAll, setProviderWarmingAll] = useState(false);
  const [providerOpeningApp, setProviderOpeningApp] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [relogin, setRelogin] = useState<{ account: AccountInfo; retry?: PendingSwitch } | null>(null);
  const reloginAccount = relogin?.account ?? null;
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [configModalMode, setConfigModalMode] = useState<"slim_export" | "slim_import">(
    "slim_export"
  );
  const configRequest = useRef(0);
  const configText = useRef<HTMLTextAreaElement>(null);
  const configAlert = useRef<HTMLDivElement>(null);
  const [configPayload, setConfigPayload] = useState("");
  const [configModalError, setConfigModalError] = useState<string | null>(null);
  const [configCopied, setConfigCopied] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [processInfo, setProcessInfo] = useState<CodexProcessInfo | null>(null);
  const [pendingSwitchAccountId, setPendingSwitchAccountId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isOpeningCodex, setIsOpeningCodex] = useState(false);
  const [isExportingSlim, setIsExportingSlim] = useState(false);
  const [isImportingSlim, setIsImportingSlim] = useState(false);
  const [backupAction, setBackupAction] = useState<BackupAction | null>(null);
  const [isWarmingAll, setIsWarmingAll] = useState(false);
  const [warmingUpId, setWarmingUpId] = useState<string | null>(null);
  const [refreshSuccess, setRefreshSuccess] = useState(false);
  const [warmupToast, setWarmupToast] = useState<{
    message: string;
    isError: boolean;
    /** The account that was active before a switch. */
    backTo?: string;
  } | null>(null);
  const warmupPolicy = useWarmupPolicy();
  const autoWarmupAllEnabled = warmupPolicy.state?.enabledAll ?? false;
  const redeemAccountIds = new Set(warmupPolicy.state?.redeemAccountIds);
  const autoWarmupAccountIds = new Set(warmupPolicy.state?.accountIds);
  const [autoWarmupRunningIds, setAutoWarmupRunningIds] = useState(new Set<string>());
  const [timedRunningIds, setTimedRunningIds] = useState(new Set<string>());
  const listedCount = (activeExternalProvider ? providerState.accounts : accounts).length;
  const isAccountSearchEnabled = !isAntigravity && listedCount >= ACCOUNT_SEARCH_THRESHOLD;
  const [listStates, setListStates] = useState<Record<ProviderTab, ListState>>({
    codex: INITIAL_LIST_STATE,
    claude: INITIAL_LIST_STATE,
    antigravity: INITIAL_LIST_STATE,
  });
  const { searchQuery, sort } = listStates[activeProvider];
  const changeListState = useCallback(
    (next: Partial<ListState>) =>
      setListStates((prev) => ({
        ...prev,
        [activeProvider]: { ...prev[activeProvider], ...next },
      })),
    [activeProvider]
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const isQuietRef = useRef(false);
  const isSwitchOpenRef = useRef(false);
  const [autoResumeSessions, setAutoResumeSessions] = useState(() => readAutoResumeSessions());
  const [recoveryState, setRecoveryState] = useState<RecoveryState | null>(null);
  const [autoSwitchEnabled, setAutoSwitchEnabled] = useState(readAutoSwitchEnabled);
  const autoSwitchEnabledRef = useRef(autoSwitchEnabled);
  autoSwitchEnabledRef.current = autoSwitchEnabled;
  const [isCompletingForceClose, setIsCompletingForceClose] = useState(false);
  const isScrolled = useIsScrolled();
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const forceCloseInFlightRef = useRef(false);
  const providerSwitchInFlightRef = useRef(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const stop = await listen("desktop-reopen-settings-requested", () => {
        // The app menu asks for a setting of Codex
        setActiveProvider("codex");
        setIsSettingsOpen(true);
      });
      if (disposed) stop();
      else unlisten = stop;
    }).catch((err) => console.error("Failed to listen for settings requests:", err));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const [themeMode, setThemeMode] = useState<ThemeMode>(readStoredTheme);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [closeBehaviorPromptOpen, setCloseBehaviorPromptOpen] = useState(false);
  const [closeBehaviorDontAskAgain, setCloseBehaviorDontAskAgain] = useState(false);
  const [isCompletingCloseBehavior, setIsCompletingCloseBehavior] = useState(false);
  const accountsRef = useRef(accounts);

  useEffect(() => {
    accountsRef.current = accounts;
  }, [accounts]);

  useEffect(() => {
    // An empty list may still be loading
    if (listedCount > 0 && !isAccountSearchEnabled && searchQuery) {
      changeListState({ searchQuery: "" });
    }
  }, [changeListState, isAccountSearchEnabled, listedCount, searchQuery]);

  const handleTitlebarDrag = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!isTauriRuntime() || event.button !== 0) return;
      void getTauriWindow()?.startDragging();
    },
    []
  );

  const handleTitlebarDoubleClick = useCallback(() => {
    if (!isTauriRuntime()) return;
    void getTauriWindow()?.toggleMaximize();
  }, []);

  const allMasked = accounts.length > 0 && accounts.every(account => account.is_masked);

  const changeMask = (ids: string[], masked: boolean) => {
    void saveAccountMask(ids, masked).catch(() => {
      showWarmupToast(t("Could not save account visibility."), true);
    });
  };

  const toggleMaskAll = () => changeMask(accounts.map(account => account.id), !allMasked);

  const checkProcesses = useCallback(async () => {
    try {
      const info = await invokeBackend<CodexProcessInfo>("check_codex_processes");
      setProcessInfo((prev) => {
        if (
          prev &&
          prev.can_switch === info.can_switch &&
          prev.count === info.count &&
          prev.background_count === info.background_count &&
          prev.pids.length === info.pids.length &&
          prev.pids.every((pid, index) => pid === info.pids[index])
        ) {
          return prev;
        }
        return info;
      });
      return info;
    } catch (err) {
      console.error("Failed to check processes:", err);
      return null;
    }
  }, []);

  // Check processes on mount and periodically
  useEffect(() => {
    checkProcesses();
    const interval = setInterval(checkProcesses, 5000);
    return () => clearInterval(interval);
  }, [checkProcesses]);

  useEffect(() => {
    applyTheme(themeMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // Ignore storage errors; theme still works for current session.
    }

    if (isTauriRuntime()) {
      void import("@tauri-apps/api/event")
        .then(({ emit }) => emit(THEME_CHANGED_EVENT, themeMode))
        .catch((err) => console.error("Failed to sync tray theme:", err));
    }
  }, [themeMode]);

  useEffect(() => {
    if (!isTauriRuntime() || isMacOs) return;

    const appWindow = getTauriWindow();
    if (!appWindow) return;

    let unlisten: (() => void) | undefined;

    const syncMaximizedState = async () => {
      try {
        setIsWindowMaximized(await appWindow.isMaximized());
      } catch (err) {
        console.error("Failed to read window state:", err);
      }
    };

    void syncMaximizedState();

    appWindow
      .onResized(() => {
        void syncMaximizedState();
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch((err) => {
        console.error("Failed to watch window resize:", err);
      });

    return () => {
      unlisten?.();
    };
  }, []);

  const offerSwitchLogin = useCallback((accountId: string, error: unknown, reopenToken?: string | null) => {
    if (!switchNeedsLogin(error) || isAddModalOpen || relogin) return false;
    const account = accountsRef.current.find(item => item.id === accountId);
    if (account?.auth_mode !== "chat_g_p_t") return false;
    const sourceId = accountsRef.current.find(item => item.is_active)?.id ?? null;
    setRelogin({ account, retry: { accountId, sourceId, reopenToken } });
    return true;
  }, [isAddModalOpen, relogin]);

  const handleSwitch = async (accountId: string) => {
    if (autoSwitcher.switching.current || forceCloseInFlightRef.current || isQuietRef.current) return;
    autoSwitcher.cancelCheck(accountId);
    try {
      setSwitchingId(accountId);
      const latestProcessInfo = await checkProcesses();
      if (!latestProcessInfo) {
        showWarmupToast(t("Could not check running Codex processes. Try again."), true);
        return;
      }
      if (!latestProcessInfo.can_switch) {
        setPendingSwitchAccountId(accountId);
        setForceCloseConfirmOpen(true);
        return;
      }

      await switchAccount(accountId);
    } catch (err) {
      if (offerSwitchLogin(accountId, err)) return;
      console.error("Failed to switch account:", err);
      const latestProcessInfo = await checkProcesses();
      if (latestProcessInfo && !latestProcessInfo.can_switch) {
        setPendingSwitchAccountId(accountId);
        setForceCloseConfirmOpen(true);
      } else {
        showWarmupToast(t("Switch failed: {0}", formatWarmupError(err)), true);
      }
    } finally {
      setSwitchingId(null);
    }
  };

  const handleDelete = async (accountId: string) => {
    if (deleteConfirmId !== accountId) {
      setDeleteConfirmId(accountId);
      setTimeout(() => setDeleteConfirmId(null), 3000);
      return;
    }

    try {
      await deleteAccount(accountId);
      setDeleteConfirmId(null);
    } catch (err) {
      console.error("Failed to delete account:", err);
      setDeleteConfirmId(null);
      showWarmupToast(t("Could not remove the account: {0}", formatWarmupError(err)), true);
      void loadAccounts(true);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setRefreshSuccess(false);
    try {
      await refreshUsage(undefined, { refreshMetadata: true });
      setRefreshSuccess(true);
      setTimeout(() => setRefreshSuccess(false), 2000);
    } finally {
      setIsRefreshing(false);
    }
  };

  const toastBackRef = useRef<string | undefined>(undefined);
  const hideToastIn = useCallback((duration: number) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastBackRef.current = undefined;
      setWarmupToast(null);
    }, duration);
  }, []);
  const showWarmupToast = useCallback((message: string, isError = false, duration = isError ? 10000 : 2500) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    // "Switch back" survives the messages that follow a switch
    const backTo = isError ? undefined : toastBackRef.current;
    toastBackRef.current = backTo;
    setWarmupToast({ message, isError, backTo });
    hideToastIn(backTo ? Math.max(duration, 7000) : duration);
  }, [hideToastIn]);

  const activeId = accounts.find((account) => account.is_active)?.id;
  const previousActiveId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const previousId = previousActiveId.current;
    if (activeId) previousActiveId.current = activeId;
    if (!activeId || !previousId || previousId === activeId) return;
    const active = accountsRef.current.find((account) => account.id === activeId);
    if (!active || !accountsRef.current.some((account) => account.id === previousId)) return;
    toastBackRef.current = previousId;
    setWarmupToast({
      message: active.is_masked ? t("Account switched") : t("Now on {0}", shortName(active.name)),
      isError: false,
      backTo: previousId,
    });
    hideToastIn(7000);
  }, [activeId, hideToastIn]);

  const formatWarmupError = useCallback((err: unknown) => {
    if (!err) return t("Unknown error");
    if (err instanceof Error && err.message) return err.message;
    if (typeof err === "string") return err;
    try {
      return JSON.stringify(err);
    } catch {
      return t("Unknown error");
    }
  }, []);

  useEffect(() => {
    if (warmupPolicy.error) showWarmupToast(warmupPolicy.error, true);
  }, [warmupPolicy.error, showWarmupToast]);

  const {
    forceCloseConfirmOpen,
    setForceCloseConfirmOpen,
    isForceClosingCodex: isKillingCodex,
    closeCodexProcesses,
  } = useForceCloseCodexProcesses({
    processCount: processInfo?.count ?? 0,
    checkProcesses,
    showToast: showWarmupToast,
    formatError: formatWarmupError,
  });
  const isForceClosingCodex = isKillingCodex || isCompletingForceClose;
  const desktopReopen = useDesktopReopen(forceCloseConfirmOpen);
  const codexClose = useCodexClosePreference(forceCloseConfirmOpen);
  const claudeReopen = useDesktopReopen(
    providerCloseOpen,
    CLAUDE_REOPEN_STORAGE_KEY,
    !isLinux,
    desktopReopen.preference
  );
  const claudeClose = useCodexClosePreference(
    providerCloseOpen,
    CLAUDE_CLOSE_PREFERENCE_STORAGE_KEY,
    codexClose.preference
  );
  const antigravityClose = useCodexClosePreference(
    antigravityCloseOpen,
    ANTIGRAVITY_CLOSE_PREFERENCE_STORAGE_KEY,
    codexClose.preference,
    true
  );
  const savePreference = (save: () => void) => {
    try {
      save();
    } catch (err) {
      showWarmupToast(t("Could not save preference: {0}", formatWarmupError(err)), true);
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let unlistenCloseBehavior: (() => void) | undefined;

    void (async () => {
      if (!isTauriRuntime()) return;
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await listen<SwitchAccountBlockedPayload>(
        SWITCH_ACCOUNT_BLOCKED_EVENT,
        async (event) => {
          const provider = event.payload?.provider;
          // The account in an open question must not change under the pointer
          if (isSwitchOpenRef.current) {
            showWarmupToast(t("Finish or cancel the open switch first."), true);
            return;
          }
          if (
            provider
              ? providerSwitchInFlightRef.current
              : forceCloseInFlightRef.current || autoSwitcher.switching.current
          ) {
            showWarmupToast(t("An account switch is already in progress. Try again when it finishes."), true);
            return;
          }
          if (provider) {
            setActiveProvider(provider);
            setProviderPendingSwitchId(event.payload.accountId ?? null);
            setProviderCloseOpen(true);
            return;
          }
          autoSwitcher.cancelCheck();
          const accountId = event.payload?.accountId;
          if (accountId && switchNeedsLogin(event.payload.error)) {
            if (!offerSwitchLogin(accountId, event.payload.error)) {
              showWarmupToast(t("Sign in again from the account card before switching."), true);
            }
            return;
          }
          const latestProcessInfo = await checkProcesses();

          if (accountId && latestProcessInfo && !latestProcessInfo.can_switch) {
            setPendingSwitchAccountId(accountId);
            setForceCloseConfirmOpen(true);
            return;
          }

          if (accountId && latestProcessInfo?.can_switch) {
            try {
              setSwitchingId(accountId);
              await switchAccount(accountId);
              setPendingSwitchAccountId(null);
              showWarmupToast(t("Switched account from tray."));
            } catch (err) {
              if (offerSwitchLogin(accountId, err)) return;
              console.error("Failed to retry tray account switch:", err);
              showWarmupToast(t("Switch failed: {0}", formatWarmupError(err)), true);
            } finally {
              setSwitchingId(null);
            }
            return;
          }

          showWarmupToast(
            event.payload?.error || t("Account switch was blocked."),
            true
          );
        }
      );
      unlistenCloseBehavior = await listen<CloseBehaviorRequestedPayload>(
        CLOSE_BEHAVIOR_REQUESTED_EVENT,
        ({ payload }) => {
          const requestId = payload?.requestId;
          if (typeof requestId === "number") {
            void invokeBackend("ack_close_behavior_prompt", { requestId });
          }
          setCloseBehaviorDontAskAgain(false);
          setCloseBehaviorPromptOpen(true);
        }
      );
    })();

    return () => {
      unlisten?.();
      unlistenCloseBehavior?.();
    };
  }, [checkProcesses, formatWarmupError, offerSwitchLogin, setForceCloseConfirmOpen, showWarmupToast, switchAccount]);

  const handleCloseBehaviorChoice = useCallback(
    async (mode: DockDisplayMode) => {
      try {
        setIsCompletingCloseBehavior(true);
        await invokeBackend("complete_close_behavior", {
          mode,
          dontAskAgain: closeBehaviorDontAskAgain,
        });
        setCloseBehaviorPromptOpen(false);
      } catch (err) {
        console.error("Failed to complete close behavior:", err);
        showWarmupToast(t("Close failed: {0}", formatWarmupError(err)), true);
      } finally {
        setIsCompletingCloseBehavior(false);
      }
    },
    [closeBehaviorDontAskAgain, formatWarmupError, showWarmupToast]
  );

  const saveAutoResumeSessions = (enabled: boolean) => {
    try {
      setAutoResumeSessions(enabled);
      writeAutoResumeSessions(enabled);
    } catch (err) {
      showWarmupToast(t("Could not save auto-resume preference: {0}", formatWarmupError(err)), true);
    }
  };

  const handleForceCloseConfirm = async () => {
    if (forceCloseInFlightRef.current || desktopReopen.checking) return;
    forceCloseInFlightRef.current = true;
    const accountId = pendingSwitchAccountId;
    const shouldReopen = desktopReopen.available && desktopReopen.reopen;
    let preparedRecoveryCount = 0;
    let reopened = false;
    let closeStarted = false;
    let reopenAfterLogin: string | null = null;
    setIsCompletingForceClose(true);
    try {
      if (accountId && autoResumeSessions && shouldReopen) {
        preparedRecoveryCount = await Promise.race([
          invokeBackend<number>("prepare_codex_session_recovery"),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error(t("The check took too long"))), 30_000)),
        ]);
      }
      try {
        desktopReopen.rememberSelection();
      } catch (err) {
        showWarmupToast(t("Could not save preference: {0}", formatWarmupError(err)), true);
      }
      try {
        codexClose.rememberSelection();
      } catch (err) {
        showWarmupToast(t("Could not save close preference: {0}", formatWarmupError(err)), true);
      }
      closeStarted = true;
      const result = await closeCodexProcesses(shouldReopen, codexClose.forceClose);
      if (!result?.processInfo?.can_switch) {
        if (preparedRecoveryCount > 0) {
          await invokeBackend("cancel_codex_session_recovery").catch(() => undefined);
        }
        return;
      }

      reopenAfterLogin = result.reopenToken;
      await finishForceClose(
        { canSwitch: true, reopenToken: result.reopenToken },
        accountId ? async () => {
          setSwitchingId(accountId);
          await switchAccount(accountId);
          showWarmupToast(t("Switched account after {0} Codex.", codexClose.forceClose ? t("force closing") : t("closing")));
        } : null,
        async (token) => {
          try {
            await invokeBackend("reopen_closed_codex_desktop", {
              ...desktopReopenArgs(token),
              recoverGoals: preparedRecoveryCount > 0,
              expectedAccountId: accountId,
            });
            reopened = true;
            showWarmupToast(accountId ? t("Account switched. Codex desktop reopened.") : t("Codex desktop reopened."));
          } catch (err) {
            showWarmupToast(t("Codex closed{0}, but reopening failed: {1}", accountId ? t(" and account switched") : "", formatWarmupError(err)), true);
          }
        },
      );
      const recoveryCount = preparedRecoveryCount;
      preparedRecoveryCount = 0;
      await finishSessionRecovery({
        preparedCount: recoveryCount,
        reopened,
        enabled: autoResumeSessions,
        hasAccountSwitch: !!accountId,
        invoke: invokeBackend,
        onStateChange: setRecoveryState,
        formatError: formatWarmupError,
      });
      if (shouldReopen && !result.reopenToken) {
        showWarmupToast(t("No closed desktop app could be identified for reopening. Open Codex manually."), true);
      }
    } catch (err) {
      if (preparedRecoveryCount > 0) {
        await invokeBackend("cancel_codex_session_recovery").catch(() => undefined);
      }
      // The target is cleared below, so an open dialog would only close Codex.
      setForceCloseConfirmOpen(false);
      if (accountId && offerSwitchLogin(accountId, err, reopenAfterLogin)) return;
      // The switch failed, but Codex was open before and should be again
      let reopenError = "";
      if (reopenAfterLogin && !reopened) {
        try {
          await invokeBackend("reopen_closed_codex_desktop", desktopReopenArgs(reopenAfterLogin));
        } catch (reopenErr) {
          reopenError = `\n${t("Codex closed{0}, but reopening failed: {1}", "", formatWarmupError(reopenErr))}`;
        }
      }
      console.error("Failed to close Codex and switch account:", err);
      showWarmupToast(closeStarted
        ? t("Switch failed after closing Codex: {0}", formatWarmupError(err)) + reopenError
        : t("Could not check running conversations, so Codex was left open and the account was not switched: {0}", formatWarmupError(err)), true);
    } finally {
      setPendingSwitchAccountId(null);
      setSwitchingId(null);
      setIsCompletingForceClose(false);
      forceCloseInFlightRef.current = false;
      void checkProcesses();
    }
  };

  const finishAccountDialog = async (savedId?: string) => {
    const retry = relogin?.retry;
    setIsAddModalOpen(false);
    setRelogin(null);
    if (!retry || !savedId) return;
    try {
      setSwitchingId(retry.accountId);
      const switched = await retryRenewedSwitch(retry, savedId, checkProcesses, switchAccount);
      if (!switched) {
        showWarmupToast(t("Login saved. Switch manually after checking that Codex is closed."), false, 7000);
        return;
      }
      showWarmupToast(t("Login saved and account switched."));
      if (retry.reopenToken) {
        try {
          await invokeBackend("reopen_closed_codex_desktop", {
            ...desktopReopenArgs(retry.reopenToken), recoverGoals: false, expectedAccountId: savedId,
          });
        } catch (err) {
          showWarmupToast(t("Account switched. Could not reopen Codex. {0}", formatWarmupError(err)), true);
        }
      }
    } catch (err) {
      const reason = formatWarmupError(err);
      showWarmupToast(
        switchNeedsLogin(err)
          ? t("The new login was rejected. Check the account before switching again.")
          : t("Login saved. Switch failed: {0}", t(reason)),
        true,
      );
    } finally {
      setSwitchingId(null);
      void loadAccounts().then(refreshUsage).catch(() => {});
    }
  };

  const autoSwitcher = useQuotaAutoSwitch({
    enabled: autoSwitchEnabled,
    blocked: () => forceCloseInFlightRef.current || switchingId !== null || forceCloseConfirmOpen || isSettingsOpen || isAddModalOpen || reloginAccount !== null || loading || providerCloseOpen || antigravityCloseOpen || backupAction !== null || isConfigModalOpen,
    switchAccount: async (target, sourceId, reopen) => {
      if (reopen) {
        if (forceCloseInFlightRef.current) throw new Error(t("Another close or switch is in progress"));
        forceCloseInFlightRef.current = true;
        setIsCompletingForceClose(true);
        try {
          await runAutomaticDesktopSwitch({
            accountId: target.id,
            sourceId,
            forceClose: codexClose.preference === "force",
            autoResumeSessions,
            isAutoSwitchEnabled: () => autoSwitchEnabledRef.current,
            invoke: invokeBackend,
            closeProcesses: closeCodexProcesses,
            switchAccount: async (accountId, expectedActiveId) => {
              setSwitchingId(accountId);
              await switchAccount(accountId, expectedActiveId);
            },
            onRecoveryStateChange: setRecoveryState,
            showToast: showWarmupToast,
            formatError: formatWarmupError,
          });
        } finally {
          setSwitchingId(null);
          setIsCompletingForceClose(false);
          forceCloseInFlightRef.current = false;
          void checkProcesses();
        }
      } else {
        setSwitchingId(target.id);
        try {
          const current = await invokeBackend<AccountInfo | null>("get_live_active_account_info");
          if (current?.id !== sourceId) throw new Error(t("The active account changed before switching"));
          if (!autoSwitchEnabledRef.current) throw new Error(t("Auto-switch was turned off"));
          await switchAccount(target.id, sourceId);
        } finally { setSwitchingId(null); }
      }
    },
  });

  const saveAutoSwitchEnabled = (enabled: boolean) => {
    try {
      window.localStorage.setItem(AUTO_SWITCH_STORAGE_KEY, String(enabled));
      autoSwitchEnabledRef.current = enabled;
      setAutoSwitchEnabled(enabled);
    } catch (error) {
      showWarmupToast(t("Could not save auto-switch preference: {0}", formatWarmupError(error)), true);
    }
  };

  const handleWarmupAccount = async (accountId: string, accountName: string) => {
    try {
      setWarmingUpId(accountId);
      await warmupAccount(accountId);
      showWarmupToast(t("Warm-up sent for {0}", accountName));
    } catch (err) {
      console.error("Failed to warm up account:", err);
      showWarmupToast(
        t("Warm-up failed for {0}: {1}", accountName, formatWarmupError(err)),
        true
      );
    } finally {
      setWarmingUpId(null);
    }
  };

  const handleProviderWarmupAll = async () => {
    setProviderWarmingAll(true);
    try {
      const summary = await providerState.warmupAllAccounts();
      if (summary.total_accounts === 0) {
        showWarmupToast(t("No accounts available for warm-up"), true);
      } else if (summary.failed_account_ids.length === 0) {
        showWarmupToast(
          summary.warmed_accounts === 0
            ? t("Nothing sent{0}", describeDetails(summary))
            : summary.warmed_accounts === 1
              ? t("Warm-up sent for {0} account{1}", summary.warmed_accounts, describeDetails(summary))
              : t("Warm-up sent for {0} accounts{1}", summary.warmed_accounts, describeDetails(summary)),
          summary.unconfirmed_accounts > 0
        );
      } else {
        showWarmupToast(
          t("Warmed {0}/{1}. Failed: {2}{3}", summary.warmed_accounts, summary.total_accounts, summary.failed_account_ids.length, describeDetails(summary)),
          true
        );
      }
    } catch (err) {
      showWarmupToast(t("Warm-up all failed: {0}", formatWarmupError(err)), true);
    } finally {
      setProviderWarmingAll(false);
    }
  };

  const refreshProviderUsage = providerState.refreshUsage;
  const warmUpClaudeOnTime = useCallback(async () => {
    try {
      const summary = await invokeBackend<ProviderWarmupSummary>("provider_warmup_all_accounts", {
        provider: "claude",
      });
      if (summary.warmed_accounts && activeExternalProvider === "claude") void refreshProviderUsage();
      if (summary.total_accounts === 0) return;
      const failed = summary.failed_account_ids.length;
      showWarmupToast(
        t("Timed Claude warm-up: {0} ok{1}{2}", summary.warmed_accounts, failed ? t(", {0} failed", failed) : "", describeDetails(summary)),
        failed > 0 || summary.unconfirmed_accounts > 0
      );
    } catch (err) {
      console.error("Timed Claude warm-up failed:", err);
      showWarmupToast(t("Timed Claude warm-up failed"), true);
    }
  }, [activeExternalProvider, refreshProviderUsage, showWarmupToast]);
  const changeClaudeAuto = (next: { enabledAll?: boolean; accountIds?: string[] }) =>
    claudeAuto
      .change(next)
      .catch((err) =>
        showWarmupToast(t("Could not change auto warm-up: {0}", formatWarmupError(err)), true)
      );
  const refreshProviderAccount = providerState.refreshSingleUsage;
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const stop = await listen<ProviderAutoWarmupFinishedPayload>(
        PROVIDER_AUTO_WARMUP_FINISHED_EVENT,
        ({ payload }) => {
          const name = readProviderMaskedIds().has(payload.accountId)
            ? t("a hidden account")
            : payload.accountName;
          if (payload.error) {
            showWarmupToast(
              t("Auto warm-up failed for {0}: {1}", name, payload.error),
              true
            );
            return;
          }
          const isUnconfirmed = payload.outcome === "unconfirmed";
          showWarmupToast(
            t("Auto 5h warm-up sent for {0}{1}", name, isUnconfirmed ? t(", without a confirmed window") : ""),
            isUnconfirmed
          );
          if (activeExternalProvider === payload.provider) {
            void refreshProviderAccount(payload.accountId).catch(() => {});
          }
        }
      );
      if (disposed) stop();
      else unlisten = stop;
    })().catch((err) => console.error("Failed to listen for Claude auto warm-ups:", err));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [activeExternalProvider, refreshProviderAccount, showWarmupToast]);
  const claudeTimer = useProviderTimedWarmup("claude", warmUpClaudeOnTime);
  const antigravity = useAntigravity(isAntigravity, !isLinux, showWarmupToast);

  const handleWarmupAll = async () => {
    try {
      setIsWarmingAll(true);
      const summary = await warmupAllAccounts();
      if (summary.total_accounts === 0) {
        showWarmupToast(t("No accounts available for warm-up"), true);
        return;
      }

      if (summary.failed_account_ids.length === 0) {
        showWarmupToast(
          summary.warmed_accounts === 1
            ? t("Warm-up sent for all {0} account", summary.warmed_accounts)
            : t("Warm-up sent for all {0} accounts", summary.warmed_accounts)
        );
      } else {
        showWarmupToast(
          t("Warmed {0}/{1}. Failed: {2}", summary.warmed_accounts, summary.total_accounts, summary.failed_account_ids.length),
          true
        );
      }
    } catch (err) {
      console.error("Failed to warm up all accounts:", err);
      showWarmupToast(t("Warm-up all failed: {0}", formatWarmupError(err)), true);
    } finally {
      setIsWarmingAll(false);
    }
  };

  const formatWindowDuration = (minutes: number | null | undefined): string => {
    if (!minutes || minutes <= 0) return "";
    if (minutes < 24 * 60) {
      return t("{0}h", Math.ceil(minutes / 60));
    }
    return t("{0}d", Math.ceil(minutes / (24 * 60)));
  };

  const getAutoWarmupLabel = useCallback(
    (
      usage: UsageInfo | undefined,
      isEnabled: boolean,
      isRunning: boolean
    ) => {
      if (isRunning) return t("Warming...");
      if (!isEnabled) return t("off");
      if (!usage || usage.error) return t("on");

      const windowKind = getAutoWarmupWindowKind(usage);
      if (windowKind === "session" && isLimitFull(usage.secondary_used_percent)) {
        const weeklyDuration = formatWindowDuration(usage.secondary_window_minutes);
        return weeklyDuration ? `${t("Waiting")} ${weeklyDuration}` : t("Waiting reset");
      }
      if (windowKind === "session") {
        return formatWindowDuration(usage.primary_window_minutes) || t("{0}h", 5);
      }
      if (windowKind === "weekly") {
        return formatWindowDuration(usage.secondary_window_minutes) || t("{0}d", 7);
      }

      return t("on");
    },
    []
  );

// These events only report progress. The host has already saved the result.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const stops: Array<() => void> = [];
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      for (const phase of ["started", "finished"]) {
        const stop = await listen<NativeWarmupEvent>(`auto-warmup-${phase}`, ({ payload }) => {
          const { accountId, kind, error } = payload;
          const running = phase === "started";
          const update = (prev: Set<string>) => {
            const next = new Set(prev);
            if (running) next.add(accountId);
            else next.delete(accountId);
            return next;
          };
          setAutoWarmupRunningIds(update);
          if (kind === "timed") setTimedRunningIds(update);
          if (running) return;
          const account = accountsRef.current.find(item => item.id === accountId);
          const name = account && !account.is_masked ? account.name : t("this account");
          if (error) {
            showWarmupToast(t("Auto warm-up failed for {0}: {1}", name, error), true);
          } else {
            showWarmupToast(kind === "timed"
              ? t("Timed warm-up sent for {0}", name)
              : t("Auto {0} warm-up sent for {1}", kind === "session" ? t("5h") : t("weekly"), name));
            void refreshSingleUsage(accountId).catch(() => {});
          }
        });
        if (disposed) stop();
        else stops.push(stop);
      }
    });
    return () => {
      disposed = true;
      stops.forEach(stop => stop());
    };
  }, [refreshSingleUsage, showWarmupToast]);

  useEffect(() => {
    if (configModalError) configAlert.current?.scrollIntoView({ block: "nearest" });
  }, [configModalError]);

  const closeConfigModal = () => {
    configRequest.current++;
    setConfigPayload("");
    setConfigModalError(null);
    setIsConfigModalOpen(false);
  };

  const handleExportSlimText = async () => {
    const request = ++configRequest.current;
    setConfigModalMode("slim_export");
    setConfigModalError(null);
    setConfigPayload("");
    setConfigCopied(false);
    setIsConfigModalOpen(true);

    try {
      setIsExportingSlim(true);
      const payload = await exportAccountsSlimText();
      if (request !== configRequest.current) return;
      setConfigPayload(payload);
      showWarmupToast(t("Slim text exported ({0} accounts).", accounts.length));
    } catch (err) {
      if (request !== configRequest.current) return;
      const message = err instanceof Error ? err.message : String(err);
      setConfigModalError(message);
      showWarmupToast(t("Slim export failed"), true);
    } finally {
      setIsExportingSlim(false);
    }
  };

  const openImportSlimTextModal = () => {
    configRequest.current++;
    setConfigModalMode("slim_import");
    setConfigModalError(null);
    setConfigPayload("");
    setConfigCopied(false);
    setIsConfigModalOpen(true);
  };

  const handleImportSlimText = async () => {
    const request = configRequest.current;
    if (!configPayload.trim()) {
      setConfigModalError(t("Please paste the slim text string first."));
      return;
    }

    try {
      setIsImportingSlim(true);
      setConfigModalError(null);
      const summary = await importAccountsSlimText(configPayload);
      if (summary.failures.length > 0) {
        // The dialog stays open with the reasons. Trying again skips the accounts that are saved now.
        if (request === configRequest.current) {
          setConfigModalError([
            ...summary.failures,
            t("Slim import needs network access to refresh ChatGPT tokens. You can use Full encrypted file import when offline."),
          ].join("\n"));
        }
        showWarmupToast(
          t("Imported {0}, skipped {1}, failed {2} (total {3})", summary.imported_count, summary.skipped_count, summary.failures.length, summary.total_in_payload),
          true
        );
        return;
      }
      if (request === configRequest.current) closeConfigModal();
      showWarmupToast(
        t("Imported {0}, skipped {1} (total {2})", summary.imported_count, summary.skipped_count, summary.total_in_payload)
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (request === configRequest.current) setConfigModalError(message);
      showWarmupToast(t("Slim import failed"), true);
      // Some accounts may have been saved before one failed
      void loadAccounts();
    } finally {
      setIsImportingSlim(false);
    }
  };

  const selectBackup = async () => {
    try {
      const source = await pickFullBackupFile();
      if (source) setBackupAction({ mode: "import", source });
    } catch {
      showWarmupToast(t("Could not open the backup file."), true);
    }
  };

  const handleFullBackup = async (passphrase: string) => {
    if (!backupAction) return;
    if (backupAction.mode === "export") {
      if (await exportFullBackupFile(passphrase)) showWarmupToast(t("Full encrypted file exported."));
      return;
    }
    const summary = await importFullBackupFile(backupAction.source, passphrase);
    const accountList = await loadAccounts();
    void refreshUsage(accountList);
    showWarmupToast(
      t("Imported {0}, skipped {1} (total {2})", summary.imported_count, summary.skipped_count, summary.total_in_payload)
    );
  };

  const handleOpenCodexApp = async () => {
    try {
      setIsOpeningCodex(true);
      await invokeBackend("open_codex_app");
      showWarmupToast(t("Codex app opened."));
      setTimeout(() => {
        void checkProcesses();
      }, 1500);
    } catch (err) {
      console.error("Failed to open Codex app:", err);
      showWarmupToast(t("Open Codex failed: {0}", formatWarmupError(err)), true);
    } finally {
      setIsOpeningCodex(false);
    }
  };

  const handleOpenProviderApp = async () => {
    setProviderOpeningApp(true);
    try {
      await providerState.openApp();
      showWarmupToast(t("Claude app opened."));
    } catch (err) {
      showWarmupToast(t("Open Claude failed: {0}", formatWarmupError(err)), true);
    } finally {
      setProviderOpeningApp(false);
    }
  };

  const handleOpenAntigravity = async () => {
    setAntigravityOpening(true);
    try {
      await invokeBackend("antigravity_open_app");
      showWarmupToast(t("Antigravity opened."));
      setTimeout(() => void antigravity.checkProcesses(), 1500);
    } catch (err) {
      showWarmupToast(t("Open Antigravity failed: {0}", formatWarmupError(err)), true);
    } finally {
      setAntigravityOpening(false);
    }
  };

  const handleProviderRefresh = async () => {
    setProviderRefreshing(true);
    setRefreshSuccess(false);
    try {
      if (!(await providerState.refreshUsage())) return;
      setRefreshSuccess(true);
      setTimeout(() => setRefreshSuccess(false), 2000);
    } finally {
      setProviderRefreshing(false);
    }
  };

  const hasRunningProcesses = processInfo && processInfo.count > 0;
  // One click: with both choices remembered, the dialog opens only when there is something to decide.
  // It stays out of sight until that is known, and once it is on screen it never closes by itself.
  const confirmSwitchRef = useRef(handleForceCloseConfirm);
  confirmSwitchRef.current = handleForceCloseConfirm;
  const autoResumeRef = useRef(autoResumeSessions);
  autoResumeRef.current = autoResumeSessions;
  const [mustAsk, setMustAsk] = useState(false);
  const [resumableCount, setResumableCount] = useState(0);
  const isSwitchRequested = forceCloseConfirmOpen && pendingSwitchAccountId !== null;
  const isQuiet = isSwitchRequested && !mustAsk && codexClose.preference !== "ask" && desktopReopen.preference !== "ask";
  const isCloseDialogShown = forceCloseConfirmOpen && !isQuiet;
  isQuietRef.current = isQuiet;
  isSwitchOpenRef.current = forceCloseConfirmOpen || providerCloseOpen || antigravityCloseOpen;
  useEffect(() => {
    if (forceCloseConfirmOpen) return;
    setMustAsk(false);
    setResumableCount(0);
  }, [forceCloseConfirmOpen]);
  useEffect(() => {
    if (!isQuiet || !desktopReopen.isKnown) return;
    let cancelled = false;
    const ask = () => { if (!cancelled) setMustAsk(true); };
    if (!desktopReopen.available) {
      ask();
      return;
    }
    // A check that hangs must not leave the click without an answer
    const timer = window.setTimeout(() => { ask(); cancelled = true; }, 8000);
    void (async () => {
      const unfinished = await invokeBackend<number>("count_unfinished_codex_tasks");
      let resumable = 0;
      if (!cancelled && desktopReopen.preference === "always" && (unfinished > 0 || !autoResumeRef.current)) {
        resumable = await invokeBackend<number>("count_recoverable_codex_sessions");
      }
      if (cancelled) return;
      window.clearTimeout(timer);
      if (unfinished > 0 || resumable > 0) {
        setResumableCount(resumable);
        ask();
        return;
      }
      await confirmSwitchRef.current();
      // Every way out has shown its own message; a hidden request must not stay behind
      setForceCloseConfirmOpen(false);
    })().catch(() => {
      window.clearTimeout(timer);
      ask();
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isQuiet, desktopReopen.isKnown, desktopReopen.available, desktopReopen.preference]);

  const pendingSwitchAccount = useMemo(
    () => accounts.find((account) => account.id === pendingSwitchAccountId),
    [accounts, pendingSwitchAccountId]
  );

  const areAllProviderMasked =
    providerState.accounts.length > 0 &&
    providerState.accounts.every((account) => providerMaskedIds.has(account.id));
  const shownApp = isAntigravity
    ? {
        name: "Antigravity",
        count: isLinux ? undefined : antigravity.processInfo?.count,
        terminals: 0,
        onClose: () => setAntigravityCloseOpen(true),
        isCloseDisabled: false,
        canOpen: !isLinux,
        onOpen: () => void handleOpenAntigravity(),
        isOpening: antigravityOpening,
        isOpenDisabled: antigravityOpening,
        allMasked: providerMaskedIds.has("antigravity"),
        onToggleMaskAll: () => setProviderMaskedIds((prev) => toggleAllMasks(prev, ["antigravity"])),
        onRefresh: antigravity.readQuota,
        isRefreshing: antigravity.running === "quota",
      }
    : activeExternalProvider
    ? {
        name: "Claude",
        count: providerState.processInfo?.count,
        terminals: providerState.processInfo?.background_count ?? 0,
        onClose: () => {
          setProviderPendingSwitchId(null);
          setProviderCloseOpen(true);
        },
        isCloseDisabled: false,
        canOpen: !isLinux,
        onOpen: () => void handleOpenProviderApp(),
        isOpening: providerOpeningApp,
        isOpenDisabled: providerOpeningApp,
        allMasked: areAllProviderMasked,
        onToggleMaskAll: () =>
          setProviderMaskedIds((prev) =>
            toggleAllMasks(prev, providerState.accounts.map((account) => account.id))
          ),
        onRefresh: () => void handleProviderRefresh(),
        isRefreshing: providerRefreshing,
      }
    : {
        name: "Codex",
        count: processInfo?.count,
        terminals: 0,
        onClose: () => {
          setPendingSwitchAccountId(null);
          setForceCloseConfirmOpen(true);
        },
        isCloseDisabled: isForceClosingCodex || autoSwitcher.busy,
        canOpen: true,
        onOpen: () => void handleOpenCodexApp(),
        isOpening: isOpeningCodex,
        isOpenDisabled: isOpeningCodex || isCompletingForceClose || switchingId !== null,
        allMasked,
        onToggleMaskAll: toggleMaskAll,
        onRefresh: () => void handleRefresh(),
        isRefreshing,
      };
  const listSearch = {
    searchQuery: isAccountSearchEnabled ? searchQuery : null,
    onSearchChange: (query: string) => changeListState({ searchQuery: query }),
    sort,
    onSortChange: (next: AccountSort) => changeListState({ sort: next }),
  };

  const toolbar = (
    <>
              {activeExternalProvider ? (
                <WarmupActions
                  key={activeExternalProvider}
                  warmingAll={providerWarmingAll}
                  warmupDisabled={providerState.accounts.length === 0}
                  onWarmupAll={() => void handleProviderWarmupAll()}
                  autoCount={!claudeAuto.config?.enabled_all && claudeAuto.config?.account_ids.length
                    ? t("On for {0} of {1} accounts", claudeAuto.config.account_ids.length, providerState.accounts.length) : undefined}
                  autoEnabled={!!claudeAuto.config?.enabled_all}
                  autoDisabled={!claudeAuto.config || providerState.accounts.length === 0}
                  autoTitle={t("Warm up every account when a new limit window opens")}
                  onToggleAuto={() =>
                    void changeClaudeAuto({ enabledAll: !claudeAuto.config?.enabled_all })
                  }
                  timerEnabled={claudeTimer.enabled}
                  timerRunning={claudeTimer.running}
                  timerTimes={claudeTimer.times}
                  onTimerEnabledChange={claudeTimer.setEnabled}
                  onTimerTimesChange={claudeTimer.setTimes}
                />
              ) : isAntigravity ? antigravity.isInstalled && (
                <WarmupActions
                  key="antigravity"
                  isSingle
                  warmingAll={antigravity.running === "warmup"}
                  warmupDisabled={antigravity.running !== null || !antigravity.quota?.email}
                  onWarmupAll={antigravity.warmUp}
                  autoEnabled={!!antigravity.auto?.enabled}
                  autoDisabled={!antigravity.canToggleAuto}
                  autoTitle={t("Warm up when a new limit window opens")}
                  onToggleAuto={antigravity.toggleAuto}
                  timerEnabled={antigravity.timer.enabled}
                  timerRunning={antigravity.timer.running}
                  timerTimes={antigravity.timer.times}
                  onTimerEnabledChange={antigravity.timer.setEnabled}
                  onTimerTimesChange={antigravity.timer.setTimes}
                />
              ) : (
                <WarmupActions
                  key="codex"
                  warmingAll={isWarmingAll}
                  warmupDisabled={accounts.length === 0}
                  onWarmupAll={() => void handleWarmupAll()}
                  autoCount={!autoWarmupAllEnabled && warmupPolicy.state?.accountIds.length
                    ? t("On for {0} of {1} accounts", warmupPolicy.state.accountIds.length, accounts.length) : undefined}
                  autoEnabled={autoWarmupAllEnabled}
                  autoDisabled={!warmupPolicy.state || warmupPolicy.saving || (!autoWarmupAllEnabled && accounts.length === 0)}
                  autoTitle={t("Warm up every account when a new limit window opens")}
                  onToggleAuto={() => void warmupPolicy.save({ enabledAll: !autoWarmupAllEnabled })}
                  timerEnabled={warmupPolicy.state?.timedEnabled ?? false}
                  timerRunning={timedRunningIds.size > 0}
                  timerTimes={warmupPolicy.state?.times ?? []}
                  hostSchedule={warmupPolicy.state}
                  timerError={warmupPolicy.timerError}
                  timerDisabled={!warmupPolicy.state || warmupPolicy.saving}
                  onTimerEnabledChange={enabled => void warmupPolicy.save({
                    timedEnabled: enabled, expectedTimes: enabled ? warmupPolicy.state?.times : undefined,
                  })}
                  onTimerTimesChange={times => warmupPolicy.save({ times, expectedTimes: warmupPolicy.state?.times })}
                />
              )}
              {!isAntigravity && (
                <button
                  onClick={() => (activeExternalProvider ? setProviderAddOpen(true) : setIsAddModalOpen(true))}
                  className="btn btn-line"
                >
                  <Icon name="plus" />{t("Add")}<span className="sr-only">{t("Add account")}</span>
                </button>
              )}
    </>
  );
  const listControls = {
    ...listSearch,
    toolbar,
  };
  const activeUsage = activeExternalProvider
    ? findActive(providerState.accounts)?.usage
    : activeProvider === "codex" ? accounts.find((account) => account.is_active)?.usage
    : antigravity.quota ? groupUsage(antigravity.quota, antigravityGroup) : undefined;

  const activeAccountId = activeExternalProvider
    ? findActive(providerState.accounts)?.id
    : activeProvider === "codex" ? accounts.find((account) => account.is_active)?.id : undefined;
  // While the switch is being confirmed, the ring shows what the other account has
  const switchTarget = activeExternalProvider
    ? providerCloseOpen ? providerState.accounts.find((account) => account.id === providerPendingSwitchId) : undefined
    : isCloseDialogShown ? pendingSwitchAccount : undefined;
  // Pointing at a Switch button shows the same, before anything is clicked
  const peeked = switchTarget || peekId === activeAccountId ? undefined
    : (activeExternalProvider ? providerState.accounts : accounts).find((account) => account.id === peekId);
  const shownAccount = switchTarget ?? peeked;
  const preview = tightestWindow(shownAccount?.usage);
  const peekAt = (target: EventTarget | null) => {
    const id = target instanceof Element ? target.closest<HTMLElement>("[data-go]:not(:disabled)")?.dataset.go : undefined;
    window.clearTimeout(peekTimer.current);
    // A pointer that only passes by does not move the ring
    peekTimer.current = window.setTimeout(() => setPeekId(id), id ? 110 : 40);
  };
  const activeTightest = preview ?? tightestWindow(activeUsage);
  // Before the first account or reading there is nothing to measure: the ring is whole
  const isBlank = isAntigravity ? !antigravity.quota
    : activeExternalProvider ? !providerState.loading && providerState.accounts.length > 0 && !activeAccountId
    : !loading && !activeAccountId;
  const activeLeft = isBlank ? 100 : activeTightest && remaining(activeTightest.used);

  const shownTone = usageTone(preview ? shownAccount?.usage : activeUsage);

  return (
    <div
      onPointerOver={(event) => { if (event.pointerType === "mouse") peekAt(event.target); }}
      onPointerLeave={() => peekAt(null)}
      onClickCapture={() => { window.clearTimeout(peekTimer.current); setPeekId(undefined); }}
      data-tone={shownTone} data-many={(activeExternalProvider ? providerState.accounts : accounts).length > 3 ? "" : undefined} className="app dark text-gray-100">
      <Scene peek={peeked?.id} active={activeAccountId} left={activeLeft} tone={shownTone} isDay={themeMode === "light"} isWaiting={!activeUsage && (activeExternalProvider ? providerState.loading : activeProvider === "codex" && loading)} />
      <WindowResizeBorders isMaximized={isWindowMaximized} />
      <header data-solid={isScrolled ? "" : undefined} className="bar sticky top-0 z-40 [@media(max-height:30rem)]:relative">
        <div className="flex h-12 items-center gap-1 px-3">
          <h1 className={isTauriRuntime() ? "sr-only" : "px-1 font-semibold"}>{PROVIDER_LABELS[activeProvider]} Switcher</h1>
          {isTauriRuntime() && (
            <nav className={`flex items-center ${isMacOs ? "ml-18" : ""}`}>
              {PROVIDER_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-current={activeProvider === tab ? "page" : undefined}
                  onClick={() => pickTab(tab)}
                  className="btn btn-field tab"
                >
                  {PROVIDER_LABELS[tab]}
                </button>
              ))}
            </nav>
          )}
          <div
            onMouseDown={handleTitlebarDrag}
            onDoubleClick={handleTitlebarDoubleClick}
            className="h-full min-w-4 flex-1 select-none"
          />
          <div className="flex items-center gap-2">
                  {activeProvider !== "codex" && <BetaBadge />}
                  {shownApp.count !== undefined && (shownApp.count > 0 || (isTauriRuntime() && shownApp.canOpen)) && (
                    <button
                      onClick={shownApp.count > 0 ? shownApp.onClose : shownApp.onOpen}
                      disabled={shownApp.count > 0 ? shownApp.isCloseDisabled : shownApp.isOpenDisabled}
                      className="btn btn-field min-h-8"
                      title={(shownApp.count > 0 ? t("{0} {1} running", shownApp.count, shownApp.name) : t("{0} not running", shownApp.name)) +
                        (shownApp.terminals > 0 ? t(" · {0} in terminal", shownApp.terminals) : "")}
                    >
                      <span className={`size-2 rounded-full ${shownApp.count > 0 ? "bg-white" : "ring-[1.5px] ring-inset ring-white"}`} />
                      {shownApp.count > 0 ? t("Close {0}", shownApp.name)
                        : shownApp.isOpening ? t("Opening...") : `${t("Open")} ${shownApp.name}`}
                    </button>
                  )}
          </div>
          <div className="flex items-center">
              <button
                onClick={shownApp.onRefresh}
                disabled={shownApp.isRefreshing || (isAntigravity && (!antigravity.isInstalled || antigravity.running !== null))}
                className="btn btn-icon btn-field"
                title={shownApp.isRefreshing ? t("Refreshing all usage") : t("Refresh all usage")}
              >
                <Icon name="refresh" className={`size-4.5 ${shownApp.isRefreshing ? "animate-spin" : ""}`} />
              </button>
              {isAccountSearchEnabled && (
                <button
                  onClick={() => changeListState({ searchQuery: searchQuery === null ? "" : null })}
                  className="btn btn-icon btn-field"
                  title={searchQuery !== null ? t("Hide account search") : t("Search accounts")}
                >
                  <Icon name="search" />
                </button>
              )}

              <Menu label={t("Menu")} icon="gear" className="btn-field">
                    <button
                      onClick={() => {
                        setIsSettingsOpen(true);
                      }}
                      className="menu-item justify-between"
                    >
                      {t("Settings")}
                    </button>
                    <button
                      onClick={() => {
                        setThemeMode((prev) => (prev === "dark" ? "light" : "dark"));
                      }}
                      className="menu-item justify-between"
                    >
                      <span>{t("Appearance")}</span>
                      <span className="text-gray-500 dark:text-gray-400">
                        {themeMode === "dark" ? t("☾ Dark").slice(2) : t("☀ Light").slice(2)}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        shownApp.onToggleMaskAll();
                      }}
                      className="menu-item justify-between"
                    >
                      {shownApp.allMasked ? t("Show names and emails") : t("Hide names and emails")}
                    </button>
                    {activeProvider === "codex" && (<>
                      <hr className="my-1.5 border-gray-200 dark:border-gray-700" />
                        <button
                          onClick={() => {
                                void handleExportSlimText();
                          }}
                          disabled={isExportingSlim}
                          className="menu-item justify-between"
                        >
                          {isExportingSlim ? t("Exporting...") : t("Copy accounts as text")}
                        </button>
                        <button
                          onClick={() => {
                                openImportSlimTextModal();
                          }}
                          disabled={isImportingSlim}
                          className="menu-item justify-between"
                        >
                          {isImportingSlim ? t("Importing...") : t("Paste accounts from text")}
                        </button>
                        <button
                          onClick={() => {
                                setBackupAction({ mode: "export" });
                          }}
                          className="menu-item justify-between"
                        >
                          {t("Save a backup file")}
                        </button>
                        <button
                          onClick={() => {
                                void selectBackup();
                          }}
                          className="menu-item justify-between"
                        >
                          {t("Restore a backup file")}
                        </button>
                      </>)}
                    {canLockWebSession() && (
                      <button
                        onClick={lockWebSession}
                        className="menu-item justify-between"
                      >
                        {t("Lock dashboard")}
                      </button>
                    )}
              </Menu>
          </div>
          {isTauriRuntime() && !isMacOs && (
            <div className="-mr-3 ml-1 flex items-center">
              <button
                onClick={() => {
                  void getTauriWindow()?.minimize();
                }}
                className="grid h-12 w-11 place-items-center text-white hover:bg-black/20"
                title={t("Minimize")}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                  <path d="M5 12h14" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
              <button
                onClick={() => {
                  void getTauriWindow()?.toggleMaximize();
                }}
                className="grid h-12 w-11 place-items-center text-white hover:bg-black/20"
                title={isWindowMaximized ? t("Restore") : t("Maximize")}
              >
                {isWindowMaximized ? (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M9 9h10v10H9z" strokeWidth="1.5" />
                    <path d="M5 15V5h10" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <rect x="5" y="5" width="14" height="14" strokeWidth="1.5" />
                  </svg>
                )}
              </button>
              <button
                onClick={() => {
                  void getTauriWindow()?.close();
                }}
                className="grid h-12 w-11 place-items-center text-white hover:bg-[#c42b1c]"
                title={t("Close")}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                  <path d="M6 6l12 12M18 6L6 18" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="relative">
        {recoveryState && activeProvider !== "codex" && (
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
            <SessionRecoveryPanel state={recoveryState} onDismiss={() => setRecoveryState(null)} />
          </div>
        )}
        {isAntigravity && (
          <AntigravityTab
            toolbar={toolbar}
            group={antigravityGroup}
            onShowGroup={setAntigravityGroup}
            antigravity={antigravity}
            isMasked={providerMaskedIds.has("antigravity")}
            onToggleMask={() => setProviderMaskedIds((prev) => toggleAllMasks(prev, ["antigravity"]))}
            isCloseOpen={antigravityCloseOpen}
            setIsCloseOpen={setAntigravityCloseOpen}
            close={antigravityClose}
            showToast={showWarmupToast}
          />
        )}
        {activeExternalProvider ? (
          <ProviderTabView
            key={activeExternalProvider}
            provider={activeExternalProvider}
            accounts={providerState.accounts}
            loading={providerState.loading}
            error={providerState.error}
            processInfo={providerState.processInfo}
            maskedIds={providerMaskedIds}
            isWarmingAll={providerWarmingAll}
            isAddOpen={providerAddOpen}
            setIsAddOpen={setProviderAddOpen}
            closeModalOpen={providerCloseOpen}
            setCloseModalOpen={setProviderCloseOpen}
            pendingSwitchId={providerPendingSwitchId}
            setPendingSwitchId={setProviderPendingSwitchId}
            switchInFlightRef={providerSwitchInFlightRef}
            onToggleMask={(id) =>
              setProviderMaskedIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onRefreshSingle={providerState.refreshSingleUsage}
            onCheckProcesses={providerState.checkProcesses}
            onKillProcesses={providerState.killProcesses}
            onOpenApp={providerState.openApp}
            onImportCurrent={providerState.importCurrent}
            onImportFile={providerState.importFromFile}
            onClearAuth={providerState.clearAuth}
            onSwitchAccount={providerState.switchAccount}
            close={claudeClose}
            reopen={claudeReopen}
            listControls={listControls}
            onDeleteAccount={providerState.deleteAccount}
            onRenameAccount={providerState.renameAccount}
            onWarmupAccount={providerState.warmupAccount}
            autoWarmup={
              claudeAuto.config
                ? {
                    isAllEnabled: claudeAuto.config.enabled_all,
                    accountIds: claudeAuto.config.account_ids,
                    getLabel: (usage, isEnabled) => getAutoWarmupLabel(usage, isEnabled, false),
                    onToggle: (id) => {
                      const ids = claudeAuto.config?.account_ids ?? [];
                      void changeClaudeAuto({
                        accountIds: ids.includes(id)
                          ? ids.filter((other) => other !== id)
                          : [...ids, id],
                      });
                    },
                  }
                : undefined
            }
            showToast={showWarmupToast}
          />
        ) : activeProvider === "codex" && (
        <>
        <AccountList
          accounts={accounts}
          activeAccount={accounts.find((account) => account.is_active)}
          loading={loading}
          error={error}
          renderError={(message) => (
            <AccountRecovery error={message} onReload={async (restored) => {
              await loadAccounts();
              if (restored) showWarmupToast(t("Account list restored. The original file was preserved."));
            }} />
          )}
          emptyHint="Add your first Codex account to get started"
          onAdd={() => setIsAddModalOpen(true)}
          hasExpiry
          {...listControls}
          footer={autoSwitchEnabled && (
            <section aria-label={t("Automatic account switching")} className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <h2 className="font-semibold">{t("Automatic account switching")}</h2>
              <p role="status" className="min-w-0 flex-1 text-gray-200">{autoSwitcher.status}</p>
              <button onClick={() => saveAutoSwitchEnabled(false)} className="btn btn-line">{t("Turn off auto-switch")}</button>
            </section>
          )}
          notices={<>
        {recoveryState && (
          <SessionRecoveryPanel state={recoveryState} onDismiss={() => setRecoveryState(null)} />
        )}
          </>}
          renderCard={(account, isBest, suggestion, wait) => (
            <AccountCard
              isOnly={accounts.length === 1}
              wait={wait && { name: wait.account.name, masked: !!wait.account.is_masked, at: wait.at }}
              suggestion={suggestion && {
                id: suggestion.id, name: suggestion.name, masked: !!suggestion.is_masked, usage: suggestion.usage,
                isSwitching: switchingId === suggestion.id || (isQuiet && pendingSwitchAccountId === suggestion.id), onSwitch: () => void handleSwitch(suggestion.id),
              }}
              isDeleteAsked={deleteConfirmId === account.id}
              account={account}
              isBest={isBest}
              onRelogin={() => setRelogin({ account })}
              onSwitch={() => handleSwitch(account.id)}
              onWarmup={() => handleWarmupAccount(account.id, account.name)}
              onDelete={() => handleDelete(account.id)}
              onRefresh={() => refreshSingleUsage(account.id, { refreshMetadata: true })}
              onRename={(newName) => renameAccount(account.id, newName)}
              switching={switchingId === account.id || (isQuiet && pendingSwitchAccountId === account.id)}
              switchDisabled={switchingId !== null || isQuiet || isForceClosingCodex || autoSwitcher.busy}
              appRunning={hasRunningProcesses ?? false}
              warmingUp={
                isWarmingAll ||
                warmingUpId === account.id ||
                autoWarmupRunningIds.has(account.id)
              }
              masked={account.is_masked}
              onToggleMask={() => changeMask([account.id], !account.is_masked)}
              autoWarmupEnabled={autoWarmupAllEnabled || autoWarmupAccountIds.has(account.id)}
              autoWarmupManagedByAll={autoWarmupAllEnabled}
              autoWarmupLabel={getAutoWarmupLabel(
                account.usage,
                autoWarmupAllEnabled || autoWarmupAccountIds.has(account.id),
                autoWarmupRunningIds.has(account.id)
              )}
              automaticReset={account.auth_mode === "chat_g_p_t" && warmupPolicy.state ? {
                enabled: redeemAccountIds.has(account.id),
                saving: warmupPolicy.saving,
                last: warmupPolicy.state.lastRedemptions[account.id],
                setEnabled: (enabled, onError) => void warmupPolicy.save({
                  redeem: { accountId: account.id, enabled },
                }, onError),
              } : undefined}
              autoWarmupSaving={warmupPolicy.saving || !warmupPolicy.state}
              onToggleAutoWarmup={account.auth_mode === "chat_g_p_t" ? () => void warmupPolicy.save({
                account: { accountId: account.id, enabled: !autoWarmupAccountIds.has(account.id) },
              }) : undefined}
            />
          )}
        />
        </>
        )}
      </main>

      {(warmupToast || refreshSuccess) && (
        <div
          key={warmupToast?.message ?? "refreshed"}
          popover="manual"
          data-glass="toast"
          // It waits while someone is reaching for its button
          onPointerEnter={() => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }}
          onPointerLeave={() => { if (warmupToast) hideToastIn(3000); }}
          onFocus={() => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }}
          onBlur={() => { if (warmupToast) hideToastIn(3000); }}
          ref={(toast) => toast?.showPopover()}
          role={warmupToast?.isError ? "alert" : "status"}
          className={`toast slab toast-place fixed z-40 flex w-max max-w-[min(30rem,calc(100vw-2rem))] items-center gap-3 py-2.5 pl-4 pr-3 text-base font-medium text-white [overflow-wrap:anywhere] ${
            warmupToast?.isError ? "bg-gray-950/85 ring-2 ring-white" : "bg-black/30"
          }`}
        >
          <Icon name={warmupToast?.isError ? "close" : "check"} />
          <span className="whitespace-pre-line">{warmupToast ? warmupToast.message : t("Usage refreshed successfully")}</span>
          {warmupToast?.backTo && (
            <button
              className="btn btn-white shrink-0"
              disabled={switchingId !== null || isQuiet || isForceClosingCodex || autoSwitcher.busy}
              onClick={() => {
                const id = warmupToast.backTo!;
                toastBackRef.current = undefined;
                setWarmupToast(null);
                void handleSwitch(id);
              }}
            >
              {t("Switch back")}
            </button>
          )}
        </div>
      )}

      {isSettingsOpen && (
        <SettingsModal
          theme={themeMode}
          onThemeChange={setThemeMode}
          tab={activeProvider}
          codex={{ close: codexClose, reopen: desktopReopen }}
          claude={{ close: claudeClose, reopen: claudeReopen }}
          antigravityClose={antigravityClose}
          savePreference={savePreference}
          autoResumeSessions={autoResumeSessions}
          onAutoResumeSessionsChange={saveAutoResumeSessions}
          autoSwitchEnabled={autoSwitchEnabled}
          onAutoSwitchEnabledChange={saveAutoSwitchEnabled}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {preview && (
        <div className={`hero hero-preview ${switchTarget ? "" : "is-peek"}`} aria-hidden="true">
          <div className="hero-center">
            <p className="hero-num num font-extrabold">{remaining(preview.used).toFixed(0)}<span className="text-[0.55em]">%</span></p>
            <p className="mt-3 text-sm font-medium">{t("left if you switch")}</p>
          </div>
        </div>
      )}

      {isCloseDialogShown && (
        <CloseAppDialog
          appName="Codex"
          desktopName={t("Codex desktop")}
          processCount={processInfo?.count ?? 0}
          isSwitch={pendingSwitchAccount !== undefined}
          pendingName={pendingSwitchAccount?.name}
          close={codexClose}
          reopen={desktopReopen}
          isClosing={isForceClosingCodex}
          busy={isForceClosingCodex || autoSwitcher.busy}
          reopenNote={t("Terminal and IDE sessions will not reopen.")}
          onCancel={() => {
            setPendingSwitchAccountId(null);
            setForceCloseConfirmOpen(false);
          }}
          onConfirm={() => {
            // Remembering both choices here must not turn this into a hidden switch
            setMustAsk(true);
            void handleForceCloseConfirm();
          }}
        >
          {pendingSwitchAccount && desktopReopen.available && desktopReopen.reopen && (
            <div>
              {resumableCount > 0 && (
                <p role="status" className="mb-3 text-base font-semibold">
                  {resumableCount === 1 ? t("1 chat can go on after the switch") : t("{0} chats can go on after the switch", resumableCount)}
                </p>
              )}
              <label className="flex items-start gap-2.5 text-sm text-gray-900 dark:text-gray-100">
                <input
                  type="checkbox"
                  checked={autoResumeSessions}
                  onChange={(event) => saveAutoResumeSessions(event.target.checked)}
                  disabled={isCompletingForceClose || desktopReopen.checking || !desktopReopen.available || !desktopReopen.reopen}
                  className="mt-0.5 h-4 w-4 shrink-0 disabled:opacity-50"
                />
                {t("Auto-resume interrupted conversations after switching")}
              </label>
              <p className="pl-6.5 text-xs text-gray-500 dark:text-gray-400">
                {desktopReopen.checking
                  ? t("Checking whether Codex desktop can reopen…")
                  : !desktopReopen.available
                    ? t("Requires a supported Codex desktop app to reopen.")
                    : !desktopReopen.reopen
                      ? t("Enable desktop reopening to auto-resume conversations. You can change this in Settings.")
                      : t("Picks up chats that hit the limit or were cut off by the restart.")}
              </p>
            </div>
          )}
        </CloseAppDialog>
      )}

      {closeBehaviorPromptOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl w-full max-w-md mx-4 shadow-xl">
            <div className="p-5">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                {t("Keep Codex Switcher in the Dock?")}
              </h2>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-300">
                {t("When the window is closed, Codex Switcher can stay in the Dock or live only in the menu bar.")}
              </p>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                {t("You can always change this later from the tray popup.")}
              </p>
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                <input
                  type="checkbox"
                  checked={closeBehaviorDontAskAgain}
                  onChange={(event) => setCloseBehaviorDontAskAgain(event.target.checked)}
                  className="h-4 w-4"
                />
                <span>{t("Don't ask again")}</span>
              </label>
            </div>
            <div className="flex flex-col gap-2 p-5 sm:flex-row sm:justify-end">
              <button
                onClick={() => setCloseBehaviorPromptOpen(false)}
                disabled={isCompletingCloseBehavior}
                className="btn btn-quiet px-4"
              >
                {t("Cancel")}
              </button>
              <button
                onClick={() => void handleCloseBehaviorChoice("show_in_dock")}
                disabled={isCompletingCloseBehavior}
                className="btn btn-quiet px-4"
              >
                {t("Keep in Dock")}
              </button>
              <button
                onClick={() => void handleCloseBehaviorChoice("menu_bar_only")}
                disabled={isCompletingCloseBehavior}
                className="btn btn-solid px-5"
              >
                {t("Menu Bar Only")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Account Modal */}
      <AddAccountModal
        key={reloginAccount?.id ?? (isAddModalOpen ? "add-open" : "closed")}
        isOpen={isAddModalOpen || reloginAccount !== null}
        reloginAccount={accounts.find((account) => account.id === reloginAccount?.id) ?? reloginAccount}
        masked={accounts.find(account => account.id === reloginAccount?.id)?.is_masked ?? reloginAccount?.is_masked}
        savedAccounts={accounts}
        retrySwitch={!!relogin?.retry}
        onClose={finishAccountDialog}
        onImportFiles={importFromFiles}
        onFinishReplacement={finishReplacement}
        onStartOAuth={startOAuthLogin}
        onCompleteOAuth={() => completeOAuthLogin(!!relogin?.retry)}
        onCancelOAuth={cancelOAuthLogin}
      />

      {/* Import/Export Config Modal */}
      {backupAction && (
        <BackupDialog action={backupAction} onSubmit={handleFullBackup} onClose={() => setBackupAction(null)} />
      )}

      {isConfigModalOpen && (
        <Modal labelledBy="slim-title" onCancel={closeConfigModal} wide>
          <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
            <div className="shrink-0 px-5 py-3">
              <h2 id="slim-title" className="text-lg font-semibold">
                {configModalMode === "slim_export" ? t("Copy accounts as text") : t("Paste accounts from text")}
              </h2>
            </div>
            <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-5 [@media(max-height:28rem)]:py-2">
              {configModalMode === "slim_import" ? (
                <p className="text-sm text-amber-700 dark:text-amber-200 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 rounded-lg px-3 py-2">
                  {t("Existing accounts are kept. Only missing accounts are imported.")}
                </p>
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {t("This slim string contains account secrets. Keep it private.")}
                </p>
              )}
              <textarea
                ref={configText}
                aria-labelledby="slim-title"
                autoComplete="off"
                spellCheck={false}
                value={configPayload}
                onChange={(e) => {
                  setConfigPayload(e.target.value);
                  setConfigModalError(null);
                }}
                readOnly={configModalMode === "slim_export"}
                placeholder={
                  configModalMode === "slim_export"
                    ? isExportingSlim
                      ? t("Generating...")
                      : t("Export string will appear here")
                    : t("Paste config string here")
                }
                className="block w-full h-[clamp(5rem,25dvh,12rem)] resize-none px-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm text-gray-800 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-gray-400 dark:focus:border-gray-500 focus:ring-1 focus:ring-gray-400 dark:focus:ring-gray-500 font-mono"
              />
              {configModalError && (
                <div ref={configAlert} role="alert" className="p-2 whitespace-pre-line [overflow-wrap:anywhere] bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-lg text-red-600 dark:text-red-300 text-sm">
                  {configModalError}
                </div>
              )}
            </div>
            <div className="flex shrink-0 justify-end gap-2 px-4 py-3 [@media(max-height:28rem)]:py-2">
              <button
                onClick={closeConfigModal}
                className="btn btn-quiet px-4"
              >
                {t("Close")}
              </button>
              {configModalMode === "slim_export" ? (
                <button
                  onClick={async () => {
                    if (!configPayload) return;
                    const request = configRequest.current;
                    try {
                      if (!isTauriRuntime() || !(await invokeBackend<boolean>("copy_private_text", { text: configPayload }))) {
                        await navigator.clipboard.writeText(configPayload);
                      }
                      if (request !== configRequest.current) return;
                      setConfigCopied(true);
                      setConfigModalError(null);
                      setTimeout(() => {
                        if (request === configRequest.current) setConfigCopied(false);
                      }, 1500);
                    } catch {
                      if (request !== configRequest.current) return;
                      configText.current?.select();
                      setConfigModalError(t("Clipboard unavailable. Please copy manually."));
                    }
                  }}
                  disabled={!configPayload || isExportingSlim}
                  className="btn btn-solid px-5"
                >
                  {configCopied ? t("Copied") : t("Copy String")}
                </button>
              ) : (
                <button
                  onClick={handleImportSlimText}
                  disabled={isImportingSlim}
                  className="btn btn-solid px-5"
                >
                  {isImportingSlim ? t("Importing...") : t("Import Missing Accounts")}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
      <UpdateChecker />

    </div>
  );
}

export default App;
