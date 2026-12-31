import { useEffect, useState } from "react";
import { t } from "../i18n";
import { clockOptions, formatClock } from "../lib/clockFormat";
import type { useAntigravity } from "../hooks/useAntigravity";
import type { useCodexClosePreference } from "../hooks/useCodexClosePreference";
import { antigravityUsage } from "../lib/antigravity";
import { invokeBackend, openExternalUrl } from "../lib/platform";
import { CloseAppDialog } from "./CloseAppDialog";
import { Icon } from "./Icon";
import { MaskIcon } from "./MaskIcon";
import { UsageBar } from "./UsageBar";

const INSTALL_URL = "https://antigravity.google/docs/getting-started";

interface AntigravityTabProps {
  antigravity: ReturnType<typeof useAntigravity>;
  isMasked: boolean;
  onToggleMask: () => void;
  isCloseOpen: boolean;
  setIsCloseOpen: (isOpen: boolean) => void;
  close: ReturnType<typeof useCodexClosePreference>;
  showToast: (message: string, isError?: boolean) => void;
}

export function AntigravityTab({
  antigravity,
  isMasked,
  onToggleMask,
  isCloseOpen,
  setIsCloseOpen,
  close,
  showToast,
}: AntigravityTabProps) {
  const { isInstalled, checkInstalled, quota, auto, changeAuto, running, error, mayReadAlone } = antigravity;
  const { isAutoElsewhere, warmsPartner, readQuota, processInfo, checkProcesses } = antigravity;
  const [isClosing, setIsClosing] = useState(false);
  const [closeCheck, setCloseCheck] = useState<"running" | "done" | "failed">("running");
  const [closeError, setCloseError] = useState<string | null>(null);

  // The count shown so far can be some seconds old
  useEffect(() => {
    if (!isCloseOpen) return;
    setCloseCheck("running");
    setCloseError(null);
    let isOutdated = false;
    void checkProcesses().then((info) => {
      if (!isOutdated) setCloseCheck(info ? "done" : "failed");
    });
    return () => {
      isOutdated = true;
    };
  }, [checkProcesses, isCloseOpen]);

  const handleClose = async () => {
    setIsClosing(true);
    setCloseError(null);
    try {
      try {
        // Otherwise the choice is only for this time
        if (close.remember) close.rememberSelection();
      } catch (err) {
        showToast(t("Could not save preference: {0}", String(err)), true);
      }
      await invokeBackend("antigravity_close_app", { force: close.forceClose });
      const after = await checkProcesses();
      if (!after) {
        setCloseError(t("Could not check whether Antigravity closed. Try again."));
        return;
      }
      if (after.count > 0) {
        setCloseError(
          t("Antigravity is still running.{0}", close.forceClose ? "" : t("Try again with Force close."))
        );
        return;
      }
      setIsCloseOpen(false);
      showToast(t("Closed Antigravity."));
    } catch (err) {
      setCloseError(String(err));
    } finally {
      setIsClosing(false);
    }
  };
  const closeDialog = isCloseOpen && (
    <CloseAppDialog
      appName="Antigravity"
      desktopName="Antigravity"
      processCount={processInfo?.count ?? 0}
      isSwitch={false}
      blocksSwitching={false}
      notice={
        closeCheck === "failed"
          ? t("Could not check whether Antigravity is running. Cancel and try again.")
          : closeCheck === "running"
            ? t("Checking whether Antigravity is running...")
            : undefined
      }
      error={closeError}
      // The choice is always offered, with the saved one selected
      close={{ ...close, preference: "ask" }}
      isClosing={isClosing}
      busy={isClosing}
      onCancel={() => setIsCloseOpen(false)}
      onConfirm={() => void handleClose()}
    />
  );

  if (isInstalled === null && !error) return closeDialog || null;
  if (isInstalled === false) {
    return (
      <div className="flex min-h-[calc(var(--s)+9rem)] flex-col items-start justify-end">
        {closeDialog}
        <h2 className="verdict mb-2">
          {t("Antigravity CLI is not installed")}
        </h2>
        <p className="mb-5 max-w-lg text-pretty">
          {t("This tab needs Google's Antigravity command line tool. Install it, then check again.")}
        </p>
        <div className="flex gap-2">
          <button
            onClick={() => void openExternalUrl(INSTALL_URL)}
            className="btn btn-solid min-h-12 px-6 text-base"
          >
            {t("How to install")}
          </button>
          <button
            onClick={() => void checkInstalled()}
            className="btn btn-line min-h-12 px-5"
          >
            {t("Check again")}
          </button>
          {auto?.enabled && (
            <button
              onClick={() => void changeAuto({ enabled: false })}
              className="btn btn-line min-h-12 px-5"
            >
              {t("Turn off auto warm-up")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="max-w-3xl pb-6 pt-[calc(var(--s)*0.82)]">
      {closeDialog}
      <div className="mb-3 flex min-w-0 items-center gap-2">
        <h3
          className={`min-w-0 flex-1 truncate text-xl font-semibold ${isMasked && quota?.email ? "select-none blur-sm" : ""}`}
        >
          {quota?.email ?? t("Account signed in to Antigravity")}
        </h3>
        {quota && (
          <button
            onClick={readQuota}
            disabled={running !== null}
            className="btn btn-icon btn-quiet"
            title={t("Refresh usage")}
          >
            <Icon name="refresh" className={`size-4.5 ${running === "quota" ? "animate-spin" : ""}`} />
          </button>
        )}
        {quota?.email && (
          <button
            onClick={onToggleMask}
            className="btn btn-icon btn-quiet"
            title={isMasked ? t("Show info") : t("Hide info")}
          >
            <MaskIcon masked={isMasked} />
          </button>
        )}
      </div>

      {quota && (
        <div className="mb-3">
          <UsageBar isProvider usage={antigravityUsage(quota)} />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-white">
          {error}
        </p>
      )}

      <p className="mb-3 text-xs text-gray-200">
        {quota ? t("Last updated: {0}", formatClock(new Date(quota.read_at * 1000))) : t("Usage not read yet")}
      </p>

      <div className="mt-3 flex gap-2">
        {quota ? null : (
          <button
            onClick={readQuota}
            disabled={running !== null}
            className="btn btn-solid min-h-12 px-6 text-base"
          >
            {running === "quota" ? t("Reading...") : t("Read usage")}
          </button>
        )}
        <button
          onClick={antigravity.warmUp}
          disabled={running !== null || !quota?.email}
          title={
            !quota?.email
              ? t("Read the usage first")
              : running === "warmup"
                ? t("Sending warm-up request...")
                : t("Send one short message for each chosen group whose 5h window is closed")
          }
          aria-label={t("Warm up")}
          className="btn btn-line"
        >
          <Icon name="bolt" className={`size-4.5 ${running === "warmup" ? "animate-pulse" : ""}`} />{t("Warm up")}
        </button>
        <button
          onClick={antigravity.toggleAuto}
          disabled={!antigravity.canToggleAuto}
          aria-pressed={!!auto?.enabled}
          title={auto?.enabled ? t("Disable auto warm-up") : t("Enable auto warm-up")}
          className="btn btn-quiet"
        >
          <Icon name="repeat" />{t("Auto warm-up")} {auto?.enabled ? t("on") : t("off")}
        </button>
      </div>
      {auto?.enabled && (
        <p className="mt-3 text-xs text-gray-200">
          {auto.problem ? t("Auto warm-up is waiting: {0}. ", auto.problem) : ""}
          {auto.next_at
            ? t("Next auto warm-up check: {0}", new Date(auto.next_at * 1000).toLocaleString([], { weekday: "short", ...clockOptions() }))
            : t("Auto warm-up starts in a moment")}
        </p>
      )}
      {isAutoElsewhere && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          {t("Auto is on for")} <span className={isMasked ? "select-none blur-sm" : ""}>{auto?.email}</span>{t(", not for the account shown. To use this one, switch auto off and on again.")}
        </p>
      )}
      <label className="mt-4 flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
        <input
          type="checkbox"
          checked={warmsPartner}
          onChange={(e) => void changeAuto({ withPartner: e.target.checked, email: quota?.email })}
          disabled={!auto || !quota?.email || running === "warmup" || isAutoElsewhere}
          className="mt-0.5 h-4 w-4"
        />
        <span>
          {t("Also warm up the Claude and GPT models inside Antigravity")}
          <span className="block text-xs text-gray-200">
            {t("Not your accounts in the Claude and Codex tabs. A message used about 1% of the weekly Claude & GPT quota in Antigravity when tried.")}
          </span>
        </span>
      </label>
      <p className="mt-3 text-xs text-gray-200">
        {t("This tab runs Google's agy with the account signed in to Antigravity.")}{" "}
        {mayReadAlone
          ? t("While it is open, the usage is read every 5 minutes.")
          : t("Once you have read the usage, it is read every 5 minutes while this tab is open.")}{" "}
        {t("To use another account, switch in Antigravity.")}
      </p>
    </section>
  );
}
